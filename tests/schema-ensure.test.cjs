const assert = require('node:assert/strict')
const { test } = require('node:test')
const initSqlJs = require('sql.js')
const { migrate } = require('../electron/schema.cjs')

test('newer-version legacy database gains missing columns and tables', async () => {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  raw.run(`PRAGMA user_version = 99;
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT, role TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, phone TEXT);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, sku TEXT, buying_price REAL, selling_price REAL, wholesale_price REAL, quantity INTEGER);
    INSERT INTO users VALUES (1,'DESHANASINTHA','x','owner',1);
    INSERT INTO customers VALUES (1,'Kasun','0771234567');
    INSERT INTO products VALUES (1,'Old Widget','OLD-1',NULL,100,NULL,3)`)
  const db = {
    raw,
    transaction: work => () => {
      raw.run('BEGIN')
      try { work(); raw.run('COMMIT') } catch (error) { raw.run('ROLLBACK'); throw error }
    }
  }
  let backups = 0
  migrate(db, () => { backups++ }, true)
  assert.equal(backups, 1)
  const columns = table => raw.exec(`PRAGMA table_info(${table})`)[0].values.map(row => row[1])
  assert.ok(columns('customers').includes('whatsapp_number'))
  assert.ok(columns('users').includes('pin_hash'))
  assert.ok(columns('products').includes('buying_price_minor'))
  assert.ok(columns('products').includes('category_id'))
  const tables = raw.exec("SELECT name FROM sqlite_master WHERE type='table'")[0].values.flat()
  for (const expected of ['repair_assignments', 'whatsapp_shares', 'price_import_batches', 'product_categories', 'auth_limits', 'remembered_sessions']) {
    assert.ok(tables.includes(expected), `missing table ${expected}`)
  }
  // Existing data preserved; NULL prices repaired and minors backfilled.
  assert.equal(raw.exec('SELECT COUNT(*) FROM customers')[0].values[0][0], 1)
  assert.equal(raw.exec('SELECT whatsapp_number FROM customers WHERE id=1')[0].values[0][0], '')
  assert.equal(raw.exec('SELECT buying_price FROM products WHERE id=1')[0].values[0][0], 0)
  assert.equal(raw.exec('SELECT selling_price_minor FROM products WHERE id=1')[0].values[0][0], 10000)
  assert.equal(raw.exec('SELECT username FROM users WHERE id=1')[0].values[0][0], 'DESHANASINTHA')
  // Idempotent: a second open changes nothing and does not throw.
  migrate(db, () => { backups++ }, true)
  assert.equal(backups, 2)
  assert.equal(raw.exec('SELECT COUNT(*) FROM customers')[0].values[0][0], 1)
  assert.equal(raw.exec('SELECT selling_price_minor FROM products WHERE id=1')[0].values[0][0], 10000)
})
