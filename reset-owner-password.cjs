// BISHOP POS — owner password recovery tool (not part of the app, not shipped
// in the installer). Use only when the owner password is forgotten.
//
// BEFORE RUNNING: close BISHOP POS completely (including any window left
// running in the background / Task Manager).
//
//   node reset-owner-password.cjs                 -> temporary password: Bishop12345
//   node reset-owner-password.cjs <dbPath> <pw>   -> explicit database and password
//
// The script backs up the database file first, resets the owner account's
// password hash (same scrypt format the app uses), normalizes the username to
// lowercase, reactivates the account, and clears any login lockout counters.
// No other data (products, sales, repairs...) is touched. Sign in with the
// printed temporary password, then change it in your account settings.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')

const DEFAULT_PASSWORD = 'Bishop12345'

function hashPassword(password) {
  // Mirrors hashSecret/derive in electron/auth.cjs exactly.
  const salt = crypto.randomBytes(16).toString('hex')
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`
}

function findDatabase() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  const candidates = [
    path.join(appData, 'bishop-pos', 'bishop-pos.sqlite'),
    path.join(appData, 'BISHOP POS', 'bishop-pos.sqlite'),
    path.join(appData, 'Electron', 'bishop-pos.sqlite')
  ]
  return candidates.find(candidate => fs.existsSync(candidate)) || null
}

async function main() {
  const explicitPath = process.argv[2]
  const password = process.argv[3] || DEFAULT_PASSWORD
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) {
    console.error('Password must be 10 to 256 characters.')
    process.exit(1)
  }
  const file = explicitPath || findDatabase()
  if (!file || !fs.existsSync(file)) {
    console.error('Could not find bishop-pos.sqlite. Close BISHOP POS, or pass the database path as the first argument:')
    console.error('  node reset-owner-password.cjs <path-to-bishop-pos.sqlite> <new-password>')
    process.exit(1)
  }

  const initSqlJs = require('sql.js')
  const SQL = await initSqlJs()
  const db = new SQL.Database(new Uint8Array(fs.readFileSync(file)))

  const ownerStmt = db.prepare("SELECT id, username FROM users WHERE role='owner' ORDER BY id LIMIT 1")
  const found = ownerStmt.step()
  const owner = found ? ownerStmt.getAsObject() : null
  ownerStmt.free()
  if (!owner) {
    db.close()
    console.error('No owner account exists in this database yet — use the "Set up your business" screen to create one.')
    process.exit(1)
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backup = `${file}.before-password-reset-${stamp}.bak`
  fs.copyFileSync(file, backup)

  const run = (sql, params = []) => { const stmt = db.prepare(sql); stmt.bind(params); stmt.step(); stmt.free() }
  run('UPDATE users SET password_hash=?, username=LOWER(username), active=1 WHERE id=?', [hashPassword(password), owner.id])
  // Clear any accumulated lockout so the new password works immediately.
  try { run('UPDATE login_protection SET failures=0, until_at=NULL WHERE id=1') } catch { /* older/newer schema without this table */ }
  try { run('DELETE FROM auth_limits') } catch { /* older/newer schema without this table */ }

  fs.writeFileSync(file, Buffer.from(db.export()))
  db.close()

  console.log('Owner password reset complete.')
  console.log('  Database: ' + file)
  console.log('  Backup:   ' + backup)
  console.log('  Username: ' + String(owner.username).toLowerCase())
  console.log('  Temporary password: ' + password)
  console.log('Sign in with the above, then change the password in your account settings.')
  console.log('You can delete this reset-owner-password.cjs file afterwards.')
}

main().catch(error => { console.error('Reset failed:', error.message || error); process.exit(1) })
