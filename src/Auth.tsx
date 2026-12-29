import { useEffect, useEffectEvent, useRef, useState, type InputHTMLAttributes } from 'react'
import { ArrowLeft, ArrowRight, Delete, Eye, EyeOff, KeyRound, LockKeyhole, Mail } from 'lucide-react'
import type { AuthStatus, SignInChallenge, User } from './types'
import { Field, InlineError, Save } from './ui'
import { formValues, str, useWork } from './ui-helpers'
import './Auth.css'
import bishopLogo from './assets/bishop-logo.png'

export function SecretField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [visible, setVisible] = useState(false)
  return <div className="password-control">
    <Field label={label} {...props} type={visible ? 'text' : 'password'} />
    <button type="button" className="icon-button" onClick={() => setVisible(!visible)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
      {visible ? <EyeOff size={17} /> : <Eye size={17} />}
    </button>
  </div>
}

export function NewPasswordFields() {
  return <>
    <SecretField label="New password" name="password" required minLength={10} maxLength={256} autoComplete="new-password" />
    <SecretField label="Confirm password" name="confirm" required minLength={10} maxLength={256} autoComplete="new-password" />
  </>
}

export function PinFields() {
  const [length, setLength] = useState('4')
  return <>
    <label className="field"><span>PIN length</span><select value={length} onChange={event => setLength(event.target.value)}>
      <option value="4">4 digits</option><option value="6">6 digits</option>
    </select></label>
    <SecretField label="New PIN" name="pin" required inputMode="numeric" pattern={`[0-9]{${length}}`} maxLength={Number(length)} autoComplete="off" />
    <SecretField label="Confirm PIN" name="confirm" required inputMode="numeric" pattern={`[0-9]{${length}}`} maxLength={Number(length)} autoComplete="off" />
  </>
}

export function CodeField() {
  return <Field label="Verification code" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{10}" maxLength={10} />
}

export function Initials({ name }: { name: string }) {
  return <div className="auth-initials" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</div>
}

function PinPad({ challenge, onUnlock }: { challenge: SignInChallenge; onUnlock: (user: User) => void }) {
  const [digits, setDigits] = useState('')
  const entered = useRef('')
  const focus = useRef<HTMLDivElement>(null)
  const [feedback, setFeedback] = useState('')
  const [localBlock, setLocalBlock] = useState(0)
  const blockedUntil = Math.max(challenge.blockedUntil, localBlock)
  const [clock, setClock] = useState(Date.now)
  const { error, busy, perform } = useWork()
  const remaining = Math.max(0, Math.ceil((blockedUntil - clock) / 1000))
  const length = challenge.pinLength || 4
  useEffect(() => { focus.current?.focus() }, [])
  useEffect(() => {
    if (!remaining) return
    const timer = window.setInterval(() => setClock(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [remaining])

  function edit(key: string) {
    if (busy || blockedUntil > Date.now() || entered.current.length === length) return
    const next = key === 'Clear' ? '' : key === 'Backspace' ? entered.current.slice(0, -1) : entered.current + key
    entered.current = next
    setDigits(next)
    setFeedback('')
    if (next.length !== length) return
    void perform(async () => {
      try {
        const result = await window.bishop.request<{ user?: User; blockedUntil?: number; remaining?: number }>('auth:pinUnlock', { pin: next })
        if (result.user) onUnlock(result.user)
        else if (result.blockedUntil) {
          setClock(Date.now())
          setLocalBlock(result.blockedUntil)
        } else setFeedback(`Incorrect PIN. ${result.remaining} ${result.remaining === 1 ? 'attempt' : 'attempts'} left.`)
      } finally {
        entered.current = ''
        setDigits('')
      }
    })
  }

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return
    if (/^\d$/.test(event.key) || event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault()
      edit(event.key === 'Delete' ? 'Clear' : event.key)
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  return <div className="pin-entry" ref={focus} tabIndex={-1}>
    <div className="pin-slots" aria-label={`${digits.length} of ${length} PIN digits entered`}>
      {Array.from({ length }, (_, index) => <span aria-hidden="true" key={index} className={index < digits.length ? 'filled' : ''} />)}
    </div>
    <div className="pin-status" aria-live="polite">
      {remaining > 0 ? <span>Too many incorrect PINs. Try again in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}.</span>
        : busy ? 'Verifying PIN…' : <InlineError message={error || feedback} />}
    </div>
    <div className="pin-keypad" aria-label="PIN keypad">
      {['1','2','3','4','5','6','7','8','9','Clear','0','Backspace'].map(key =>
        <button key={key} type="button" disabled={busy || remaining > 0} onClick={() => edit(key)}
          aria-label={key === 'Backspace' ? 'Delete last digit' : key === 'Clear' ? 'Clear PIN' : undefined}
          className={key.length > 1 ? 'pin-tool' : ''}>{key === 'Backspace' ? <Delete size={20} /> : key}</button>)}
    </div>
  </div>
}

type Mode = 'password' | 'pin' | 'recover' | 'reset'

export function AuthScreen({ config, challenge, onSignedIn, onSignOut }: {
  config: Pick<AuthStatus, 'needsSetup' | 'rememberAvailable' | 'emailAvailable' | 'version' | 'pinLoginAvailable'>
  challenge: SignInChallenge | null
  onSignedIn: (user: User, resetPin: boolean, passwordLogin: boolean) => void
  onSignOut?: () => Promise<void>
}) {
  const [mode, setMode] = useState<Mode>(challenge?.pinLength ? 'pin' : 'password')
  const [forgotPin, setForgotPin] = useState(false)
  const [email, setEmail] = useState('')
  const [notice, setNotice] = useState('')
  const [hidePin, setHidePin] = useState(false)
  const [pinEntry, setPinEntry] = useState(false)
  const { error, busy, perform, clearError } = useWork()
  const setup = config.needsSetup
  const locked = challenge?.workspaceLocked
  const quickPin = Boolean(!hidePin && challenge?.pinLength)
  const current = mode === 'pin' && !quickPin ? 'password' : mode
  const go = (next: Mode) => {
    setMode(next)
    clearError()
    setNotice('')
  }
  const backToSignIn = () => go(quickPin ? 'pin' : 'password')
  const title = setup ? 'Set up your business' : current === 'recover' ? 'Forgot your password?' : current === 'reset' ? 'Reset your password'
    : current === 'pin' ? `Welcome back, ${challenge?.name}` : locked ? 'Unlock your workspace' : 'Welcome back'

  return <div className="auth-page">
    <aside className="auth-branding">
      <div className="auth-brand-header"><img className="brand-logo-img" src={bishopLogo} alt="Bishop Technologies logo" /><div><strong>BISHOP POS</strong><small>Bishop Technologies</small></div></div>
      <div className="auth-brand-copy"><div className="auth-brand-icon" aria-hidden="true"><img src={bishopLogo} alt="" /></div>
        <h2>Your shop, in one workspace.</h2><p>Point of sale, inventory and repairs.</p>
      </div>
    </aside>
    <section className={`auth-card auth-surface ${current === 'pin' ? 'auth-pin-card' : ''}`} aria-labelledby="auth-title">
      {challenge && (current === 'pin' || locked && current === 'password') ? <Initials name={challenge.name} />
        : <div className="auth-section-icon">{current === 'recover' || current === 'reset' ? <Mail size={22} /> : <LockKeyhole size={22} />}</div>}
      <h1 id="auth-title">{title}</h1>
      <p>{current === 'pin' ? `Enter your ${challenge?.pinLength}-digit security PIN.` : setup ? 'Create the owner account for your POS.'
        : current === 'recover' ? 'Enter the verified email address on your account.'
        : current === 'reset' ? 'Enter the code from your email and choose a new password.'
        : forgotPin ? 'Sign in with your account password to create a new PIN.'
        : locked ? `Sign in as ${challenge.name} to resume your work.` : 'Sign in to your Bishop Technologies workspace.'}</p>
      {notice && <p className="auth-success" role="status">{notice}</p>}
      {current === 'pin' && challenge && <>
        <PinPad challenge={challenge} onUnlock={user => onSignedIn(user, false, false)} />
        <div className="auth-links">
          <button className="text-button" onClick={() => { setForgotPin(false); go('password') }}>Use Password Instead</button>
          <button className="text-button" onClick={() => { setForgotPin(true); go('password') }}>Forgot PIN?</button>
        </div>
      </>}
      {pinEntry && current === 'password' && <form key="pin-login" className="stack-form" onSubmit={event => {
        event.preventDefault()
        const { pin } = formValues(event)
        void perform(async () => {
          const user = await window.bishop.request<User>('auth:pinLogin', { pin: str(pin) })
          setPinEntry(false)
          onSignedIn(user, false, false)
        })
      }}>
        <Field label="Security PIN" name="pin" type="password" inputMode="numeric" autoComplete="off" autoFocus required maxLength={6} />
        <InlineError message={error} />
        <button className="button primary wide auth-submit" disabled={busy}>{busy ? 'Please wait…' : 'Sign in with PIN'} <ArrowRight size={17} /></button>
        <button type="button" className="text-button auth-back" disabled={busy} onClick={() => { setPinEntry(false); clearError() }}>Back to password sign-in</button>
      </form>}
      {current === 'password' && !pinEntry && <form key="sign-in" className="stack-form" onSubmit={event => {
        event.preventDefault()
        const { name, username, password, remember, email: recoveryEmail } = formValues(event)
        void perform(async () => {
          const user = setup
            ? await window.bishop.setupOwner({ name: str(name), username: str(username), password: str(password), email: str(recoveryEmail) })
            : await window.bishop.login({ username: locked ? challenge.username : str(username), password: str(password), remember: remember === 'on' })
          onSignedIn(user, forgotPin, !setup)
        })
      }}>
        {setup && <Field label="Your name" name="name" required maxLength={100} autoComplete="name" />}
        {!locked && <Field label={setup ? 'Username' : 'Username or email'} name="username" defaultValue={challenge?.username} required autoFocus={!setup} autoComplete="username" maxLength={setup ? 50 : 254} />}
        {setup && <Field label="Recovery email (optional)" name="email" type="email" maxLength={254} autoComplete="email" />}
        <SecretField label="Password" name="password" required autoFocus={locked} minLength={setup ? 10 : 1} maxLength={256} autoComplete={setup ? 'new-password' : 'current-password'} />
        {setup ? <small className="form-hint">Use at least 10 characters. Verify your recovery email in Account Settings.</small> : <div className="auth-options">
          {!locked && <label className="checkbox-field"><input type="checkbox" name="remember" disabled={!config.rememberAvailable} defaultChecked={quickPin} /> Remember me</label>}
          <button type="button" className="text-button" disabled={busy} onClick={() => go('recover')}>Forgot Password?</button>
          {!locked && config.pinLoginAvailable && <button type="button" className="text-button" disabled={busy} onClick={() => setPinEntry(true)}>Use PIN instead</button>}
        </div>}
        <InlineError message={error} />
        <button className="button primary wide auth-submit" disabled={busy}>{busy ? 'Please wait…' : setup ? 'Create owner account' : locked ? 'Unlock with password' : 'Sign in'} <ArrowRight size={17} /></button>
        {quickPin && <button className="text-button auth-back" type="button" disabled={busy} onClick={backToSignIn}><ArrowLeft size={15} /> Back to PIN</button>}
      </form>}
      {current === 'recover' && <form key="recover" className="stack-form" onSubmit={event => {
        event.preventDefault()
        const address = str(formValues(event).email)
        void perform(async () => {
          await window.bishop.request('auth:resetSend', { email: address })
          setEmail(address)
          go('reset')
          setNotice('If this address is registered and verified, a code will arrive shortly. The code expires in 15 minutes.')
        })
      }}>
        <Field label="Registered email" name="email" type="email" autoComplete="email" autoFocus required maxLength={254} defaultValue={email} />
        {!config.emailAvailable && <p className="form-hint">Email recovery is unavailable on this terminal. Contact your POS administrator.</p>}
        <InlineError message={error} />
        <button className="button primary" disabled={busy || !config.emailAvailable}>{busy ? 'Requesting code…' : 'Send reset code'} <ArrowRight size={16} /></button>
        <button type="button" className="text-button auth-back" disabled={busy} onClick={backToSignIn}><ArrowLeft size={15} /> Back to sign in</button>
      </form>}
      {current === 'reset' && <form key="reset" className="stack-form" onSubmit={event => {
        event.preventDefault()
        const values = formValues(event)
        void perform(async () => {
          await window.bishop.request('auth:resetPassword', { ...values, email })
          setForgotPin(false)
          setHidePin(true)
          go('password')
          setNotice('Password reset. Sign in with your new password.')
        })
      }}>
        <div className="auth-email-address">{email}</div>
        <CodeField />
        <NewPasswordFields />
        <InlineError message={error} />
        <Save busy={busy}>Reset password</Save>
        <button type="button" className="text-button auth-back" disabled={busy} onClick={() => go('recover')}><ArrowLeft size={15} /> Request another code</button>
      </form>}
      {locked && onSignOut && <button className="text-button auth-signout" disabled={busy} onClick={() => void onSignOut()}>Sign out of this workspace</button>}
      {!locked && <div className="local-note"><KeyRound size={14} /> Secure local sign-in <span>·</span> Version {config.version}</div>}
    </section>
  </div>
}
