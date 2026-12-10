import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ChevronRight, Clock, KeyRound, Laptop, LogOut, Mail, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { AccountSecurity as Settings, Row, User } from './types'
import { CodeField, Initials, NewPasswordFields, PinFields, SecretField } from './Auth'
import { Field, InlineError, Modal, Save, Select } from './ui'
import { dateTime, formValues, useWork } from './ui-helpers'

type Section = 'password' | 'pin' | 'removePin' | 'devices' | 'trust' | 'removeDevice' | 'autoLock' | 'email' | 'verifyEmail' | 'logout'
export type AccountMode = 'settings' | 'enroll' | 'recoverPin'

const intervals = [
  { value: 0, label: 'Off' }, { value: 1, label: '1 minute' }, { value: 5, label: '5 minutes' },
  { value: 10, label: '10 minutes' }, { value: 15, label: '15 minutes' }, { value: 30, label: '30 minutes' }, { value: 60, label: '1 hour' }
]

export function VerifyPassword({ close, verified }: { close: () => void; verified: () => void }) {
  const { error, busy, perform } = useWork()
  return <Modal title="Verify your password" onClose={close}>
    <p className="muted">Enter your account password, then repeat the administrative action.</p>
    <form className="feature-form" onSubmit={event => {
      event.preventDefault()
      const values = formValues(event)
      void perform(async () => {
        await window.bishop.request('auth:reauthenticate', values)
        verified()
      })
    }}>
      <SecretField label="Account password" name="password" autoComplete="current-password" required maxLength={256} />
      <InlineError message={error} />
      <Save busy={busy}>Verify password</Save>
    </form>
  </Modal>
}

function SecurityOption({ icon: Icon, title, detail, onClick }: { icon: LucideIcon; title: string; detail?: string; onClick: () => void }) {
  return <button type="button" className="security-option" onClick={onClick}>
    <span className="security-option-icon"><Icon size={18} /></span>
    <span><strong>{title}</strong>{detail && <small>{detail}</small>}</span><ChevronRight size={16} />
  </button>
}

export function AccountSettings({ user, mode, close, onPinSaved, confirmLogout, onLogout }: {
  user: User; mode: AccountMode; close: () => void; onPinSaved: () => void; confirmLogout: () => boolean; onLogout: () => void
}) {
  const [section, setSection] = useState<Section | null>(mode === 'settings' ? null : 'pin')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [device, setDevice] = useState<Settings['devices'][number] | null>(null)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const { error, busy, perform, clearError } = useWork()
  const [emailSent, setEmailSent] = useState('')

  useEffect(() => {
    let current = true
    window.bishop.request<Settings>('auth:settings').then(result => {
      if (current) setSettings(result)
    }, reason => {
      if (current) setFailure(String(reason))
    })
    return () => { current = false }
  }, [])

  const changeSection = (next: Section | null) => {
    setSection(next)
    setNotice('')
    setFailure('')
    clearError()
  }

  function run(event: FormEvent<HTMLFormElement>, channel: string, success: string, next: Section | null = null, extra?: Row) {
    event.preventDefault()
    if (channel === 'auth:logoutAll' && !confirmLogout()) return
    const values = formValues(event)
    void perform(async () => {
      setFailure('')
      setNotice('')
      await window.bishop.request(channel, { ...values, ...extra })
      if (channel === 'auth:logoutAll') { onLogout(); return }
      if (channel === 'auth:pinSet' && mode !== 'settings') { onPinSaved(); return }
      if (channel === 'auth:emailSend') setEmailSent(String(values.email).trim())
      setSection(next)
      setNotice(success)
      setSettings(await window.bishop.request<Settings>('auth:settings'))
    })
  }

  const currentPassword = <SecretField label="Current password" name="current" required maxLength={256} autoComplete="current-password" />
  const heading = section === 'pin' ? (settings?.pinLength ? 'Change PIN' : 'Create PIN')
    : section === 'removePin' ? 'Remove PIN' : section === 'password' ? 'Change Password'
    : section === 'devices' ? 'Manage Trusted Devices' : section === 'autoLock' ? 'Auto-Lock Settings'
    : section === 'email' || section === 'verifyEmail' ? 'Recovery Email' : section === 'logout' ? 'Logout from All Devices'
    : section === 'trust' ? 'Trust This Device' : section === 'removeDevice' ? 'Remove Trusted Device' : 'Account Settings'
  const feedback = <InlineError message={failure || error} />

  return <Modal title={heading} onClose={close}>
    {section && mode === 'settings' && <button className="text-button auth-back security-back" onClick={() => changeSection(section === 'trust' || section === 'removeDevice' ? 'devices' : null)}><ArrowLeft size={16} /> Back</button>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {(!section || !settings || section === 'devices') && (failure || error) && feedback}
    {!settings && !failure && <p className="muted" role="status">Loading account settings…</p>}
    {settings && !section && <>
      <div className="security-profile"><Initials name={user.name} /><div><strong>{user.name}</strong><small>{user.username} · {user.role}</small></div></div>
      <div className="security-options">
        <SecurityOption icon={KeyRound} title="Change Password" onClick={() => changeSection('password')} />
        {settings.rememberAvailable && <SecurityOption icon={ShieldCheck} title={settings.pinLength ? 'Change PIN' : 'Create PIN'}
          detail={settings.pinLength ? `${settings.pinLength}-digit security PIN` : 'Unlock the POS with a 4- or 6-digit PIN'} onClick={() => changeSection('pin')} />}
        {settings.pinLength && <SecurityOption icon={ShieldCheck} title="Remove PIN" onClick={() => changeSection('removePin')} />}
        <SecurityOption icon={Laptop} title="Manage Trusted Devices" detail={`${settings.devices.length} trusted ${settings.devices.length === 1 ? 'device' : 'devices'}`} onClick={() => changeSection('devices')} />
        <SecurityOption icon={Clock} title="Auto-Lock Settings" detail={intervals.find(item => item.value === settings.autoLockMinutes)?.label} onClick={() => changeSection('autoLock')} />
        <SecurityOption icon={Mail} title="Recovery Email" detail={settings.email || (settings.pendingEmail ? 'Verification needed' : 'Add an email for password recovery')} onClick={() => changeSection('email')} />
        <SecurityOption icon={LogOut} title="Logout from All Devices" onClick={() => changeSection('logout')} />
      </div>
    </>}
    {settings && section === 'password' && <form className="feature-form" onSubmit={event => run(event, 'auth:password', 'Password changed. Trusted devices have been signed out.')}>
      {currentPassword}<NewPasswordFields />{feedback}<Save busy={busy}>Change password</Save>
    </form>}
    {settings && section === 'pin' && <form className="feature-form" onSubmit={event => run(event, 'auth:pinSet', 'Security PIN saved.')}>
      <p className="muted">{mode === 'enroll' ? 'Use a security PIN to unlock the POS. Remember Me enables PIN sign-in after reopening.' : 'Choose a 4- or 6-digit PIN you can remember.'}</p>
      {mode === 'settings' && currentPassword}<PinFields />{feedback}<Save busy={busy}>Save PIN</Save>
      {mode === 'enroll' && <button type="button" className="text-button" disabled={busy} onClick={close}>Set up later</button>}
    </form>}
    {settings && section === 'removePin' && <form className="feature-form" onSubmit={event => run(event, 'auth:pinRemove', 'PIN removed. Trusted devices have been signed out.')}>
      <p className="muted">You’ll use your password to sign in and unlock the POS.</p>
      {currentPassword}{feedback}<Save busy={busy}>Remove PIN</Save>
    </form>}
    {settings && section === 'devices' && <div className="feature-form">
      {!settings.devices.length && <p className="muted">You have no trusted devices.</p>}
      {settings.devices.map(item => <div className="trusted-device" key={item.id}>
        <Laptop size={20} /><div><strong>{item.device_name}{item.current ? ' (this device)' : ''}</strong>
          <small>Last used {dateTime(item.last_used_at)}</small><small>Expires {dateTime(item.expires_at)}</small></div>
        <button className="text-button" onClick={() => { setDevice(item); changeSection('removeDevice') }}>Remove</button>
      </div>)}
      {!settings.pinLength && <p className="muted">Create a PIN to use quick sign-in on a trusted device.</p>}
      {settings.pinLength && settings.rememberAvailable && !settings.devices.some(item => item.current) &&
        <button className="button primary" onClick={() => changeSection('trust')}>Trust this device</button>}
    </div>}
    {settings && section === 'trust' && <form className="feature-form" onSubmit={event => run(event, 'auth:deviceTrust', 'This device can now sign in with your PIN.', 'devices')}>
      <p className="muted">Trust lasts seven days. Choose this option on a POS terminal you control.</p>
      {currentPassword}{feedback}<Save busy={busy}>Trust this device</Save>
    </form>}
    {settings && section === 'removeDevice' && device && <form className="feature-form" onSubmit={event => run(event, 'auth:deviceRemove', 'Trusted device removed.', 'devices', { id: device.id })}>
      <p className="muted">{device.device_name} will require your account password the next time it opens.</p>
      {currentPassword}{feedback}<Save busy={busy}>Remove device</Save>
    </form>}
    {settings && section === 'autoLock' && <form className="feature-form" onSubmit={event => {
      const minutes = Number(new FormData(event.currentTarget).get('minutes'))
      run(event, 'auth:autoLock', 'Auto-lock settings saved.', null, { minutes })
    }}>
      <Select label="Lock after inactivity" name="minutes" options={intervals} defaultValue={String(settings.autoLockMinutes)} />
      {currentPassword}{feedback}<Save busy={busy}>Save auto-lock settings</Save>
    </form>}
    {settings && section === 'email' && <form className="feature-form" onSubmit={event => run(event, 'auth:emailSend', 'Verification code sent.', 'verifyEmail')}>
      {settings.email && <p className="muted">Verified address · {settings.email}</p>}
      <Field label="Recovery email" name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={settings.pendingEmail || settings.email || ''} />
      {currentPassword}{feedback}
      {settings.emailAvailable ? <Save busy={busy}>Send verification code</Save> : <p className="muted">Email delivery is unavailable on this terminal. Contact your POS administrator.</p>}
      {settings.pendingEmail && <button type="button" className="text-button" onClick={() => changeSection('verifyEmail')}>Enter verification code</button>}
    </form>}
    {settings && section === 'verifyEmail' && <form className="feature-form" onSubmit={event => run(event, 'auth:emailVerify', 'Recovery email verified.')}>
      <p className="muted">Enter the code sent to {emailSent || settings.pendingEmail}.</p>
      <CodeField />{feedback}<Save busy={busy}>Verify recovery email</Save>
      <button type="button" className="text-button" onClick={() => changeSection('email')}>Request another code</button>
    </form>}
    {settings && section === 'logout' && <form className="feature-form" onSubmit={event => run(event, 'auth:logoutAll', '')}>
      <p className="muted">This signs out this workspace and revokes all trusted devices. Finish or hold any current sale first.</p>
      {currentPassword}{feedback}<Save busy={busy}>Logout from All Devices</Save>
    </form>}
  </Modal>
}
