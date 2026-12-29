// BISHOP POS — database checker/repairer (not part of the app, not shipped in
// the installer). Fixes "no such column" errors (e.g. warranty_days,
// warranty_status, whatsapp_number) on databases written by older/customized
// builds, without needing the app to open successfully first.
//
// BEFORE RUNNING: close BISHOP POS completely (all windows / Task Manager).
//
//   node check-database.cjs             -> finds the live database automatically
//   node check-database.cjs <dbPath>    -> explicit database file
//   BISHOP_DB_PATH=<path> node check-database.cjs
//
// The script backs up the database file first, prints the schema version and
// any missing columns BEFORE, applies the same migrations/ensure steps the
// app itself uses, writes the file back, then verifies integrity, row counts
// and the previously missing columns AFTER. No products/sales/repairs data
// is deleted. Send a screenshot of the full output if anything looks wrong.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const initSqlJs = require('sql.js')
const { migrate, schemaVersion, lastEnsureAdded } = require('./electron/schema.cjs')

const CRITICAL_COLUMNS = {
  products: ['warranty_days', 'warranty_type', 'image', 'category_id', 'buying_price_minor', 'selling_price_minor'],
  customers: ['whatsapp_number'],
  warranties: ['warranty_status', 'warranty_code', 'duration_days', 'duration_months'],
  users: ['pin_hash', 'pin_length', 'email', 'pending_email'],
  repairs: ['priority', 'reported_issues', 'labour_minor', 'warranty_months'],
  sales: ['checkout_key'],
  sale_items: ['serial_numbers', 'warranty_days', 'warranty_type', 'unit_cost_minor']
}
const CRITICAL_TABLES = ['warranties', 'quotations', 'held_sales', 'repair_parts', 'sale_returns',
  'cash_registers', 'repair_assignments', 'whatsapp_shares', 'price_import_batches', 'product_categories', 'remembered_sessions']

function findDatabase() {
  if (process.env.BISHOP_DB_PATH) return process.env.BISHOP_DB_PATH
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  const candidates = [
    path.join(appData, 'bishop-pos', 'bishop-pos.sqlite'),
    path.join(appData, 'BISHOP POS', 'bishop-pos.sqlite'),
    path.join(appData, 'Electron', 'bishop-pos.sqlite')
  ]
  return candidates.find(candidate => fs.existsSync(candidate)) || null
}

function missingPieces(raw) {
  const columnsOf = table => {
    try { return new Set(raw.exec(`PRAGMA table_info(${table})`)[0]?.values.map(row => row[1]) ?? []) } catch { return new Set() }
  }
  const tables = new Set(raw.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.flat() ?? [])
  const missing = []
  for (const table of CRITICAL_TABLES) if (!tables.has(table)) missing.push(`table ${table}`)
  for (const [table, columns] of Object.entries(CRITICAL_COLUMNS))
    for (const column of columns) if (!columnsOf(table).has(column)) missing.push(`${table}.${column}`)
  return missing
}

function countRows(raw, table) {
  try { return raw.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0] } catch { return '(no table)' }
}

async function main() {
  const file = process.argv[2] || findDatabase()
  if (!file || !fs.existsSync(file)) {
    console.error('Database file not found. Looked in the usual %APPDATA% locations.')
    console.error('Close BISHOP POS, then run:  node check-database.cjs <full-path-to-bishop-pos.sqlite>')
    process.exit(1)
  }
  console.log('Database file:', file)
  console.log('Size:', fs.statSync(file).size, 'bytes')

  const backup = `${file}.before-check-${new Date().toISOString().replace(/[:.]/g, '-')}`
  fs.copyFileSync(file, backup)
  console.log('Backup saved:', backup)

  const SQL = await initSqlJs()
  const raw = new SQL.Database(fs.readFileSync(file))
  const versionBefore = raw.exec('PRAGMA user_version')[0].values[0][0]
  console.log(`Schema version in file: ${versionBefore} (this build latest: ${schemaVersion})`)
  const missingBefore = missingPieces(raw)
  console.log(missingBefore.length
    ? `MISSING before repair (${missingBefore.length}): ${missingBefore.join(', ')}`
    : 'No missing critical columns/tables found before repair.')
  const countsBefore = { products: countRows(raw, 'products'), customers: countRows(raw, 'customers'), users: countRows(raw, 'users'), sales: countRows(raw, 'sales'), repairs: countRows(raw, 'repairs') }

  const db = {
    raw,
    persist: () => {},
    transaction: work => () => {
      raw.run('BEGIN IMMEDIATE')
      try { work(); raw.run('COMMIT') } catch (error) { raw.run('ROLLBACK'); throw error }
    }
  }
  migrate(db, () => {}, true)

  const bytes = Buffer.from(raw.export())
  const temporary = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx' })
    fs.renameSync(temporary, file)
  } finally { fs.rmSync(temporary, { force: true }) }
  raw.close()

  // Verify against the file as written, with a fresh open.
  const check = new SQL.Database(fs.readFileSync(file))
  try {
    const missingAfter = missingPieces(check)
    const integrity = check.exec('PRAGMA integrity_check')[0]?.values[0][0]
    const countsAfter = { products: countRows(check, 'products'), customers: countRows(check, 'customers'), users: countRows(check, 'users'), sales: countRows(check, 'sales'), repairs: countRows(check, 'repairs') }
    console.log('Schema version after repair:', check.exec('PRAGMA user_version')[0].values[0][0], '| integrity:', integrity)
    console.log('Rows before:', JSON.stringify(countsBefore))
    console.log('Rows after: ', JSON.stringify(countsAfter))
    if (lastEnsureAdded().length) console.log(`Columns added by ensure-schema (${lastEnsureAdded().length}): ${lastEnsureAdded().join(', ')}`)
    if (missingAfter.length) {
      console.log(`STILL MISSING after repair (${missingAfter.length}): ${missingAfter.join(', ')}`)
      console.log('Please send a screenshot of this full output.')
      process.exit(2)
    }
    console.log('✅ DATABASE FIXED — all critical columns/tables are present. You can now open BISHOP POS normally.')
  } finally { check.close() }
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
