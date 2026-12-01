"""Option pricing and chain analytics - pure functions, no I/O. Run this file for its self-check.

Pricing is Black-76 on the forward: an index option is priced off the same-expiry future when one
trades, else off spot grown at the risk-free rate (F = S * e^(rT)). Using the future folds in the
index's dividends without needing a dividend yield; for weeklies (no future) the dividend effect over
a few days is small. `r` is the 91-day T-bill rate from Settings > Options, as a fraction (0.055).

Our IV / Greeks will not match a broker's to the decimal - each picks its own rate, forward and time
convention. Time is measured close to close in calendar days / 365 (the bhavcopy is end of day).
"""
import math

SQRT2 = math.sqrt(2.0)
YEAR = 365.0


def ncdf(x):
    return 0.5 * (1.0 + math.erf(x / SQRT2))


def npdf(x):
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def year_frac(asof, expiry):
    """Calendar days from the as-of close to the expiry close, in years. 0 on/after expiry day."""
    return max((expiry - asof).days, 0) / YEAR


def forward(spot, r, t, future=None):
    return future if future else spot * math.exp(r * t)


def price(kind, f, k, t, r, vol):
    """Black-76 price of a CE/PE on forward f, strike k, t years, rate r, volatility vol."""
    disc = math.exp(-r * t)
    intrinsic_c, intrinsic_p = max(f - k, 0.0), max(k - f, 0.0)
    if t <= 0 or vol <= 0:
        return disc * (intrinsic_c if kind == "CE" else intrinsic_p)
    sd = vol * math.sqrt(t)
    d1 = (math.log(f / k) + 0.5 * sd * sd) / sd
    d2 = d1 - sd
    if kind == "CE":
        return disc * (f * ncdf(d1) - k * ncdf(d2))
    return disc * (k * ncdf(-d2) - f * ncdf(-d1))


def greeks(kind, f, k, t, r, vol, spot=None):
    """{delta, gamma, theta (per calendar day), vega (per 1 vol point)} - None when t or vol is 0.
    Delta and gamma are the usual spot ones (the forward moves one-for-one with spot times carry,
    which cancels the discount): delta N(d1) / N(d1) - 1, gamma n(d1) / (S * vol * sqrt t)."""
    if t <= 0 or not vol or vol <= 0:
        return None
    disc = math.exp(-r * t)
    s = spot or f * disc
    sd = vol * math.sqrt(t)
    d1 = (math.log(f / k) + 0.5 * sd * sd) / sd
    delta = ncdf(d1) if kind == "CE" else ncdf(d1) - 1.0
    gamma = npdf(d1) / (s * sd)
    vega = disc * f * npdf(d1) * math.sqrt(t) / 100.0
    p = price(kind, f, k, t, r, vol)
    theta_year = -disc * f * npdf(d1) * vol / (2.0 * math.sqrt(t)) + r * p
    return {"delta": delta, "gamma": gamma, "theta": theta_year / YEAR, "vega": vega}


def implied_vol(kind, premium, f, k, t, r, lo=0.005, hi=5.0):
    """Volatility that prices the option at `premium` - Newton from 20%, falling back to bisection.
    None when there's no answer: expiry day, a premium at/below intrinsic, or above the no-arb cap."""
    if not premium or premium <= 0 or t <= 0:
        return None
    disc = math.exp(-r * t)
    intrinsic = disc * (max(f - k, 0.0) if kind == "CE" else max(k - f, 0.0))
    cap = disc * (f if kind == "CE" else k)
    if premium <= intrinsic + 1e-9 or premium >= cap:
        return None
    vol = 0.2
    for _ in range(20):
        diff = price(kind, f, k, t, r, vol) - premium
        if abs(diff) < 1e-6:
            return vol
        sd = vol * math.sqrt(t)
        d1 = (math.log(f / k) + 0.5 * sd * sd) / sd
        vega = disc * f * npdf(d1) * math.sqrt(t)
        if vega < 1e-8:
            break
        vol -= diff / vega
        if not lo < vol < hi:
            break
    a, b = lo, hi  # bisection: price is increasing in vol
    if (price(kind, f, k, t, r, a) - premium) * (price(kind, f, k, t, r, b) - premium) > 0:
        return None
    for _ in range(100):
        m = 0.5 * (a + b)
        if price(kind, f, k, t, r, m) < premium:
            a = m
        else:
            b = m
        if b - a < 1e-6:
            break
    return 0.5 * (a + b)


# --- chain analytics -----------------------------------------------------------------------------

def parity_forward(pairs, r, t, near=None):
    """The forward the market is pricing, from put-call parity C - P = e^(-rT) (F - K) at the strike
    where call and put are closest in price (both traded) - the VIX method's forward. Folds in carry
    and dividends without guessing either. pairs: [(strike, call, put)]; None if no strike has both.
    `near` (spot) keeps a stray illiquid strike far from the money from being picked."""
    both = [(k, c, p) for k, c, p in pairs if c and p and c > 0 and p > 0]
    if near:
        both = [x for x in both if abs(x[0] - near) / near < 0.05] or both
    if not both:
        return None
    k, c, p = min(both, key=lambda x: abs(x[1] - x[2]))
    return k + math.exp(r * t) * (c - p)


def atm_strike(spot, strikes):
    return min(strikes, key=lambda k: (abs(k - spot), k)) if strikes else None


def pcr(put_total, call_total):
    return round(put_total / call_total, 3) if call_total else None


def max_pain(rows):
    """The expiry price at which option writers pay out least: the strike minimising the total
    intrinsic value of all open CE and PE contracts. rows: [(strike, ce_oi, pe_oi)]."""
    if not rows:
        return None
    best, best_pay = None, None
    for s, _, _ in rows:
        pay = sum(c * max(s - k, 0) + p * max(k - s, 0) for k, c, p in rows)
        if best_pay is None or pay < best_pay:
            best, best_pay = s, pay
    return best


def buildup(price_change, oi_change):
    """The usual reading of a contract's day: price and OI both up - long buildup; price down, OI up -
    short buildup; price up, OI down - short covering; both down - long unwinding. None if flat."""
    if not price_change or not oi_change:
        return None
    if oi_change > 0:
        return "long_buildup" if price_change > 0 else "short_buildup"
    return "short_covering" if price_change > 0 else "long_unwinding"


if __name__ == "__main__":
    # textbook check: S=100 K=100 T=1 r=5% vol=20%, no dividend -> call 10.4506, put 5.5735
    f = forward(100, 0.05, 1.0)
    c, p = price("CE", f, 100, 1.0, 0.05, 0.2), price("PE", f, 100, 1.0, 0.05, 0.2)
    assert abs(c - 10.4506) < 1e-3 and abs(p - 5.5735) < 1e-3, (c, p)
    assert abs((c - p) - (100 - 100 * math.exp(-0.05))) < 1e-9  # put-call parity
    for kind, prem in (("CE", c), ("PE", p)):
        iv = implied_vol(kind, prem, f, 100, 1.0, 0.05)
        assert abs(iv - 0.2) < 1e-5, (kind, iv)
    # deep OTM short-dated and high-vol round trips
    for kind, k, t, v in (("CE", 26000, 4 / 365, 0.12), ("PE", 23000, 30 / 365, 0.25), ("CE", 24500, 2 / 365, 0.9)):
        fw = forward(24500, 0.055, t)
        prem = price(kind, fw, k, t, 0.055, v)
        if prem > 0.01:
            assert abs(implied_vol(kind, prem, fw, k, t, 0.055) - v) < 1e-4, (kind, k)
    assert implied_vol("CE", 0.5, f, 50, 1.0, 0.05) is None  # below intrinsic
    assert implied_vol("CE", 5, f, 100, 0, 0.05) is None  # expiry day
    g = greeks("CE", f, 100, 1.0, 0.05, 0.2)
    assert abs(g["delta"] - 0.6368) < 1e-3 and abs(g["gamma"] - 0.018762) < 1e-5 and g["gamma"] > 0 and g["theta"] < 0 and abs(g["vega"] - 0.3752) < 1e-3, g
    assert abs(greeks("PE", f, 100, 1.0, 0.05, 0.2)["delta"] + 0.3632) < 1e-3
    fw = forward(100, 0.05, 0.5)
    pairs = [(k, price("CE", fw, k, 0.5, 0.05, 0.2), price("PE", fw, k, 0.5, 0.05, 0.2)) for k in (90, 100, 110)]
    assert abs(parity_forward(pairs, 0.05, 0.5) - fw) < 1e-9
    assert parity_forward([(100, 5, None)], 0.05, 0.5) is None
    assert atm_strike(24537, [24400, 24500, 24600]) == 24500
    assert pcr(150, 100) == 1.5 and pcr(1, 0) is None
    # writers pay least at 100: all OI at 100 on both sides
    assert max_pain([(90, 0, 0), (100, 50, 50), (110, 0, 0)]) == 100
    assert max_pain([(90, 100, 0), (100, 0, 0), (110, 0, 300)]) == 110  # pay 6000 / 4000 / 2000
    assert buildup(5, 10) == "long_buildup" and buildup(-5, 10) == "short_buildup"
    assert buildup(5, -10) == "short_covering" and buildup(-5, -10) == "long_unwinding" and buildup(0, 3) is None
    print("options_math: all checks passed")
