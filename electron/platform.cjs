const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { schemaVersion } = require('./schema.cjs')

function createPlatform({ app, dialog, getDb, getUser, auth, audit, now, getSql, initialize }) {
  const dataDir = app.getPath('userData')
  const backupDir = path.join(dataDir, 'backups')
  const dbFile = path.join(dataDir, 'bishop-pos.sqlite')
  const run = (sql, ...params) => getDb().prepare(sql).run(...params)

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

  function registerPlatform(register) {
    register('backup:create', ['owner'], async () => {
      const result = await dialog.showSaveDialog({ title: 'Save BISHOP POS backup', defaultPath: `bishop-pos-${now().slice(0, 10)}.sqlite`, filters: [{ name: 'SQLite backup', extensions: ['sqlite'] }] })
      if (result.canceled || !result.filePath) return false
      if (getUser()?.role !== 'owner') throw new Error('Sign in as owner to continue')
      auth.requirePassword()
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
      auth.requirePassword()
      const snapshot = internalBackup('before-restore')
      auth.signOut()
      getDb().close()
      try {
        atomicWrite(dbFile, bytes)
        await initialize()
        getDb().transaction(() => {
          run('DELETE FROM remembered_sessions')
          run('DELETE FROM auth_codes')
          run('DELETE FROM auth_limits')
          run('DELETE FROM login_protection')
        })()
      } catch (error) {
        atomicWrite(dbFile, fs.readFileSync(snapshot))
        await initialize()
        throw error
      }
      return true
    })
  }

  return { registerPlatform, dailyBackup, internalBackup }
}

function atomicWrite(destination, bytes) {
  const temporary = `${destination}.${crypto.randomBytes(8).toString('hex')}.tmp`
  try {
    fs.writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(temporary, destination)
  } finally { fs.rmSync(temporary, { force: true }) }
}

module.exports = { createPlatform, atomicWrite }
