import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { isPhone } from '@/lib/phone'
import { NAV_STYLES, setNavStyle, useNavStyle } from './nav/navStyle'
import { IDLE_DEFAULT, IDLE_MAX, setIdleMinutes, useIdleMinutes } from '@/lib/idle'
import { cn } from '@/lib/utils'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookmarkIcon,
  CheckCircle2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DatabaseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PlusIcon,
  Trash2Icon,
  UploadIcon,
  XCircleIcon,
  XIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { usePageTitle } from '@/lib/usePageTitle'
import {
  ThemeCustomizer,
  ThemeSelector,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/design-system'
import { BrokerLogo } from '@/BrokerLogo'
import ChartTemplatesTab from '@/ChartTemplatesTab'
import OptionsSettingsTab from '@/OptionsSettingsTab'
import EngineSettingsTab from '@/EngineSettingsTab'
import ShortcutsTab from '@/ShortcutsTab'
import TradeAccountsTab from '@/TradeAccountsTab'
import SourceSelect from '@/components/SourceSelect'
import StockMasterCombobox from '@/components/StockMasterCombobox'
import TagInput from '@/components/TagInput'
import { TextAreaField, TextField } from '@/components/form'
import { watchRuleSchema } from '@/lib/schemas'
import type { RuleCheck, WatchRule } from '@/services/api'
import {
  addStock,
  checkWatchRule,
  collectMaxHistoryBulk,
  createWatchRule,
  deleteWatchRule,
  deleteStockMaster,
  getActiveModel,
  getFallbackModel,
  setFallbackModel,
  getActivitySettings,
  getBrokerConfig,
  getBulkCollectStatus,
  getCogencisConfig,
  getLiteLLMConfig,
  getOmniRouteConfig,
  getModels,
  getPriceSources,
  getStocks,
  getWatchRules,
  getWatchlist,
  getWatchlistNames,
  getKiteLoginUrl,
  getManualBacktestSettings,
  importBseMaster,
  importStocksMaster,
  searchStocksMaster,
  setActiveModel,
  setManualBacktestSettings,
  setActivitySettings,
  setCogencisToken,
  getTelegramConfig,
  setTelegramConfig,
  testTelegram,
  getScreenerConfig,
  changeCredentials,
  getAuthStatus,
  newRecoveryCode,
  totpConfirm,
  totpOff,
  totpStart,
  getClassifierConfig,
  setClassifierConfig,
  setScreenerConfig,
  clearScreenerConfig,
  testScreener,
  setDhanConfig,
  setKiteConfig,
  setLiteLLMConfig,
  setOmniRouteConfig,
} from '@/services/api'

function ModelTab() {
  const queryClient = useQueryClient()
  const { data: models } = useQuery({ queryKey: ['models'], queryFn: getModels })
  const { data: active } = useQuery({ queryKey: ['activeModel'], queryFn: getActiveModel })
  const { data: fallback } = useQuery({ queryKey: ['fallbackModel'], queryFn: getFallbackModel })

  const saveFallback = useMutation({
    mutationFn: setFallbackModel,
    onSuccess: (_data, model) => {
      queryClient.setQueryData(['fallbackModel'], { model })
      toast.success(model ? `Unattended runs fall back to ${model}` : 'Fallback model cleared')
    },
    onError: (e) => toast.error(e.message),
  })

  const save = useMutation({
    mutationFn: setActiveModel,
    onSuccess: (_data, model) => {
      queryClient.setQueryData(['activeModel'], { model })
      toast.success(`Default model set to ${model}`)
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Default model</p>
        <Select value={active?.model ?? ''} onValueChange={(model) => model && save.mutate(String(model))}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Select a model" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {(models ?? []).map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Used for scans, reports, and new chats. Any local Llama, OmniRoute, or LiteLLM model supports the
          tool-calling chatbot (scraping, scans, price lookups); other providers fall back to plain
          retrieval-augmented answers.
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Fallback for unattended runs</p>
        <Select
          value={fallback?.model || 'none'}
          onValueChange={(model) => saveFallback.mutate(model === 'none' ? '' : String(model))}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="None" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            <SelectItem value="none">None — a run fails if the default is unreachable</SelectItem>
            {(models ?? [])
              .filter((m) => m.id !== active?.model)
              .map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.label}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Only used when the default model fails — a proxy without egress, a provider that's down, Ollama not
          running. A workflow runs at 09:15 with nobody watching, so without a fallback one unreachable
          provider ends every armed workflow at its agent step. A local model is the dependable choice here.
          The run says which model answered.
        </p>
      </div>

      <p className="text-xs text-muted-foreground">
        Providers and API keys for OmniRoute are managed in the{' '}
        <a
          href="http://localhost:20128"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline hover:text-foreground"
        >
          OmniRoute dashboard <ExternalLinkIcon className="size-3" />
        </a>
        . Models listed here come from its live catalog, plus LiteLLM's if configured in the LiteLLM tab; only
        local Llama is available when neither is running.
      </p>
    </div>
  )
}

function LiteLLMTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['litellmConfig'], queryFn: getLiteLLMConfig })
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [touched, setTouched] = useState(false)

  const displayBaseUrl = touched ? baseUrl : baseUrl || config?.base_url || ''

  const save = useMutation({
    mutationFn: () => setLiteLLMConfig(displayBaseUrl, apiKey),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['litellmConfig'] })
      queryClient.invalidateQueries({ queryKey: ['models'] })
      toast.success('LiteLLM connection saved')
      setApiKey('')
      setTouched(false)
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Proxy URL</p>
        <Input
          value={displayBaseUrl}
          onChange={(e) => {
            setBaseUrl(e.target.value)
            setTouched(true)
          }}
          placeholder="http://localhost:4000"
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">API key</p>
        <Input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={config?.has_api_key ? '•••• saved - leave blank to keep it' : 'sk-...'}
        />
      </div>
      <Button size="sm" onClick={() => save.mutate()} disabled={!displayBaseUrl || save.isPending}>
        Save connection
      </Button>
      <p className="text-xs text-muted-foreground">
        Point this at a running{' '}
        <a
          href="https://docs.litellm.ai/docs/simple_proxy"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline hover:text-foreground"
        >
          LiteLLM proxy <ExternalLinkIcon className="size-3" />
        </a>{' '}
        (e.g. <code>litellm --config config.yaml</code>). Its models then show up in the Model tab as{' '}
        <code>litellm/&lt;model&gt;</code>, with full tool-calling chatbot support.
      </p>
    </div>
  )
}

// OmniRoute is the only backend that needs no configuration to work: `omniroute serve` on
// localhost is the default, and its keyless free providers answer with no account at all. This tab
// exists for the two cases that do need something - a gateway on another machine, and an endpoint
// key - and to explain what the auto routes in the Model tab actually do.
function OmniRouteTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['omnirouteConfig'], queryFn: getOmniRouteConfig })
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [touched, setTouched] = useState(false)

  const displayBaseUrl = touched ? baseUrl : baseUrl || config?.base_url || ''

  const save = useMutation({
    mutationFn: () => setOmniRouteConfig(displayBaseUrl, apiKey),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['omnirouteConfig'] })
      queryClient.invalidateQueries({ queryKey: ['models'] })
      toast.success('OmniRoute connection saved')
      setApiKey('')
      setTouched(false)
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Gateway URL</p>
        <Input
          value={displayBaseUrl}
          onChange={(e) => {
            setBaseUrl(e.target.value)
            setTouched(true)
          }}
          placeholder={config?.default_base_url ?? 'http://localhost:20128/v1'}
        />
        <p className="text-xs text-muted-foreground">
          Leave blank for the local gateway (<code>{config?.default_base_url}</code>). Only set this for an
          OmniRoute running on another machine.
        </p>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Endpoint key</p>
        <Input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            config?.has_api_key ? '•••• saved - leave blank to keep it' : 'Optional for a local gateway'
          }
        />
      </div>
      <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
        Save connection
      </Button>

      <div className="space-y-2 border-t pt-4">
        <p className="text-sm font-medium">Auto-routing</p>
        <p className="text-xs text-muted-foreground">
          These appear at the top of the Model tab. Each one routes across every connected provider, scored
          live, and <strong>falls back to the next healthy one</strong> when a model is rate-limited, out of
          quota, or failing — so a chat doesn't die because one free tier ran out.
        </p>
        <ul className="space-y-1 text-xs">
          {config?.auto_models.map((m) => (
            <li key={m.id} className="flex gap-2">
              <code className="shrink-0">{m.id}</code>
              <span className="text-muted-foreground">{m.label.replace(/^Auto · /, '')}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          <code>:free</code> restricts routing to free-tier models. OmniRoute's filter is{' '}
          <strong>fail-open</strong>: if no connected free model can serve a request it uses the full pool
          rather than failing, so treat it as a strong preference, not a billing guarantee.
        </p>
      </div>

      <p className="text-xs text-muted-foreground">
        Start the gateway with <code>npx omniroute serve</code> (or{' '}
        <a
          href="https://github.com/diegosouzapw/OmniRoute"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline hover:text-foreground"
        >
          install it <ExternalLinkIcon className="size-3" />
        </a>
        ), then connect providers in its own dashboard at <code>http://localhost:20128</code>. Its models show
        up in the Model tab by their own ids, with full tool-calling chatbot support.
      </p>
    </div>
  )
}

function CogencisTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['cogencisConfig'], queryFn: getCogencisConfig })
  const [token, setToken] = useState('')

  const save = useMutation({
    mutationFn: () => setCogencisToken(token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cogencisConfig'] })
      toast.success('Cogencis token saved')
      setToken('')
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Session bearer token</p>
        <Input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={config?.has_token ? '•••• saved - leave blank to keep it' : 'eyJhbGciOi...'}
        />
      </div>
      <Button size="sm" onClick={() => save.mutate()} disabled={!token || save.isPending}>
        Save token
      </Button>
      <p className="text-xs text-muted-foreground">
        Adds Cogencis news coverage (matched by ISIN) alongside the default Yahoo Finance news on each stock's
        page. This token comes from your own signed-in session at{' '}
        <a
          href="https://iinvest.cogencis.com"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline hover:text-foreground"
        >
          iinvest.cogencis.com <ExternalLinkIcon className="size-3" />
        </a>{' '}
        - open dev tools, Network tab, find any <code>data.cogencis.com</code> request, and copy its{' '}
        <code>authorization: Bearer …</code> header value (without the "Bearer " prefix). It expires after
        about 24 hours, so you'll need to paste in a fresh one here when stock news stops picking up new
        Cogencis articles.
      </p>
    </div>
  )
}

/** screener.in stops serving screens to an anonymous visitor after a handful of them, which is what
 *  a screen workflow hits at 06:15 with nobody there to log in. Pasting the session cookie from your
 *  own signed-in browser lets those runs open screens. Never a password - this app doesn't log in. */
function ScreenerTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['screenerConfig'], queryFn: getScreenerConfig })
  const [cookie, setCookie] = useState('')

  const save = useMutation({
    mutationFn: () => setScreenerConfig(cookie.trim()),
    onSuccess: (next) => {
      queryClient.setQueryData(['screenerConfig'], next)
      toast.success('screener.in session saved')
      setCookie('')
    },
    onError: (e) => toast.error(e.message),
  })
  const clear = useMutation({
    mutationFn: clearScreenerConfig,
    onSuccess: (next) => {
      queryClient.setQueryData(['screenerConfig'], next)
      toast.success('screener.in session removed')
    },
    onError: (e) => toast.error(e.message),
  })
  const test = useMutation({
    mutationFn: testScreener,
    onSuccess: (r) => toast.success(`Opened “${r.name}” — ${r.total} companies`),
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Session cookie (`sessionid`)</p>
        <Input
          type="password"
          value={cookie}
          onChange={(e) => setCookie(e.target.value)}
          placeholder={config?.has_session ? '•••• saved - leave blank to keep it' : 'e.g. 8x1k…'}
        />
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => save.mutate()} disabled={!cookie.trim() || save.isPending}>
          Save
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => test.mutate()}
          disabled={!config?.has_session || !!cookie.trim() || test.isPending}
          title={cookie.trim() ? 'Save first' : undefined}
        >
          {test.isPending && <Spinner className="size-3.5" />}
          Open a test screen
        </Button>
        {config?.has_session && (
          <Button size="sm" variant="ghost" onClick={() => clear.mutate()} disabled={clear.isPending}>
            Remove
          </Button>
        )}
      </div>
      <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
        <li>
          Sign in at{' '}
          <a
            href="https://www.screener.in/login/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline hover:text-foreground"
          >
            screener.in <ExternalLinkIcon className="size-3" />
          </a>{' '}
          in your own browser.
        </li>
        <li>
          Open dev tools → Application (or Storage) → Cookies → <code>https://www.screener.in</code>, and copy
          the value of <code>sessionid</code>.
        </li>
        <li>
          Paste it above and save, then <strong>Open a test screen</strong> to check it.
        </li>
      </ol>
      <p className="text-xs text-muted-foreground">
        It's a session, so it expires — when screen runs start failing with a login message, paste a fresh
        one. The cookie is stored in your own database and sent only to screener.in; it is never shown back
        here, and this app never asks for your screener.in password.
      </p>
    </div>
  )
}

/** The one account. Password + PIN, a 48-hour trusted-device window, and the recovery code.
 *  See docs/authentication.md. */
/** A disabled button fires no hover, so the tooltip hangs off a wrapping span instead. */
function Why({ why, children }: { why?: string; children: ReactNode }) {
  if (!why) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-block cursor-not-allowed" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{why}</TooltipContent>
    </Tooltip>
  )
}

function AccountTab() {
  const queryClient = useQueryClient()
  const { data: status } = useQuery({ queryKey: ['authStatus'], queryFn: getAuthStatus })
  const [currentPassword, setCurrentPassword] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [currentOtp, setCurrentOtp] = useState('')
  const [setupKey, setSetupKey] = useState<{ secret: string; uri: string; qr: string } | null>(null)
  const [firstOtp, setFirstOtp] = useState('')

  useEffect(() => {
    if (status?.username) setUsername((u) => u || status.username || '')
  }, [status?.username])

  const minPin = status?.pin_length ?? 6
  const proven =
    currentPassword.length > 0 && currentPin.length >= minPin && (!status?.totp || currentOtp.length === 6)
  const why = proven
    ? undefined
    : `Enter your current password and PIN${status?.totp ? ' and authenticator code' : ''} in "Confirm it's you" first`
  const forget = () => {
    setCurrentPassword('')
    setCurrentPin('')
    setCurrentOtp('')
  }

  const totpBegin = useMutation({
    mutationFn: () => totpStart(currentPassword, currentPin),
    onSuccess: (r) => {
      setSetupKey(r)
      forget()
    },
    onError: (e) => toast.error(e.message),
  })
  const totpOn = useMutation({
    mutationFn: () => totpConfirm(firstOtp),
    onSuccess: () => {
      setSetupKey(null)
      setFirstOtp('')
      queryClient.invalidateQueries({ queryKey: ['authStatus'] })
      toast.success('Authenticator on — every other browser was signed out')
    },
    onError: (e) => toast.error(e.message),
  })
  const totpStop = useMutation({
    mutationFn: () => totpOff(currentPassword, currentPin, currentOtp),
    onSuccess: () => {
      forget()
      queryClient.invalidateQueries({ queryKey: ['authStatus'] })
      toast.success('Authenticator off')
    },
    onError: (e) => toast.error(e.message),
  })

  const save = useMutation({
    mutationFn: () =>
      changeCredentials(
        { username, password, pin },
        { password: currentPassword, pin: currentPin, code: currentOtp },
      ),
    onSuccess: () => {
      forget()
      setPassword('')
      setPin('')
      queryClient.invalidateQueries({ queryKey: ['authStatus'] })
      toast.success('Changed — every other browser was signed out and untrusted')
    },
    onError: (e) => toast.error(e.message),
  })

  const regenerate = useMutation({
    mutationFn: () => newRecoveryCode(currentPassword, currentPin, currentOtp),
    onSuccess: (r) => {
      setCode(r.recovery_code)
      forget()
      toast.success('New code issued — the previous one no longer works')
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
      <div className="lg:col-span-2">
        <p className="text-sm font-medium">Signed in as {status?.username ?? '—'}</p>
        <p className="text-xs text-muted-foreground">
          One account, on this machine only. Sign in with the password and PIN; for the next 48 hours this
          browser unlocks with the PIN alone. The password, PIN and recovery code are hashed (scrypt) — none
          of them can be read back.
        </p>
      </div>

      <div className="space-y-2 rounded-md border border-border p-3 lg:col-span-2">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Confirm it's you
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input
            type="password"
            placeholder="Current password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <Input
            type="password"
            inputMode="numeric"
            placeholder="Current PIN"
            autoComplete="off"
            value={currentPin}
            onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
          />
          {status?.totp && (
            <Input
              inputMode="numeric"
              placeholder="Authenticator code"
              autoComplete="one-time-code"
              value={currentOtp}
              onChange={(e) => setCurrentOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">Needed for every action below.</p>
      </div>

      <div className="space-y-2 rounded-md border border-border p-3">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">New credentials</p>
        <Input placeholder="Display name" value={username} onChange={(e) => setUsername(e.target.value)} />
        <Input
          type="password"
          placeholder="New password (8+ characters)"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Input
          type="password"
          inputMode="numeric"
          placeholder={`New PIN (${minPin}-12 digits)`}
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        />
        <Why why={why}>
          <Button
            size="sm"
            disabled={
              !proven || !username.trim() || password.length < 8 || pin.length < minPin || save.isPending
            }
            onClick={() => save.mutate()}
          >
            {save.isPending && <Spinner className="size-4" />}
            Change credentials
          </Button>
        </Why>
        <p className="text-xs text-muted-foreground">
          Saving ends every session except this one, and untrusts every other browser — which is how you cut
          off a device you no longer have.
        </p>
      </div>

      <div className="space-y-2 rounded-md border border-border p-3">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Recovery code</p>
        <p className="text-xs text-muted-foreground">
          {status?.has_recovery_code
            ? 'One code exists. It was shown once; issuing a new one replaces it.'
            : 'No code is set — issue one so you can get back in from away.'}
        </p>
        {code && (
          <p className="rounded-md border bg-muted/40 p-2 text-center font-mono text-sm tracking-wider select-all">
            {code}
          </p>
        )}
        <Why why={why}>
          <Button
            size="sm"
            variant="outline"
            disabled={!proven || regenerate.isPending}
            onClick={() => regenerate.mutate()}
          >
            {regenerate.isPending && <Spinner className="size-4" />}
            Issue a new recovery code
          </Button>
        </Why>
        <p className="text-xs text-muted-foreground">
          Copy it now — it is stored hashed and cannot be shown again. Anyone holding it can reset the login
          from anywhere, so keep it where you keep the password.
        </p>
      </div>

      <div className="space-y-2 rounded-md border border-border p-3">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Authenticator app
        </p>
        <p className="text-xs text-muted-foreground">
          {status?.totp
            ? 'On. Every full sign-in, on any browser or the phone app, also asks for the 6-digit code. The PIN-only unlock inside 48 hours does not.'
            : 'Off. Turn it on and every full sign-in also needs a 6-digit code from an authenticator app on your phone.'}
        </p>
        {setupKey ? (
          <div className="space-y-2">
            <img
              src={setupKey.qr}
              alt="QR code to scan with the authenticator app"
              className="mx-auto size-44 rounded-md bg-white p-2"
            />
            <p className="text-xs">
              Scan it with the authenticator app, or add an account with this setup key (time-based), or{' '}
              <a className="underline" href={setupKey.uri}>
                open it in the app
              </a>{' '}
              on this phone:
            </p>
            <p className="rounded-md border bg-muted/40 p-2 text-center font-mono text-sm tracking-wider break-all select-all">
              {setupKey.secret.match(/.{1,4}/g)?.join(' ')}
            </p>
            <Input
              inputMode="numeric"
              placeholder="First 6-digit code from the app"
              autoComplete="one-time-code"
              value={firstOtp}
              onChange={(e) => setFirstOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <Button
              size="sm"
              disabled={firstOtp.length !== 6 || totpOn.isPending}
              onClick={() => totpOn.mutate()}
            >
              {totpOn.isPending && <Spinner className="size-4" />}
              Turn on
            </Button>
          </div>
        ) : status?.totp ? (
          <Why why={why}>
            <Button
              size="sm"
              variant="outline"
              disabled={!proven || totpStop.isPending}
              onClick={() => totpStop.mutate()}
            >
              {totpStop.isPending && <Spinner className="size-4" />}
              Turn off
            </Button>
          </Why>
        ) : (
          <Why why={why}>
            <Button
              size="sm"
              variant="outline"
              disabled={!proven || totpBegin.isPending}
              onClick={() => totpBegin.mutate()}
            >
              {totpBegin.isPending && <Spinner className="size-4" />}
              Set up
            </Button>
          </Why>
        )}
        {!setupKey && !proven && (
          <p className="text-xs text-amber-500">
            Enter your current password and PIN{status?.totp ? ' and a code' : ''} in “Confirm it's you” above
            first.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Lost the phone with the app? The recovery code resets the login and turns the authenticator off.
        </p>
      </div>
    </div>
  )
}

/** The local Laya classifier - typed decisions (pick one / rate / yes-no) with calibrated
 *  confidence, in one forward pass, beside the chat model rather than instead of it. */
function ClassifierTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['classifierConfig'], queryFn: getClassifierConfig })
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setClassifierConfig(enabled),
    onSuccess: (next) => {
      queryClient.setQueryData(['classifierConfig'], next)
      toast.success(next.enabled ? 'Classifier on — the model loads on first use' : 'Classifier off')
    },
    onError: (e) => toast.error(e.message),
  })

  if (!config) return <p className="text-sm text-muted-foreground">Loading…</p>

  return (
    <div className="space-y-4">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={config.enabled}
          disabled={!config.installed || toggle.isPending}
          onChange={(e) => toggle.mutate(e.target.checked)}
        />
        <span>
          <span className="font-medium">Use the Laya classifier</span>
          <span className="block text-xs text-muted-foreground">
            {config.model} · runs locally · ~1.7 GB, downloaded from Hugging Face on first use
            {config.loaded ? ' · loaded' : ''}
          </span>
        </span>
      </label>
      {!config.installed && (
        <p className="rounded-md bg-warning/10 px-2 py-1.5 text-xs text-warning">
          The <code>laya</code> package isn't installed in the backend's environment — run{' '}
          <code>pip install -r requirements.txt</code> and restart.
        </p>
      )}
      <div className="space-y-1.5 text-xs text-muted-foreground">
        <p className="text-sm font-medium text-foreground">What it does when on</p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            <span className="text-foreground">Chat guard rails</span> — flags a message that contains
            credentials, and tool results (scraped news, pages) that try to instruct the assistant. It warns;
            it never blocks.
          </li>
          <li>
            <span className="text-foreground">News tags</span> — every scraped story gets an event type and a
            materiality rating in the background, shown on Events, Top news and the stock page, with a
            “Material only” filter. Turning it on backfills stories already saved.
          </li>
          <li>
            <span className="text-foreground">Journal suggestions</span> — “Suggest from notes” in a trade’s
            review pre-selects the mistake and emotion the notes describe. You confirm by saving.
          </li>
          <li>
            <span className="text-foreground">classify_text tool</span> — the chat agent and workflow tool
            nodes can ask it any pick-one, rate-on-a-scale or yes/no question about a piece of text.
          </li>
        </ul>
        <p>
          It reads only the text it’s given — it has no knowledge of companies beyond that. Off means
          everything behaves exactly as it did without it.
        </p>
      </div>
    </div>
  )
}

/** Where workflow notifications go when the app isn't open. Each workflow opts in on its own
 *  Notifications tab; this is only the destination. */
function TelegramTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['telegramConfig'], queryFn: getTelegramConfig })
  const [token, setToken] = useState('')
  const [chatId, setChatId] = useState<string | null>(null)
  const chat = chatId ?? config?.chat_id ?? ''

  const save = useMutation({
    mutationFn: () => setTelegramConfig({ bot_token: token, chat_id: chat }),
    onSuccess: (next) => {
      queryClient.setQueryData(['telegramConfig'], next)
      toast.success('Telegram saved')
      setToken('')
      setChatId(null)
    },
    onError: (e) => toast.error(e.message),
  })
  const test = useMutation({
    mutationFn: testTelegram,
    onSuccess: () => toast.success('Test message sent — check the chat'),
    onError: (e) => toast.error(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['telegramConfig'] }),
  })

  const dirty = !!token || (chatId !== null && chatId !== (config?.chat_id ?? ''))
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Bot token</p>
        <Input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={config?.has_token ? '•••• saved - leave blank to keep it' : '123456789:AA…'}
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Chat id</p>
        <Input value={chat} onChange={(e) => setChatId(e.target.value)} placeholder="e.g. 123456789" />
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
          Save
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => test.mutate()}
          disabled={!config?.has_token || !config?.chat_id || dirty || test.isPending}
          title={dirty ? 'Save first' : undefined}
        >
          {test.isPending && <Spinner className="size-3.5" />}
          Send test message
        </Button>
      </div>
      {config?.last_error && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          Last send failed: {config.last_error}
        </p>
      )}
      <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
        <li>
          In Telegram, message <code>@BotFather</code>, send <code>/newbot</code>, and paste the token it
          gives you above.
        </li>
        <li>Open a chat with your new bot and send it any message — a bot can't write to you first.</li>
        <li>
          For the chat id, open <code>https://api.telegram.org/bot&lt;token&gt;/getUpdates</code> and copy{' '}
          <code>message.chat.id</code>.
        </li>
        <li>
          Then turn on <strong>Send to Telegram</strong> on each workflow's Notifications tab. Quiet hours and
          mute apply here too.
        </li>
      </ol>
    </div>
  )
}

function DhanTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['brokerConfig'], queryFn: getBrokerConfig })
  const [clientId, setClientId] = useState('')
  const [accessToken, setAccessToken] = useState('')

  const save = useMutation({
    mutationFn: () => setDhanConfig(clientId, accessToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['brokerConfig'] })
      queryClient.invalidateQueries({ queryKey: ['holdings'] })
      toast.success('Dhan credentials saved')
      setClientId('')
      setAccessToken('')
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Dhan client ID</p>
        <Input
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder={config?.dhan?.has_credentials ? '•••• saved - leave blank to keep it' : '1000000000'}
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Access token</p>
        <Input
          type="password"
          value={accessToken}
          onChange={(e) => setAccessToken(e.target.value)}
          placeholder={
            config?.dhan?.has_credentials ? '•••• saved - leave blank to keep it' : 'eyJhbGciOi...'
          }
        />
      </div>
      <Button
        size="sm"
        onClick={() => save.mutate()}
        disabled={!clientId.trim() || !accessToken.trim() || save.isPending}
      >
        Save credentials
      </Button>
      <p className="text-xs text-muted-foreground">
        From your Dhan account's{' '}
        <a
          href="https://web.dhan.co/"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline hover:text-foreground"
        >
          API access section <ExternalLinkIcon className="size-3" />
        </a>{' '}
        (Profile → DhanHQ Trading APIs) — generates an access token that expires after some time, so you'll
        need to paste in a fresh one here once it does. Powers the Holdings page; pick the active broker
        there.
      </p>
    </div>
  )
}

function KiteTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['brokerConfig'], queryFn: getBrokerConfig })
  const [apiKey, setApiKey] = useState('')
  const [apiSecret, setApiSecret] = useState('')

  const save = useMutation({
    mutationFn: () => setKiteConfig(apiKey, apiSecret),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['brokerConfig'] })
      toast.success('Kite credentials saved')
      setApiKey('')
      setApiSecret('')
    },
    onError: (e) => toast.error(e.message),
  })

  const connect = useMutation({
    mutationFn: getKiteLoginUrl,
    onSuccess: ({ url }) => {
      window.location.href = url
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Kite Connect API key</p>
        <Input
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            config?.kite?.has_credentials ? '•••• saved - leave blank to keep it' : 'abcd1234efgh5678'
          }
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">API secret</p>
        <Input
          type="password"
          value={apiSecret}
          onChange={(e) => setApiSecret(e.target.value)}
          placeholder={
            config?.kite?.has_credentials ? '•••• saved - leave blank to keep it' : 'eyJhbGciOi...'
          }
        />
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={() => save.mutate()}
          disabled={!apiKey.trim() || !apiSecret.trim() || save.isPending}
        >
          Save credentials
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => connect.mutate()}
          disabled={!config?.kite?.has_credentials || connect.isPending}
        >
          {config?.kite?.logged_in_today ? 'Reconnect to Kite' : 'Connect to Kite'}
        </Button>
        {config?.kite?.logged_in_today && (
          <Badge variant="secondary" className="text-up">
            Logged in today
          </Badge>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        From your app at{' '}
        <a
          href="https://developers.kite.trade/apps"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline hover:text-foreground"
        >
          developers.kite.trade/apps <ExternalLinkIcon className="size-3" />
        </a>{' '}
        - set its Redirect URL to <code>http://localhost:8010/api/kite/callback</code> (the backend's own
        port, not the frontend's). Unlike Dhan, Kite has no long-lived token: "Connect to Kite" logs you in
        through Zerodha and the session lasts until the next trading day's reset, so you'll need to reconnect
        each morning before Holdings can sync.
      </p>
    </div>
  )
}

function BrokerTab() {
  const { broker } = useSearch({ strict: false })
  const navigate = useNavigate()
  const setBroker = (next: string) =>
    navigate({
      search: ((prev: Record<string, unknown>) => ({ ...prev, broker: next })) as never,
      replace: true,
    })

  return (
    <Tabs value={broker} onValueChange={setBroker}>
      <TabsList>
        <TabsIndicator />
        <TabsTab value="dhan" className="gap-1.5">
          <BrokerLogo broker="dhan" /> Dhan
        </TabsTab>
        <TabsTab value="kite" className="gap-1.5">
          <BrokerLogo broker="kite" /> Kite
        </TabsTab>
      </TabsList>
      <TabsPanel value="dhan" className="pt-4">
        <DhanTab />
      </TabsPanel>
      <TabsPanel value="kite" className="pt-4">
        <KiteTab />
      </TabsPanel>
    </Tabs>
  )
}

function WatchRulesTab() {
  const queryClient = useQueryClient()
  const { data: rules } = useQuery({ queryKey: ['watchRules'], queryFn: getWatchRules })

  // Only `results` stays on useState - it's fetched check output keyed by rule id, not form input.
  const [results, setResults] = useState<Record<number, RuleCheck | RuleCheck[]>>({})

  const form = useForm({
    resolver: zodResolver(watchRuleSchema),
    defaultValues: { name: '', criteria: '' },
  })

  const create = useMutation({
    mutationFn: ({ name, criteria }: { name: string; criteria: string }) =>
      createWatchRule({ name, text: criteria }),
    onSuccess: ({ criteria }) => {
      queryClient.invalidateQueries({ queryKey: ['watchRules'] })
      const parts = []
      if (criteria.max_pe != null) parts.push(`P/E under ${criteria.max_pe}`)
      if (criteria.ema_short && criteria.ema_long)
        parts.push(`EMA${criteria.ema_short} above EMA${criteria.ema_long}`)
      if (criteria.no_negative_events_days != null)
        parts.push(`no negative events in ${criteria.no_negative_events_days}d`)
      toast.success('Watch rule saved', { description: parts.join(' · ') })
      form.reset()
    },
    onError: (e) => toast.error(e.message),
  })

  const remove = useMutation({
    mutationFn: deleteWatchRule,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['watchRules'] }),
  })

  const check = async (rule: WatchRule) => {
    try {
      const result = await checkWatchRule(rule.id)
      setResults((prev) => ({ ...prev, [rule.id]: result }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={form.handleSubmit((values) => create.mutate(values))} className="space-y-2">
        <TextField form={form} name="name" placeholder="Rule name, e.g. buy dip" />
        <TextAreaField
          form={form}
          name="criteria"
          placeholder="P/E under 25 AND no negative-sentiment event in last 14 days AND EMA20 above EMA50"
          rows={3}
        />
        <p className="text-xs text-muted-foreground">
          Write your own criteria in plain English - the model parses it into P/E, EMA crossover, and/or
          recent-negative-event checks. All of them must hold for the rule to pass. A rule isn't tied to any
          one stock - checking it here runs it against your whole watchlist, and in chat{' '}
          <code>/rule name</code> checks every watchlisted stock while <code>/rule name SYMBOL</code> checks
          just one.
        </p>
        <Button type="submit" size="sm" disabled={create.isPending}>
          {create.isPending ? 'Parsing…' : 'Add rule'}
        </Button>
      </form>

      <div className="space-y-2">
        {(rules ?? []).map((rule) => {
          const result = results[rule.id]
          return (
            <div key={rule.id} className="rounded-md border border-border p-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-medium">{rule.name}</span>
                  {rule.rule_text && (
                    <span className="block truncate text-xs text-muted-foreground" title={rule.rule_text}>
                      {rule.rule_text}
                    </span>
                  )}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => check(rule)}>
                    Check
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Delete rule ${rule.name}`}
                    onClick={() => remove.mutate(rule.id)}
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                </div>
              </div>
              {Array.isArray(result) && (
                <div className="mt-2 space-y-2">
                  {result.length === 0 && (
                    <p className="text-xs text-muted-foreground">No watchlisted stocks to check against.</p>
                  )}
                  {result.map((r) => (
                    <div key={r.symbol}>
                      <Badge variant={r.passed ? 'success' : 'destructive'}>
                        {r.symbol} — {r.passed ? 'Met' : 'Not met'}
                      </Badge>
                      {r.checks.map((c, i) => (
                        <p key={i} className="text-xs text-muted-foreground">
                          {c.passed ? '✅' : '❌'} {c.label} — {c.detail}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {rules?.length === 0 && <p className="text-xs text-muted-foreground">No watch rules yet.</p>}
      </div>
    </div>
  )
}

// Minimum gap enforced between symbols server-side (api.py's BULK_COLLECT_INTERVAL_SECONDS) -
// mirrored here only for the copy below, not to actually throttle anything client-side.
const BULK_COLLECT_INTERVAL_SECONDS = 5

function DataCollectionTab() {
  const queryClient = useQueryClient()
  const { data: sourcesData } = useQuery({ queryKey: ['priceSources'], queryFn: getPriceSources })
  const sources = sourcesData?.sources ?? []
  const [source, setSource] = useState('')
  useEffect(() => {
    if (!source && sourcesData?.default) setSource(sourcesData.default)
  }, [source, sourcesData])

  const [symbols, setSymbols] = useState<string[]>([])
  const toggleSymbol = (symbol: string) =>
    setSymbols((s) => (s.includes(symbol) ? s.filter((x) => x !== symbol) : [...s, symbol]))
  const removeSymbol = (symbol: string) => setSymbols((s) => s.filter((x) => x !== symbol))

  const { data: status } = useQuery({
    queryKey: ['bulkCollectStatus'],
    queryFn: getBulkCollectStatus,
    refetchInterval: (query) => (query.state.data?.running ? 1500 : false),
  })
  const running = !!status?.running

  const start = useMutation({
    mutationFn: () => collectMaxHistoryBulk(symbols, source),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['bulkCollectStatus'] }),
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm font-medium">Multi-stock max-history collector</p>
        <p className="text-xs text-muted-foreground">
          Collects full price history for several symbols one at a time, at least{' '}
          {BULK_COLLECT_INTERVAL_SECONDS}s apart, using the source below - see the source selector next to any
          "Collect max data" button elsewhere in the app for the same per-symbol version of this.
        </p>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">Source</label>
        <SourceSelect sources={sources} value={source} onChange={setSource} className="w-full" />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">Symbols</label>
        <StockMasterCombobox selected={symbols} onSelect={toggleSymbol} />
        {symbols.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input p-2">
            {symbols.map((symbol) => (
              <span
                key={symbol}
                className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs"
              >
                {symbol}
                <button type="button" aria-label={`Remove ${symbol}`} onClick={() => removeSymbol(symbol)}>
                  <XIcon className="size-3 text-muted-foreground hover:text-foreground" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <Button
        size="sm"
        onClick={() => start.mutate()}
        disabled={symbols.length === 0 || running || start.isPending}
      >
        {running ? <Spinner className="size-4" /> : <DatabaseIcon className="size-4" />}
        Start collecting {symbols.length > 0 ? `(${symbols.length})` : ''}
      </Button>

      {status && (status.running || status.results?.length > 0) && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-sm">
            {status.done}/{status.total} done
            {status.current_symbol ? ` - collecting ${status.current_symbol}…` : ''}
          </p>
          <div className="space-y-1">
            {status.results?.map((r) => (
              <div key={r.symbol} className="flex items-center gap-2 text-xs">
                {r.ok ? (
                  <CheckCircle2Icon className="size-3.5 shrink-0 text-up" />
                ) : (
                  <XCircleIcon className="size-3.5 shrink-0 text-down" />
                )}
                <span className="font-medium">{r.symbol}</span>
                {r.error && <span className="truncate text-muted-foreground">{r.error}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function ActivityTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({ queryKey: ['activitySettings'], queryFn: getActivitySettings })
  const [qualifiers, setQualifiers] = useState<Record<string, boolean> | null>(null)
  const [goalMinutes, setGoalMinutes] = useState('')

  useEffect(() => {
    if (config) {
      setQualifiers(config.qualifiers)
      setGoalMinutes(String(config.daily_goal_minutes))
    }
  }, [config])

  const save = useMutation({
    mutationFn: () =>
      setActivitySettings({ qualifiers: qualifiers ?? {}, daily_goal_minutes: Number(goalMinutes) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activitySettings'] })
      queryClient.invalidateQueries({ queryKey: ['activitySummary'] })
      toast.success('Activity settings saved')
    },
    onError: (e) => toast.error(e.message),
  })

  if (!qualifiers) return <p className="text-sm text-muted-foreground">Loading…</p>

  const toggle = (key: string) => setQualifiers((q) => ({ ...q, [key]: !q?.[key] }))
  const atLeastOneEnabled = Object.values(qualifiers).some(Boolean)

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">What counts as "showing up" for a day</p>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={qualifiers.trade} onChange={() => toggle('trade')} />
            Logging a manual trade
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={qualifiers.analyze} onChange={() => toggle('analyze')} />
            Running an Auto backtest
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={qualifiers.review} onChange={() => toggle('review')} />
            Reviewing the watchlist or events
          </label>
        </div>
        {!atLeastOneEnabled && <p className="text-xs text-destructive">At least one must stay enabled.</p>}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Daily usage-time goal</p>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min="1"
            value={goalMinutes}
            onChange={(e) => setGoalMinutes(e.target.value)}
            className="w-24"
          />
          <span className="text-sm text-muted-foreground">minutes/day</span>
        </div>
      </div>

      <Button
        size="sm"
        onClick={() => save.mutate()}
        disabled={!atLeastOneEnabled || !goalMinutes || save.isPending}
      >
        Save
      </Button>
      <p className="text-xs text-muted-foreground">
        Drives the streak/guilt banner shown across the app and the Profile modal's stats (the Profile icon
        above Settings).
      </p>
    </div>
  )
}

function ManualBacktestTab() {
  const queryClient = useQueryClient()
  const { data: config } = useQuery({
    queryKey: ['manualBacktestSettings'],
    queryFn: getManualBacktestSettings,
  })
  const [setups, setSetups] = useState<string[] | null>(null)
  const [mistakes, setMistakes] = useState<string[]>([])
  const [tolerance, setTolerance] = useState('')
  const [openingBalance, setOpeningBalance] = useState('')

  useEffect(() => {
    if (config) {
      setSetups(config.setups)
      setMistakes(config.mistakes ?? [])
      setTolerance(String(config.risk_deviation_tolerance_pct))
      setOpeningBalance(String(config.opening_balance))
    }
  }, [config])

  const save = useMutation({
    mutationFn: () =>
      setManualBacktestSettings({
        setups: setups ?? [],
        mistakes,
        risk_deviation_tolerance_pct: Number(tolerance),
        opening_balance: Number(openingBalance),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['manualBacktestSettings'] })
      toast.success('Backtesting settings saved')
    },
    onError: (e) => toast.error(e.message),
  })

  if (!setups) return <p className="text-sm text-muted-foreground">Loading…</p>

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Setups</p>
        <TagInput value={setups} onChange={setSetups} placeholder="Add a setup, e.g. Breakout…" />
        <p className="text-xs text-muted-foreground">
          Suggested values for the Setup field when logging a manual trade - what you actually type there
          isn't restricted to this list, it's just autocomplete so the same setup name stays spelled the same
          way across trades (needed for the per-setup breakdown on the Overview tab to group correctly).
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Mistakes</p>
        <TagInput value={mistakes} onChange={setMistakes} placeholder="Add a mistake, e.g. Moved stop…" />
        <p className="text-xs text-muted-foreground">
          What a trade review picks from. Keep "Normal loss" — it's where a loss that followed the plan goes,
          and it's left out of every mistake count. Renaming one here doesn't rewrite trades already tagged
          with the old name.
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Risk deviation tolerance</p>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min="0"
            value={tolerance}
            onChange={(e) => setTolerance(e.target.value)}
            className="w-24"
          />
          <span className="text-sm text-muted-foreground">%</span>
        </div>
        <p className="text-xs text-muted-foreground">
          How far actual risk (from stop-loss × quantity) can drift from a trade's planned "ideal risk" before
          it's flagged over/under-risked.
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Opening balance</p>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">₹</span>
          <Input
            type="number"
            min="0"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            className="w-32"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Starting point for the account-balance equity curve on the Manual backtesting Overview tab.
        </p>
      </div>

      <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
        Save
      </Button>
    </div>
  )
}

const EMPTY_SET = new Set()

// A stock can belong to several watchlists at once (composite symbol+list_name key on the
// backend), so this is a checkbox menu, not a single-select. Checking a list it isn't tracked
// under yet scrapes it first (same live-fetch path as the dashboard's "Add stock") since only
// tracked symbols can appear in a watchlist tab.
function WatchlistCell({
  symbol,
  lists,
  memberOf,
  tracked,
  onAdd,
  onRemove,
  onCreateList,
}: {
  symbol: string
  lists: string[]
  memberOf: Set<string>
  tracked: boolean
  onAdd: (symbol: string, listName: string, tracked: boolean) => void
  onRemove: (symbol: string, listName: string) => void
  onCreateList: (symbol: string, tracked: boolean) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button size="icon-sm" variant="ghost" aria-label={`Add ${symbol} to watchlist`} />}
      >
        <BookmarkIcon
          className={`size-3.5 ${memberOf.size ? 'text-primary' : 'text-muted-foreground'}`}
          fill={memberOf.size ? 'currentColor' : 'none'}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {lists.map((name) => (
          <DropdownMenuCheckboxItem
            key={name}
            checked={memberOf.has(name)}
            onCheckedChange={(checked) => (checked ? onAdd(symbol, name, tracked) : onRemove(symbol, name))}
          >
            {name}
          </DropdownMenuCheckboxItem>
        ))}
        {lists.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onClick={() => onCreateList(symbol, tracked)}>
          <PlusIcon className="size-4" /> New watchlist…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const BOARD_FILTERS = [
  { value: undefined, label: 'All' },
  { value: 'MAIN', label: 'Main board' },
  { value: 'SME', label: 'SME' },
]

function StocksMasterTab() {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  // undefined = both boards; the buttons set 'MAIN' or 'SME'.
  const [board, setBoard] = useState<string | undefined>(undefined)

  const { data, isLoading } = useQuery({
    queryKey: ['stocksMaster', query, board],
    queryFn: () => searchStocksMaster(query, board),
  })
  const stocks = data?.stocks ?? []

  // Shared cache keys with the dashboard (StocksList.jsx) - tracked-stock and watchlist state
  // stay in sync everywhere without a second fetch.
  const { data: trackedStocks = [] } = useQuery({ queryKey: ['stocks'], queryFn: getStocks })
  const trackedSymbols = useMemo(() => new Set(trackedStocks.map((s) => s.symbol)), [trackedStocks])
  const { data: watchlist = [] } = useQuery({ queryKey: ['watchlist'], queryFn: getWatchlist })
  const { data: listNames = [] } = useQuery({ queryKey: ['watchlists'], queryFn: getWatchlistNames })
  const membersOf = useMemo(() => {
    const m = new Map()
    watchlist.forEach((w) => {
      if (!m.has(w.symbol)) m.set(w.symbol, new Set())
      m.get(w.symbol).add(w.list_name)
    })
    return m
  }, [watchlist])
  const refreshWatchlist = () =>
    ['stocks', 'watchlist', 'watchlists'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))

  const addToWatchlist = async (symbol: string, listName: string, tracked: boolean) => {
    if (!tracked) {
      try {
        await addStock(symbol)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
        return
      }
    }
    await fetch(`/api/watchlist/${symbol}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ list_name: listName }),
    })
    toast.success(`${symbol} added to ${listName}`)
    refreshWatchlist()
  }

  const removeFromWatchlist = async (symbol: string, listName: string) => {
    await fetch(`/api/watchlist/${symbol}?list_name=${encodeURIComponent(listName)}`, { method: 'DELETE' })
    toast.success(`${symbol} removed from ${listName}`)
    refreshWatchlist()
  }

  const createListAndAdd = (symbol: string, tracked: boolean) => {
    const name = window.prompt('New watchlist name (e.g. Banking, IT, Long term)')
    if (name?.trim()) addToWatchlist(symbol, name.trim(), tracked)
  }

  // The board split in the toast is the receipt: an SME export whose rows came back as 0 SME means
  // the file wasn't the EMERGE one (or its SERIES column was empty), and that's worth seeing
  // immediately rather than discovering later via a missing badge.
  // BSE arrives as one API call rather than a file. The toast splits merged from added because
  // those are the two different outcomes: a company already on NSE gaining its scrip code, versus a
  // BSE-exclusive listing becoming a new row. Mostly merges is the healthy shape.
  const importBse = useMutation({
    mutationFn: importBseMaster,
    onSuccess: ({ merged, added }) => {
      queryClient.invalidateQueries({ queryKey: ['stocksMaster'] })
      toast.success(
        `BSE: ${merged.toLocaleString()} matched to existing stocks, ${added.toLocaleString()} new`,
      )
    },
    onError: (e) => toast.error(e.message),
  })

  const importCsv = useMutation({
    mutationFn: (file: File) => importStocksMaster(file),
    onSuccess: ({ imported, imported_sme: sme }) => {
      queryClient.invalidateQueries({ queryKey: ['stocksMaster'] })
      toast.success(`Imported ${imported} stocks${sme ? ` (${sme} SME)` : ''}`)
    },
    onError: (e) => toast.error(e.message),
  })

  const remove = useMutation({
    mutationFn: deleteStockMaster,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stocksMaster'] }),
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Listed-equity master</p>
          <p className="text-xs text-muted-foreground">
            {data ? (
              <>
                {(data.total ?? 0).toLocaleString()} stocks — {(data.main ?? 0).toLocaleString()} main board,{' '}
                {(data.sme ?? 0).toLocaleString()} SME. By exchange:{' '}
                {/* Three buckets, not two, and they add up to the total: a dual-listed company is
                    ONE row, so counting it under both exchanges would claim more stocks than
                    exist. The NSE/BSE totals beside each are what's tradable on that exchange -
                    exclusives plus the dual listings. */}
                <strong>{(data.nse ?? 0).toLocaleString()}</strong> on NSE (
                {(data.nse_only ?? 0).toLocaleString()} only there),{' '}
                <strong>{(data.bse ?? 0).toLocaleString()}</strong> on BSE (
                {(data.bse_only ?? 0).toLocaleString()} only there), {(data.both ?? 0).toLocaleString()} on
                both
              </>
            ) : (
              'Loading…'
            )}
            . Import NSE's EQUITY_L.csv for the main board and the EMERGE (SME) export for SME — same columns,
            and each row's board is read from its series code. <strong>Import BSE</strong> pulls BSE's whole
            active-equity list in one call and matches it onto these rows by ISIN, so a company listed on both
            exchanges stays one stock (gaining its BSE code) instead of becoming two. Search shows up to 30
            matches.
          </p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) importCsv.mutate(file)
            e.target.value = ''
          }}
        />
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => fileInput.current?.click()}
            disabled={importCsv.isPending}
          >
            {importCsv.isPending ? <Spinner className="size-4" /> : <UploadIcon className="size-4" />}
            Import CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => importBse.mutate()}
            disabled={importBse.isPending}
          >
            {importBse.isPending ? <Spinner className="size-4" /> : <DownloadIcon className="size-4" />}
            Import BSE
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by symbol, company name or ISIN…"
          className="min-w-48 flex-1"
        />
        <div className="flex shrink-0 items-center gap-1">
          {BOARD_FILTERS.map((b) => (
            <Button
              key={b.label}
              size="sm"
              variant={board === b.value ? 'default' : 'outline'}
              onClick={() => setBoard(b.value)}
            >
              {b.label}
            </Button>
          ))}
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Symbol</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Board</TableHead>
            <TableHead>Exchange</TableHead>
            <TableHead>Series</TableHead>
            <TableHead className="text-right">Lot</TableHead>
            <TableHead>Listed</TableHead>
            <TableHead>ISIN</TableHead>
            <TableHead className="w-8" />
            <TableHead className="w-8" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {stocks.map((s) => (
            <TableRow key={s.symbol}>
              <TableCell className="font-medium">{s.symbol}</TableCell>
              <TableCell className="max-w-56 truncate" title={s.name}>
                {s.name}
              </TableCell>
              <TableCell>
                {s.board === 'SME' ? (
                  <span className="text-warning">SME</span>
                ) : (
                  <span className="text-muted-foreground">Main</span>
                )}
              </TableCell>
              {/* Where this stock's prices come from. 'NSE + BSE' is a company listed on both,
                  held as ONE row - the BSE code rides along for BSE's own APIs, while charts and
                  quotes stay on the NSE line. */}
              <TableCell className="text-xs whitespace-nowrap">
                {s.exchange === 'BSE' ? (
                  <span className="text-accent">BSE</span>
                ) : s.bse_code ? (
                  <span className="text-muted-foreground" title={`BSE code ${s.bse_code}`}>
                    NSE + BSE
                  </span>
                ) : (
                  <span className="text-muted-foreground">NSE</span>
                )}
              </TableCell>
              <TableCell>{s.series}</TableCell>
              <TableCell className="text-right tabular-nums">{s.market_lot ?? '—'}</TableCell>
              <TableCell>{s.listing_date}</TableCell>
              <TableCell className="text-muted-foreground">{s.isin}</TableCell>
              <TableCell>
                <WatchlistCell
                  symbol={s.symbol}
                  lists={listNames}
                  memberOf={membersOf.get(s.symbol) ?? EMPTY_SET}
                  tracked={trackedSymbols.has(s.symbol)}
                  onAdd={addToWatchlist}
                  onRemove={removeFromWatchlist}
                  onCreateList={createListAndAdd}
                />
              </TableCell>
              <TableCell>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${s.symbol}`}
                  onClick={() => remove.mutate(s.symbol)}
                >
                  <Trash2Icon className="size-3.5" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!isLoading && stocks.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {data?.total ? 'No matches.' : 'Nothing imported yet - use "Import CSV" above.'}
        </p>
      )}
    </div>
  )
}

/** Navigation layout: the icon rail, the radial menu or the trading-day rail. Per browser. */
function NavStylePicker() {
  const style = useNavStyle()
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2">
      <div className="font-medium">Navigation</div>
      <div className="text-xs text-muted-foreground">How pages are reached. Saved in this browser.</div>
      <div role="radiogroup" aria-label="Navigation style" className="mt-2 grid gap-1.5 sm:grid-cols-3">
        {NAV_STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={style === s.id}
            onClick={() => setNavStyle(s.id)}
            className={cn(
              'rounded-md border px-2.5 py-2 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.98]',
              style === s.id ? 'border-accent bg-accent/10' : 'border-border hover:bg-muted',
            )}
          >
            <div className="text-sm font-medium">{s.label}</div>
            <div className="text-xs text-muted-foreground">{s.hint}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Minutes without input before the app stops updating (IdleSleep). Per browser. */
function IdlePicker() {
  const minutes = useIdleMinutes()
  // what is being typed: an empty box on the way to another number must not count as a choice
  const [text, setText] = useState<string | null>(null)
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2">
      <div className="font-medium">Sleep when idle</div>
      <div className="text-xs text-muted-foreground">
        With nothing touched for this long, the app stops updating until you come back, which saves battery.
        Algos, Live, Paper, Alerts and Risk stay awake in market hours, and alerts and scheduled jobs always
        run.
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {[0, 5, 10, 15, 30].map((m) => (
          <Button
            key={m}
            size="sm"
            variant="outline"
            aria-pressed={minutes === m}
            className={cn(minutes === m && 'border-accent bg-accent/10')}
            onClick={() => {
              setIdleMinutes(m)
              setText(null)
            }}
          >
            {m ? `${m} min` : 'Never'}
          </Button>
        ))}
        <label className="ml-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          or
          <Input
            type="number"
            min={1}
            max={IDLE_MAX}
            className="h-7 w-18 text-right tabular-nums"
            aria-label="Minutes before sleeping"
            value={text ?? (minutes || '')}
            placeholder={String(IDLE_DEFAULT)}
            onChange={(e) => {
              setText(e.target.value)
              if (Number(e.target.value) >= 1) setIdleMinutes(Number(e.target.value))
            }}
            onBlur={() => setText(null)}
          />
          minutes
        </label>
      </div>
    </div>
  )
}

/** Theme preset + live color editor (design system). Edits save in this browser; "Copy as preset"
 *  gives a block for src/design-system/tokens/themes.ts so a fork can ship its own theme. */
function AppearanceTab() {
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2">
          <div>
            <div className="font-medium">Theme</div>
            <div className="text-xs text-muted-foreground">A preset; your color edits sit on top of it.</div>
          </div>
          <ThemeSelector />
        </div>
        <NavStylePicker />
        <IdlePicker />
        <p className="text-xs text-muted-foreground">
          Change any color, the corner radius or the density on the right - every page updates as you edit. To
          make it the default for everyone running this repo, use <b>Copy as preset</b> and paste it into{' '}
          <code>src/design-system/tokens/themes.ts</code>.
        </p>
      </div>
      <ThemeCustomizer className="h-[70vh] min-h-[480px]" />
    </div>
  )
}

const SECTIONS: [string, string, () => ReactNode][] = [
  ['appearance', 'Appearance', () => <AppearanceTab />],
  ['account', 'Account', () => <AccountTab />],
  ['model', 'Model', () => <ModelTab />],
  ['litellm', 'LiteLLM', () => <LiteLLMTab />],
  ['omniroute', 'OmniRoute', () => <OmniRouteTab />],
  ['cogencis', 'Cogencis', () => <CogencisTab />],
  ['telegram', 'Telegram', () => <TelegramTab />],
  ['screener', 'Screener', () => <ScreenerTab />],
  ['classifier', 'Classifier', () => <ClassifierTab />],
  ['broker', 'Broker', () => <BrokerTab />],
  ['rules', 'Watch rules', () => <WatchRulesTab />],
  ['data', 'Collect data', () => <DataCollectionTab />],
  ['stocks', 'Manage stocks', () => <StocksMasterTab />],
  ['activity', 'Activity', () => <ActivityTab />],
  ['shortcuts', 'Shortcuts', () => <ShortcutsTab />],
  ['backtesting', 'Backtesting', () => <ManualBacktestTab />],
  ['accounts', 'Trade accounts', () => <TradeAccountsTab kind="journal" />],
  ['paper-accounts', 'Paper accounts', () => <TradeAccountsTab kind="paper" />],
  ['engine', 'Algo engine', () => <EngineSettingsTab />],
  ['chart-templates', 'Chart templates', () => <ChartTemplatesTab />],
  ['options', 'Options', () => <OptionsSettingsTab />],
]

export default function Settings() {
  const { tab } = useSearch({ from: '/settings' })
  const navigate = useNavigate({ from: '/settings' })
  usePageTitle('Settings')

  const setTab = (next: string) =>
    navigate({ search: (prev) => ({ ...prev, tab: next as typeof tab }), replace: true })

  // A phone: the list first, then one section at the whole width (Back returns to the list)
  if (isPhone()) {
    const picked = new URLSearchParams(location.search).has('tab')
    const section = SECTIONS.find(([v]) => v === tab)
    if (!picked || !section)
      return (
        <div>
          <h1 className="px-1 pb-3 text-2xl font-bold tracking-tight">Settings</h1>
          <ul className="overflow-hidden rounded-2xl border border-border bg-card">
            {SECTIONS.map(([v, label], i) => (
              <li key={v} className={i ? 'border-t border-border' : ''}>
                <button
                  type="button"
                  onClick={() => navigate({ search: (prev) => ({ ...prev, tab: v as typeof tab }) })}
                  className="flex h-13 w-full items-center justify-between px-4 text-left text-[15px] transition-transform duration-150 active:scale-[0.99]"
                >
                  {label}
                  <ChevronRightIcon className="size-4 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )
    return (
      <div>
        <button
          type="button"
          onClick={() =>
            history.length > 1 ? history.back() : navigate({ to: '/settings', search: {} as never })
          }
          className="mb-2 flex h-10 items-center gap-1 text-sm text-accent"
        >
          <ChevronLeftIcon className="size-4" /> Settings
        </button>
        <h1 className="px-1 pb-3 text-2xl font-bold tracking-tight">{section[1]}</h1>
        <div className="min-w-0">{section[2]()}</div>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-border bg-card flex h-[calc(100vh-1.5rem)] flex-col gap-3 overflow-hidden p-3">
      <div className="shrink-0">
        <h1 className="font-medium">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Models and connections used across scans, reports, and chat.
        </p>
      </div>

      <Tabs
        value={tab}
        onValueChange={setTab}
        orientation="vertical"
        className="min-h-0 h-full flex-1 flex-row gap-4"
      >
        <TabsList className="w-44 shrink-0 self-start !h-full">
          <TabsIndicator />
          {SECTIONS.map(([v, label]) => (
            <TabsTab key={v} value={v}>
              {label}
            </TabsTab>
          ))}
        </TabsList>
        <div className="min-w-0 flex-1 overflow-y-auto pr-1">
          {SECTIONS.map(([v, , render]) => (
            <TabsPanel key={v} value={v}>
              {render()}
            </TabsPanel>
          ))}
        </div>
      </Tabs>
    </div>
  )
}
