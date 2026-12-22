"""Login, unlock, recovery and one-time setup. Everything else in the app is gated by the
middleware in main.py; these endpoints are the only ones it lets through unauthenticated.

The shape of it:

    setup     once, from the machine itself      -> account + recovery code + session + trust
    login     password + PIN (+ authenticator)   -> session + 48h device trust
    unlock    PIN alone, trusted browser only    -> session
    recover   one-time code + new credentials    -> works from anywhere, revokes everything else

There is deliberately NO reset endpoint. An HTTP reset that needs no credentials is reachable by
any page your browser happens to open - `fetch('http://localhost:8010/...', {mode: 'no-cors'})`
sends the request whatever CORS says about reading the reply, and needs no cookie to do it. So the
only way to wipe a forgotten login is the script on the machine: `python -m app.reset_login`.
"""
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from app.core import auth
from app.schemas import LoginRequest, RecoverRequest, SetupRequest, UnlockRequest

router = APIRouter(tags=["auth"])


def client_of(request: Request) -> str:
    """Who to count failed attempts against. Behind the Cloudflare tunnel every request arrives
    from 127.0.0.1, so the forwarded address is used when present - and when it isn't, one shared
    bucket is still correct: this app has exactly one user."""
    forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for")
    return (forwarded or "").split(",")[0].strip() or (request.client.host if request.client else "local")


def proxied(request: Request) -> bool:
    """True when the request came through a tunnel or reverse proxy rather than from this machine.
    Setup refuses it, so an instance can only be claimed by someone at the keyboard."""
    return any(h in request.headers for h in ("x-forwarded-for", "cf-connecting-ip", "x-forwarded-host"))


def _cookie(request: Request, response: Response, name: str, token: str, max_age: int) -> None:
    response.set_cookie(
        name,
        token,
        max_age=max_age,
        httponly=True,  # unreachable from JavaScript, so an XSS bug can't read it
        samesite="strict",  # no cross-site request carries it, which is the CSRF defence
        # Secure only over https: it would otherwise be dropped on plain http://localhost, and a
        # tunnel is always https - so this is strict exactly where it can be.
        secure=request.url.scheme == "https" or proxied(request),
        path="/",
    )


def _sign_in(request: Request, response: Response, *, trust_device: bool):
    """Issue the session, and (after a FULL login only) the 48-hour device trust."""
    token, expires = auth.start_session(request.headers.get("user-agent"))
    _cookie(request, response, auth.COOKIE_NAME, token, int(auth.SESSION_MAX_AGE.total_seconds()))
    if trust_device:
        device, device_expires = auth.trust_device(request.headers.get("user-agent"))
        _cookie(request, response, auth.DEVICE_COOKIE, device, int(auth.DEVICE_TRUST.total_seconds()))
    else:
        device_expires = auth.device_expires_at(request.cookies.get(auth.DEVICE_COOKIE))
    return {
        "ok": True,
        "username": auth.username(),
        "expires_at": expires.isoformat(),
        "trusted_until": device_expires.isoformat() if device_expires else None,
    }


@router.get("/api/auth/status")
def auth_status(request: Request):
    """Everything the login screen needs to decide what to show: is there an account, am I in, and
    may this browser offer just the PIN?"""
    return {
        "configured": auth.configured(),
        "authenticated": auth.session_valid(request.cookies.get(auth.COOKIE_NAME)),
        "device_trusted": auth.device_trusted(request.cookies.get(auth.DEVICE_COOKIE)),
        "username": auth.username() if auth.configured() else None,
        "pin_length": auth.MIN_PIN,
        "has_recovery_code": auth.has_recovery_code(),
        "totp": auth.totp_enabled(),
    }


@router.post("/api/auth/setup")
def auth_setup(req: SetupRequest, request: Request, response: Response):
    """Creates the one account. Allowed exactly once, and never through a proxy: otherwise whoever
    found the tunnel URL first could claim an instance that isn't theirs.

    The recovery code is returned here and never again - it exists only in this response."""
    if auth.configured():
        raise HTTPException(status_code=409, detail="an account already exists - sign in instead")
    if proxied(request):
        raise HTTPException(
            status_code=403,
            detail="set the account up from the machine running the app, not through a tunnel",
        )
    problem = auth.validate_new_credentials(req.username, req.password, req.pin)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    auth.set_credentials(req.username, req.password, req.pin)
    code = auth.issue_recovery_code()
    return {**_sign_in(request, response, trust_device=True), "recovery_code": code}


@router.post("/api/auth/login")
def auth_login(req: LoginRequest, request: Request, response: Response):
    """The full login: password + PIN. Trusts this browser for 48 hours."""
    if not auth.configured():
        raise HTTPException(status_code=409, detail="no account yet - set one up first")
    client = client_of(request)
    wait = auth.locked_for(client)
    if wait:
        raise HTTPException(status_code=429, detail=f"too many attempts - try again in {wait}s")
    # Both checks always run (no short-circuit), and one message for every field: which was wrong is a hint.
    ok = auth.check_credentials(req.password, req.pin)
    if not (auth.check_totp(req.code or "") and ok):
        auth.record_failure(client)
        raise HTTPException(status_code=401, detail="wrong password, PIN or code" if auth.totp_enabled() else "wrong password or PIN")
    auth.clear_failures(client)
    return _sign_in(request, response, trust_device=True)


@router.post("/api/auth/unlock")
def auth_unlock(req: UnlockRequest, request: Request, response: Response):
    """The PIN alone, on a browser that already passed a full login inside the trust window.

    A wrong PIN counts against that device and revokes its trust after a few, so this is not a
    guessing surface even for someone holding a stolen device cookie."""
    device = request.cookies.get(auth.DEVICE_COOKIE)
    if not auth.device_trusted(device):
        raise HTTPException(status_code=403, detail="this browser isn't trusted - sign in with your password")
    client = client_of(request)
    wait = auth.locked_for(client)
    if wait:
        raise HTTPException(status_code=429, detail=f"too many attempts - try again in {wait}s")
    if not auth.unlock_with_pin(device, req.pin):
        auth.record_failure(client)
        if not auth.device_trusted(device):
            response.delete_cookie(auth.DEVICE_COOKIE, path="/")
            raise HTTPException(status_code=403, detail="too many wrong PINs - sign in with your password")
        raise HTTPException(status_code=401, detail="wrong PIN")
    auth.clear_failures(client)
    return _sign_in(request, response, trust_device=False)


@router.post("/api/auth/logout")
def auth_logout(request: Request, response: Response, forget_device: bool = False):
    """Ends the session. `forget_device=true` also drops this browser's trust, so the next visit
    needs the password - what you'd use on a machine you're handing back."""
    auth.end_session(request.cookies.get(auth.COOKIE_NAME))
    response.delete_cookie(auth.COOKIE_NAME, path="/")
    if forget_device:
        auth.revoke_device(request.cookies.get(auth.DEVICE_COOKIE))
        response.delete_cookie(auth.DEVICE_COOKIE, path="/")
    return {"ok": True}


@router.post("/api/auth/change")
def auth_change(req: SetupRequest, request: Request, response: Response):
    """Change the credentials. Authenticated (the middleware already checked) AND re-proves the
    current password + PIN, so a borrowed open laptop can't silently lock the owner out.

    Every other session and every trusted device is dropped - if the reason for changing is that
    something leaked, leaving them alive would defeat the change."""
    if not (auth.check_credentials(req.current_password or "", req.current_pin or "") and auth.check_totp(req.current_code or "")):
        raise HTTPException(status_code=401, detail="current password, PIN or code is wrong")
    problem = auth.validate_new_credentials(req.username, req.password, req.pin)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    auth.set_credentials(req.username, req.password, req.pin)
    auth.end_all_sessions()
    return _sign_in(request, response, trust_device=True)


@router.post("/api/auth/recover")
def auth_recover(req: RecoverRequest, request: Request, response: Response):
    """The one-time code: sets a new password and PIN from anywhere, including over a tunnel.

    Rate-limited like a login, single-use (a fresh code is issued and returned once), and it throws
    away every session and every trusted device - the point of using it is that something went
    wrong."""
    if not auth.configured():
        raise HTTPException(status_code=409, detail="no account yet - set one up first")
    client = client_of(request)
    wait = auth.locked_for(client)
    if wait:
        raise HTTPException(status_code=429, detail=f"too many attempts - try again in {wait}s")
    if not auth.check_recovery_code(req.code):
        auth.record_failure(client)
        raise HTTPException(status_code=401, detail="that recovery code isn't valid")
    problem = auth.validate_new_credentials(None, req.password, req.pin)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    auth.clear_failures(client)
    auth.set_credentials(auth.username() or "", req.password, req.pin)
    auth.disable_totp()  # the recovery code is also the way back from a lost authenticator
    auth.end_all_sessions()
    code = auth.issue_recovery_code()  # the used one is now spent
    return {**_sign_in(request, response, trust_device=True), "recovery_code": code}


@router.post("/api/auth/recovery-code")
def auth_new_recovery_code(req: LoginRequest):
    """A fresh recovery code, shown once. Re-proves the password and PIN first - otherwise an open
    laptop would hand out a permanent key to the app."""
    _reprove(req)
    return {"recovery_code": auth.issue_recovery_code()}


def _reprove(req: LoginRequest):
    if not (auth.check_credentials(req.password, req.pin) and auth.check_totp(req.code or "")):
        raise HTTPException(status_code=401, detail="wrong password, PIN or code")


@router.post("/api/auth/totp/start")
def totp_start(req: LoginRequest):
    """Step 1 of turning the authenticator on: a new secret for the app to scan or type. Not active
    until /confirm sees a code from it, so a typo here can't lock you out."""
    if auth.totp_enabled():
        raise HTTPException(status_code=409, detail="the authenticator is already on")
    _reprove(req)
    secret = auth.start_totp()
    import base64
    import io

    import qrcode
    import qrcode.image.svg

    label = f"Stoklore:{auth.username() or 'me'}".replace(" ", "%20")
    uri = f"otpauth://totp/{label}?secret={secret}&issuer=Stoklore"
    buf = io.BytesIO()
    qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, border=2).save(buf)
    return {"secret": secret, "uri": uri, "qr": "data:image/svg+xml;base64," + base64.b64encode(buf.getvalue()).decode()}


class TotpConfirm(BaseModel):
    code: str


@router.post("/api/auth/totp/confirm")
def totp_confirm(req: TotpConfirm, request: Request, response: Response):
    """Step 2: the first code from the app turns it on. Every other browser is signed out, so each
    one has to pass the new code to get back in."""
    if not auth.confirm_totp(req.code):
        raise HTTPException(status_code=401, detail="that code doesn't match - check the phone's clock and try again")
    auth.end_all_sessions()
    return _sign_in(request, response, trust_device=True)


@router.post("/api/auth/totp/off")
def totp_off(req: LoginRequest):
    """Needs the password, PIN and a current code. Lost the phone? The recovery code turns it off."""
    _reprove(req)
    auth.disable_totp()
    return {"ok": True}
