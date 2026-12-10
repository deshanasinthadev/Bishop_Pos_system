const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { schemaVersion } = require('./schema.cjs')

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex')
const publicUser = user => ({ id: user.id, name: user.name, username: user.username, role: user.role })
const userSelect = `SELECT u.*,CASE WHEN a.user_id IS NOT NULL THEN 'admin' ELSE u.role END effective_role
  FROM users u LEFT JOIN staff_admins a ON a.user_id=u.id`
const userRole = user => publicUser({ ...user, role: user.effective_role })
const hashPassword = password => {
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) throw new Error('Use a password of 10 to 256 characters')
  const salt = crypto.randomBytes(16).toString('hex')
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`
}
function verifyPassword(password, hash) {
  if (typeof password !== 'string' || password.length > 256) return false
  const [salt, stored] = (hash || '00000000000000000000000000000000:' + '0'.repeat(128)).split(':')
  const expected = Buffer.from(stored, 'hex')
  const actual = crypto.scryptSync(password, salt, 64)
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function createPlatform({ app, dialog, safeStorage, getDb, getUser, setUser, audit, now, text, getSql, initialize }) {
  const dataDir = app.getPath('userData')
  const sessionFile = path.join(dataDir, 'remembered-session.bin')
  const backupDir = path.join(dataDir, 'backups')
  const dbFile = path.join(dataDir, 'bishop-pos.sqlite')
  const run = (sql, ...params) => getDb().prepare(sql).run(...params)
  const one = (sql, ...params) => getDb().prepare(sql).get(...params)
  const encryptionAvailable = () => Boolean(safeStorage?.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text')
  let sessionHash
  let lastActivity = Date.now()

  function removeSession() {
    if (sessionHash) run('DELETE FROM remembered_sessions WHERE token_hash=?', sessionHash)
    sessionHash = undefined
    fs.rmSync(sessionFile, { force: true })
  }

  function restoreSession() {
    if (!encryptionAvailable() || !fs.existsSync(sessionFile)) return
    try {
      sessionHash = hashToken(safeStorage.decryptString(fs.readFileSync(sessionFile)))
      const user = one(`${userSelect} JOIN remembered_sessions s ON s.user_id=u.id
        WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`, sessionHash, now())
      if (!user) return removeSession()
      setUser(userRole(user))
      lastActivity = Date.now()
    } catch {
      removeSession()
    }
  }

  function validateBackup(bytes) {
    const raw = new (getSql().Database)(bytes)
    try {
      if (raw.exec('PRAGMA integrity_check')[0]?.values[0][0] !== 'ok' || raw.exec('PRAGMA foreign_key_check').length) {
        throw new Error('The selected database failed integrity checks')
      }
      const tables = new Set(raw.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.flat())
      if (!['users', 'settings', 'products', 'customers', 'sales', 'sale_items', 'payments', 'repairs', 'expenses', 'purchases'].every(table => tables.has(table))) {
        throw new Error('Select a BISHOP POS database backup')
      }
      if (raw.exec('PRAGMA user_version')[0].values[0][0] > schemaVersion) throw new Error('This backup requires a newer version of BISHOP POS')
    } finally { raw.close() }
  }

  function saveBackup(destination) {
    const data = fs.readFileSync(dbFile)
    validateBackup(data)
    atomicWrite(destination, data)
  }

  function internalBackup(label) {
    fs.mkdirSync(backupDir, { recursive: true })
    const destination = path.join(backupDir, `${label}-${now().replace(/[:.]/g, '-')}.sqlite`)
    saveBackup(destination)
    return destination
  }

  function dailyBackup() {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
    fs.mkdirSync(backupDir, { recursive: true })
    const destination = path.join(backupDir, `daily-${date}.sqlite`)
    if (!fs.existsSync(destination)) saveBackup(destination)
  }

  function lockIfIdle() {
    if (!getUser() || Date.now() - lastActivity < 15 * 60_000) return false
    removeSession()
    setUser(null)
    return true
  }

  function registerPlatform(register) {
    register('auth:status', [], () => ({
      needsSetup: one('SELECT COUNT(*) count FROM users').count === 0,
      user: getUser(), version: app.getVersion?.() || '1.0.0', rememberAvailable: encryptionAvailable()
    }))
    register('auth:login', [], ({ username, password, remember }) => {
      const protection = one('SELECT * FROM login_protection WHERE id=1')
      if (protection?.until_at > Date.now()) throw new Error('Too many sign-in attempts. Try again in one minute')
      const user = one(`${userSelect} WHERE u.username=? AND u.active=1`, text(username, 'username', 50).toLowerCase())
      if (!verifyPassword(password, user?.password_hash) || !user) {
        const failures = (protection?.until_at ? 0 : protection?.failures || 0) + 1
        run('INSERT OR REPLACE INTO login_protection VALUES (1,?,?)', failures, failures >= 5 ? Date.now() + 60_000 : 0)
        throw new Error('Incorrect username or password')
      }
      removeSession()
      run('DELETE FROM login_protection')
      if (remember) {
        if (!encryptionAvailable()) throw new Error('Secure device storage is unavailable. Sign in with Remember me cleared')
        const token = crypto.randomBytes(32).toString('hex')
        const encrypted = safeStorage.encryptString(token)
        sessionHash = hashToken(token)
        const expiry = new Date(Date.now() + 7 * 86_400_000).toISOString()
        run('DELETE FROM remembered_sessions WHERE expires_at<=?', now())
        run('INSERT INTO remembered_sessions VALUES (?,?,?)', sessionHash, user.id, expiry)
        try { atomicWrite(sessionFile, encrypted) } catch (error) { removeSession(); throw error }
      }
      setUser(userRole(user))
      lastActivity = Date.now()
      audit('Signed in', user.username)
      return getUser()
    })
    register('auth:logout', [], () => { removeSession(); setUser(null); return true })
    register('auth:activity', [], () => {
      if (getUser()) lastActivity = Date.now()
      return Boolean(getUser())
    })
    register('auth:password', ['owner', 'admin', 'cashier', 'technician'], ({ current, password }) => {
      const user = one('SELECT password_hash FROM users WHERE id=?', getUser().id)
      if (!verifyPassword(current, user.password_hash)) throw new Error('Current password is incorrect')
      const hash = hashPassword(password)
      getDb().transaction(() => {
        run('UPDATE users SET password_hash=? WHERE id=?', hash, getUser().id)
        run('DELETE FROM remembered_sessions WHERE user_id=?', getUser().id)
        audit('Password changed', getUser().username)
      })()
      removeSession()
      return true
    })
    register('backup:create', ['owner'], async () => {
      const result = await dialog.showSaveDialog({ title: 'Save BISHOP POS backup', defaultPath: `bishop-pos-${now().slice(0, 10)}.sqlite`, filters: [{ name: 'SQLite backup', extensions: ['sqlite'] }] })
      if (result.canceled || !result.filePath) return false
      if (getUser()?.role !== 'owner') throw new Error('Sign in as owner to continue')
      const destination = path.resolve(result.filePath)
      if (destination.toLowerCase() === dbFile.toLowerCase()) throw new Error('Choose a destination outside the live database')
      saveBackup(destination)
      internalBackup('manual')
      audit('Backup created', path.basename(destination))
      return true
    })
    register('backup:list', ['owner'], () => {
      fs.mkdirSync(backupDir, { recursive: true })
      return fs.readdirSync(backupDir).filter(name => name.endsWith('.sqlite')).map(name => {
        const stat = fs.statSync(path.join(backupDir, name))
        return { name, date: stat.mtime.toISOString(), bytes: stat.size }
      }).sort((a, b) => b.date.localeCompare(a.date))
    })
    register('backup:restore', ['owner'], async () => {
      const selected = await dialog.showOpenDialog({ title: 'Select a BISHOP POS backup', defaultPath: backupDir, properties: ['openFile'], filters: [{ name: 'SQLite backup', extensions: ['sqlite'] }] })
      if (selected.canceled || !selected.filePaths[0]) return false
      const source = selected.filePaths[0]
      if (path.resolve(source).toLowerCase() === dbFile.toLowerCase()) throw new Error('Select a separate backup file')
      const bytes = fs.readFileSync(source)
      validateBackup(bytes)
      const confirmation = await dialog.showMessageBox({
        type: 'warning', title: 'Restore BISHOP POS', message: `Replace the current database with ${path.basename(source)}?`,
        detail: 'A verified snapshot of your current database will be saved before restoring. You will need to sign in again.',
        buttons: ['Cancel', 'Restore database'], cancelId: 0, defaultId: 0
      })
      if (confirmation.response !== 1) return false
      if (getUser()?.role !== 'owner') throw new Error('Sign in as owner to continue')
      const snapshot = internalBackup('before-restore')
      removeSession()
      setUser(null)
      getDb().close()
      try {
        atomicWrite(dbFile, bytes)
        await initialize()
        run('DELETE FROM remembered_sessions')
      } catch (error) {
        atomicWrite(dbFile, fs.readFileSync(snapshot))
        await initialize()
        throw error
      }
      return true
    })
  }

  return { restoreSession, registerPlatform, dailyBackup, lockIfIdle, internalBackup }
}

function atomicWrite(destination, bytes) {
  const temporary = `${destination}.${crypto.randomBytes(8).toString('hex')}.tmp`
  try {
    fs.writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(temporary, destination)
  } finally { fs.rmSync(temporary, { force: true }) }
}

module.exports = { createPlatform, atomicWrite, hashPassword, userSelect }
