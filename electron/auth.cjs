const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { atomicWrite } = require('./platform.cjs')
const { schemaVersion, lastEnsureAdded } = require('./schema.cjs')
const { createAuthMailer } = require('./auth-mail.cjs')

const staff = ['owner', 'admin', 'cashier', 'technician']
const sensitive = new Set([
  'users:list', 'users:create', 'users:active', 'settings:save', 'audit:list',
  'backup:create', 'backup:list', 'backup:restore', 'spreadsheet:import', 'spreadsheet:export',
  'diagnostics:save', 'sales:return', 'products:archive', 'products:adjust'
])
const minute = 60_000
const digest = value => crypto.createHash('sha256').update(value).digest('hex')
const randomToken = () => crypto.randomBytes(32).toString('hex')
const equalHex = (left, right) => {
  const expected = Buffer.from(left, 'hex')
  const actual = Buffer.from(right, 'hex')
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}
const derive = (secret, salt) => crypto.scryptSync(secret, salt, 64).toString('hex')
const hashSecret = secret => {
  const salt = crypto.randomBytes(16).toString('hex')
  return `${salt}:${derive(secret, salt)}`
}
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128)
function verifySecret(secret, hash = dummyHash) {
  const [salt, expected] = (hash || dummyHash).split(':')
  return equalHex(expected, derive(secret, salt))
}
function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) throw new Error('Use a password of 10 to 256 characters')
  return hashSecret(password)
}
function newPassword(password, confirm) {
  if (password !== confirm) throw new Error('The new passwords must match')
  return hashPassword(password)
}
function accountEmail(value, optional = false) {
  if (optional && (value == null || (typeof value === 'string' && !value.trim()))) return null
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)) {
    throw new Error('Enter a valid email address')
  }
  return email
}
const userSelect = `SELECT u.*,CASE WHEN a.user_id IS NOT NULL THEN 'admin' ELSE u.role END effective_role
  FROM users u LEFT JOIN staff_admins a ON a.user_id=u.id`
const publicUser = user => ({ id: user.id, name: user.name, username: user.username, role: user.effective_role })

function createAuth({ app, safeStorage, getDb, getUser, setUser, audit, now, onLock, onPasswordRequired, mail = createAuthMailer() }) {
  const dataDir = app.getPath('userData')
  const sessionFile = path.join(dataDir, 'remembered-session.bin')
  const keyFile = path.join(dataDir, 'auth-key.bin')
  const run = (sql, ...params) => getDb().prepare(sql).run(...params)
  const one = (sql, ...params) => getDb().prepare(sql).get(...params)
  const tx = work => getDb().transaction(work)()
  const secureStorage = () => Boolean(safeStorage?.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text')
  const findUser = id => one(`${userSelect} WHERE u.id=? AND u.active=1`, id)
  const findEmail = email => one(`${userSelect} WHERE u.email=? AND u.active=1`, email)
  let trustedToken
  let lockedId
  let lockedPasswordOnly = false
  let lastActivity = Date.now()
  let passwordAt = null
  let authKey

  function secretKey() {
    if (!secureStorage()) throw new Error('Secure device storage is unavailable')
    if (!authKey) {
      if (!fs.existsSync(keyFile)) atomicWrite(keyFile, safeStorage.encryptString(randomToken()))
      authKey = safeStorage.decryptString(fs.readFileSync(keyFile))
    }
    return authKey
  }

  const keyed = (scope, value) => crypto.createHmac('sha256', secretKey()).update(scope).update('\0').update(value).digest('hex')

  function clearDevice(revoke = true) {
    if (revoke && trustedToken) run('DELETE FROM remembered_sessions WHERE token_hash=?', trustedToken)
    trustedToken = undefined
    try { fs.rmSync(sessionFile, { force: true }) } catch { console.error('Could not remove the local trusted-device file') }
  }

  function trustedAccount() {
    if (!trustedToken) return undefined
    const user = one(`${userSelect} JOIN remembered_sessions s ON s.user_id=u.id
      WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`, trustedToken, now())
    if (!user) clearDevice()
    return user
  }

  function restoreDevice() {
    if (!secureStorage() || !fs.existsSync(sessionFile)) return
    try {
      trustedToken = digest(safeStorage.decryptString(fs.readFileSync(sessionFile)))
      trustedAccount()
    } catch {
      clearDevice(false)
    }
  }

  function trustDevice(user) {
    if (!secureStorage()) throw new Error('Secure device storage is unavailable. Clear Remember Me to sign in')
    const token = randomToken()
    const tokenHash = digest(token)
    const encrypted = safeStorage.encryptString(token)
    const expires = new Date(Date.now() + 7 * 24 * 60 * minute).toISOString()
    const previous = trustedToken
    tx(() => {
      run('DELETE FROM remembered_sessions WHERE expires_at<=?', now())
      if (previous) run('DELETE FROM remembered_sessions WHERE token_hash=?', previous)
      run('INSERT INTO remembered_sessions(token_hash,user_id,expires_at,device_name,created_at,last_used_at) VALUES (?,?,?,?,?,?)',
        tokenHash, user.id, expires, os.hostname().slice(0, 100) || 'POS terminal', now(), now())
    })
    try { atomicWrite(sessionFile, encrypted) }
    catch (error) {
      clearDevice(false)
      run('DELETE FROM remembered_sessions WHERE token_hash=?', tokenHash)
      throw error
    }
    trustedToken = tokenHash
  }

  function challenge() {
    const user = lockedId ? findUser(lockedId) : trustedAccount()
    if (!user || (!lockedId && (!user.pin_hash || !secureStorage()))) return null
    const protection = one('SELECT until_at FROM auth_limits WHERE scope=?', 'pin:' + user.id)
    return { id: user.id, name: user.name, username: user.username, pinLength: secureStorage() && !lockedPasswordOnly ? user.pin_length : null,
      blockedUntil: protection?.until_at || 0, workspaceLocked: Boolean(lockedId) }
  }

  function lock(passwordOnly = false) {
    if (!getUser()) return challenge()
    lockedId = getUser().id
    lockedPasswordOnly = passwordOnly === true
    setUser(null)
    passwordAt = null
    const result = challenge()
    onLock(result)
    return result
  }

  function lockIfIdle() {
    if (!getUser()) return
    const user = findUser(getUser().id)
    if (!user) {
      signOut()
      onLock(null)
      return
    }
    if (user.auto_lock_minutes && Date.now() - lastActivity >= user.auto_lock_minutes * minute) lock()
  }

  function signOut(revokeDevice = true) {
    clearDevice(revokeDevice)
    lockedId = null
    lockedPasswordOnly = false
    passwordAt = null
    setUser(null)
  }

  function revokeAccount(userId) {
    run('DELETE FROM remembered_sessions WHERE user_id=?', userId)
    run('DELETE FROM auth_codes WHERE user_id=?', userId)
    run('DELETE FROM auth_limits WHERE scope IN (?,?,?)', 'pin:' + userId, 'verify-send:' + userId, 'reset-send:' + userId)
  }

  function activate(user, usedPassword) {
    lockedId = null
    lockedPasswordOnly = false
    lastActivity = Date.now()
    passwordAt = usedPassword ? lastActivity : null
    setUser(publicUser(user))
    return getUser()
  }

  const recentlyVerified = () => passwordAt !== null && Date.now() - passwordAt < 10 * minute
  function requirePassword() {
    if (getUser() && recentlyVerified()) return
    if (getUser()) onPasswordRequired()
    throw new Error('Verify your account password to continue')
  }

  function checkPassword(user, password, message) {
    const protection = one('SELECT * FROM login_protection WHERE id=1')
    if (protection?.until_at > Date.now()) throw new Error('Too many password attempts. Try again in one minute')
    const valid = typeof password === 'string' && password.length <= 256 && verifySecret(password, user?.password_hash)
    if (!user || !valid) {
      const failures = (protection?.until_at ? 0 : protection?.failures || 0) + 1
      run('INSERT OR REPLACE INTO login_protection VALUES (1,?,?)', failures, failures >= 5 ? Date.now() + minute : 0)
      throw new Error(message)
    }
    run('DELETE FROM login_protection WHERE id=1')
    passwordAt = Date.now()
  }

  function quota(scope, max, duration) {
    const timestamp = Date.now()
    const previous = one('SELECT * FROM auth_limits WHERE scope=?', scope)
    const current = previous?.until_at > timestamp ? previous : { attempts: 0, until_at: timestamp + duration }
    if (current.attempts >= max) return false
    run('INSERT OR REPLACE INTO auth_limits VALUES (?,?,?)', scope, current.attempts + 1, current.until_at)
    return true
  }

  function checkMail() {
    if (!mail || !secureStorage()) throw new Error('Email recovery is unavailable on this terminal. Contact your POS administrator')
  }

  async function sendCode(user, email, purpose) {
    const code = String(crypto.randomInt(0, 10_000_000_000)).padStart(10, '0')
    const hash = keyed(purpose + ':' + user.id, code)
    run('INSERT OR REPLACE INTO auth_codes VALUES (?,?,?,?,?,0)', user.id, purpose, email, hash, Date.now() + 15 * minute)
    try { await mail(email, code, purpose) }
    catch {
      run('DELETE FROM auth_codes WHERE user_id=? AND purpose=? AND code_hash=?', user.id, purpose, hash)
      throw new Error('The email could not be delivered. Try again in a minute')
    }
  }

  function verifyCode(user, email, purpose, code) {
    const challenge = user && one('SELECT * FROM auth_codes WHERE user_id=? AND purpose=?', user.id, purpose)
    const error = 'The code is invalid or expired. Request a new code and try again'
    if (!challenge || challenge.email !== email || challenge.expires_at <= Date.now() || challenge.failures >= 5) throw new Error(error)
    if (typeof code !== 'string' || !/^\d{10}$/.test(code) || !equalHex(challenge.code_hash, keyed(purpose + ':' + user.id, code))) {
      run('UPDATE auth_codes SET failures=failures+1 WHERE user_id=? AND purpose=?', user.id, purpose)
      throw new Error(error)
    }
  }

  function accountSettings() {
    const user = findUser(getUser().id)
    trustedAccount()
    const devices = getDb().prepare(`SELECT token_hash,device_name,created_at,last_used_at,expires_at
      FROM remembered_sessions WHERE user_id=? AND expires_at>? ORDER BY last_used_at DESC`).all(user.id, now())
    return { email: user.email, pendingEmail: user.pending_email, pinLength: user.pin_length, autoLockMinutes: user.auto_lock_minutes,
      rememberAvailable: secureStorage(), emailAvailable: Boolean(mail && secureStorage()),
      devices: devices.map(({ token_hash, ...device }) => ({ ...device, id: digest(token_hash), current: token_hash === trustedToken })) }
  }

  function registerAuth(register) {
    register('auth:status', [], () => ({
      needsSetup: !one('SELECT id FROM users LIMIT 1'), user: getUser(), challenge: getUser() ? null : challenge(),
      version: app.getVersion?.() || '1.0.0', schemaVersion, dbColumnsAdded: lastEnsureAdded().length,
      rememberAvailable: secureStorage(), emailAvailable: Boolean(mail && secureStorage()),
      pinLoginAvailable: Boolean(secureStorage() && one('SELECT id FROM users WHERE active=1 AND pin_hash IS NOT NULL'))
    }))
    register('auth:login', [], ({ username, password, remember }) => {
      if (getUser()) throw new Error('Sign out before signing in again')
      const identifier = typeof username === 'string' && username.length <= 254 ? username.trim().toLowerCase() : ''
      // COLLATE NOCASE: databases written by older/locally customized builds may
      // store usernames in their original case (e.g. DESHANASINTHA), while login
      // input is normalized to lowercase here.
      const user = one(`${userSelect} WHERE (u.username=? COLLATE NOCASE OR u.email=?) AND u.active=1`, identifier, identifier)
      const resuming = Boolean(lockedId)
      checkPassword(lockedId && user?.id !== lockedId ? undefined : user, password, 'Incorrect username, email or password')
      if (!resuming) {
        if (remember === true) trustDevice(user)
        else clearDevice()
      }
      audit(resuming ? 'Unlocked with password' : 'Signed in', user.username, user.id)
      return activate(user, true)
    })
    register('auth:lock', staff, () => lock())
    register('auth:pinUnlock', [], ({ pin }) => {
      if (getUser()) throw new Error('The workspace is already unlocked')
      const user = lockedId ? findUser(lockedId) : trustedAccount()
      if (!user?.pin_hash || !secureStorage() || lockedPasswordOnly) throw new Error('Use your account password to sign in')
      const scope = 'pin:' + user.id
      const protection = one('SELECT * FROM auth_limits WHERE scope=?', scope)
      const timestamp = Date.now()
      if (protection?.until_at > timestamp) return { blockedUntil: protection.until_at }
      if (typeof pin !== 'string' || !/^(?:\d{4}|\d{6})$/.test(pin) || pin.length !== user.pin_length || !verifySecret(keyed('pin', pin), user.pin_hash)) {
        const failures = (protection?.until_at ? 0 : protection?.attempts || 0) + 1
        const blockedUntil = failures >= 5 ? timestamp + 5 * minute : 0
        run('INSERT OR REPLACE INTO auth_limits VALUES (?,?,?)', scope, failures, blockedUntil)
        return { blockedUntil, remaining: Math.max(0, 5 - failures) }
      }
      tx(() => {
        run('DELETE FROM auth_limits WHERE scope=?', scope)
        if (trustedToken) run('UPDATE remembered_sessions SET last_used_at=? WHERE token_hash=? AND user_id=?', now(), trustedToken, user.id)
        audit('Unlocked with PIN', user.username, user.id)
      })
      return { user: activate(user, false) }
    })
    register('auth:pinLogin', [], ({ pin }) => {
      if (getUser() || lockedId) throw new Error('Use your account password to sign in')
      if (!secureStorage()) throw new Error('PIN sign-in is not available on this device')
      if (typeof pin !== 'string' || !/^(?:\d{4}|\d{6})$/.test(pin)) throw new Error('Enter your 4- or 6-digit security PIN')
      const scope = 'pin-login'
      const protection = one('SELECT * FROM auth_limits WHERE scope=?', scope)
      const timestamp = Date.now()
      if (protection?.until_at > timestamp) throw new Error('Too many PIN attempts. Try again in a few minutes')
      const keyedPin = keyed('pin', pin)
      const candidates = getDb().prepare(`${userSelect} WHERE u.active=1 AND u.pin_hash IS NOT NULL`).all()
      const user = candidates.find(candidate => candidate.pin_length === pin.length && verifySecret(keyedPin, candidate.pin_hash))
      if (!user) {
        const failures = (protection?.until_at ? 0 : protection?.attempts || 0) + 1
        run('INSERT OR REPLACE INTO auth_limits VALUES (?,?,?)', scope, failures, failures >= 5 ? timestamp + 5 * minute : 0)
        throw new Error('Incorrect PIN')
      }
      tx(() => {
        run('DELETE FROM auth_limits WHERE scope=?', scope)
        audit('Signed in with PIN', user.username, user.id)
      })
      return activate(user, false)
    })
    register('auth:logout', [], () => { signOut(); return true })
    register('auth:activity', [], () => {
      if (getUser()) lastActivity = Date.now()
      return Boolean(getUser())
    })
    register('auth:reauthenticate', staff, ({ password }) => {
      checkPassword(findUser(getUser().id), password, 'Incorrect account password')
      return true
    })
    register('auth:settings', staff, accountSettings)
    register('auth:password', staff, ({ current, password, confirm }) => {
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      const hash = newPassword(password, confirm)
      tx(() => {
        run('UPDATE users SET password_hash=? WHERE id=?', hash, user.id)
        revokeAccount(user.id)
        audit('Password changed', user.username)
      })
      clearDevice(false)
      return true
    })
    register('auth:pinSet', staff, ({ current, pin, confirm }) => {
      const user = findUser(getUser().id)
      if (current !== undefined) checkPassword(user, current, 'Current password is incorrect')
      else requirePassword()
      if (typeof pin !== 'string' || !/^(?:\d{4}|\d{6})$/.test(pin)) throw new Error('Choose a 4- or 6-digit PIN')
      if (pin !== confirm) throw new Error('The PINs must match')
      const hash = hashSecret(keyed('pin', pin))
      tx(() => {
        run('UPDATE users SET pin_hash=?,pin_length=? WHERE id=?', hash, pin.length, user.id)
        run('DELETE FROM auth_limits WHERE scope=?', 'pin:' + user.id)
        audit(user.pin_hash ? 'Security PIN changed' : 'Security PIN created', user.username)
      })
      return true
    })
    register('auth:pinRemove', staff, ({ current }) => {
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      tx(() => {
        run('UPDATE users SET pin_hash=NULL,pin_length=NULL WHERE id=?', user.id)
        run('DELETE FROM remembered_sessions WHERE user_id=?', user.id)
        run('DELETE FROM auth_limits WHERE scope=?', 'pin:' + user.id)
        audit('Security PIN removed', user.username)
      })
      clearDevice(false)
      return true
    })
    register('auth:deviceTrust', staff, ({ current }) => {
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      if (!user.pin_hash) throw new Error('Create a security PIN first')
      trustDevice(user)
      audit('Device trusted', user.username)
      return true
    })
    register('auth:deviceRemove', staff, ({ id, current }) => {
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      const devices = getDb().prepare('SELECT token_hash FROM remembered_sessions WHERE user_id=?').all(user.id)
      const device = devices.find(row => digest(row.token_hash) === id)
      if (!device) throw new Error('This device is no longer trusted')
      run('DELETE FROM remembered_sessions WHERE user_id=? AND token_hash=?', user.id, device.token_hash)
      if (device.token_hash === trustedToken) clearDevice(false)
      audit('Trusted device removed', user.username)
      return true
    })
    register('auth:autoLock', staff, ({ minutes, current }) => {
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      if (![0, 1, 5, 10, 15, 30, 60].includes(minutes)) throw new Error('Select an available inactivity interval')
      run('UPDATE users SET auto_lock_minutes=? WHERE id=?', minutes, user.id)
      lastActivity = Date.now()
      audit('Auto-lock settings changed', user.username)
      return true
    })
    register('auth:logoutAll', staff, ({ current }) => {
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      tx(() => {
        revokeAccount(user.id)
        audit('Signed out everywhere', user.username)
      })
      signOut(false)
      return true
    })
    register('auth:emailSend', staff, async ({ email, current }) => {
      checkMail()
      const user = findUser(getUser().id)
      checkPassword(user, current, 'Current password is incorrect')
      const address = accountEmail(email)
      if (address === user.email) throw new Error('This email is already verified')
      if (one('SELECT id FROM users WHERE email=?', address)) throw new Error('This email is already registered')
      if (!quota('verify-send:' + user.id, 1, minute)) throw new Error('Wait one minute before requesting another code')
      run('UPDATE users SET pending_email=? WHERE id=?', address, user.id)
      await sendCode(user, address, 'verify')
      return true
    })
    register('auth:emailVerify', staff, ({ code }) => {
      const user = findUser(getUser().id)
      verifyCode(user, user.pending_email, 'verify', code)
      if (one('SELECT id FROM users WHERE email=?', user.pending_email)) throw new Error('This email is already registered')
      tx(() => {
        run('UPDATE users SET email=pending_email,pending_email=NULL WHERE id=?', user.id)
        run('DELETE FROM auth_codes WHERE user_id=?', user.id)
        audit('Recovery email verified', user.username)
      })
      return true
    })
    register('auth:resetSend', [], ({ email }) => {
      checkMail()
      const address = accountEmail(email)
      if (!quota('reset-send', 20, 15 * minute)) throw new Error('Too many requests. Try again in 15 minutes')
      setImmediate(() => {
        try {
          if (!getDb()?.open) return
          const user = findEmail(address)
          if (user && quota('reset-send:' + user.id, 1, minute)) {
            void sendCode(user, address, 'reset').catch(() => console.error('BISHOP POS password recovery email delivery failed'))
          }
        } catch { console.error('BISHOP POS password recovery email delivery failed') }
      })
      return true
    })
    register('auth:resetPassword', [], ({ email, code, password, confirm }) => {
      checkMail()
      const address = accountEmail(email)
      if (!quota('reset-verify', 25, 15 * minute)) throw new Error('Too many requests. Try again in 15 minutes')
      const user = findEmail(address)
      verifyCode(user, address, 'reset', code)
      const hash = newPassword(password, confirm)
      tx(() => {
        run('UPDATE users SET password_hash=? WHERE id=?', hash, user.id)
        revokeAccount(user.id)
        audit('Password reset by email', user.username, user.id)
      })
      if (trustedToken) trustedAccount()
      if (getUser()?.id === user.id) lock(true)
      else if (lockedId === user.id) {
        lockedPasswordOnly = true
        onLock(challenge())
      }
      return true
    })
  }

  return {
    registerAuth, restoreDevice, lock, lockIfIdle, signOut, activate, revokeAccount, requirePassword,
    hashPin: pin => hashSecret(keyed('pin', pin)),
    requireSensitivePassword: channel => { if (sensitive.has(channel)) requirePassword() }
  }
}

module.exports = { createAuth, accountEmail, hashPassword, userSelect }
