const assert = require('node:assert/strict')
const { test } = require('node:test')
const initSqlJs = require('sql.js')
const { migrate, lastEnsureAdded } = require('../electron/schema.cjs')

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
  assert.ok(lastEnsureAdded().includes('products.warranty_days'))
  assert.ok(lastEnsureAdded().includes('customers.whatsapp_number'))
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

test('a failing unique index does not stop missing columns being added', async () => {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  raw.run(`PRAGMA user_version = 99;
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT, role TEXT, active INTEGER DEFAULT 1, email TEXT);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, phone TEXT);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, sku TEXT, buying_price REAL, selling_price REAL, wholesale_price REAL, quantity INTEGER);
    INSERT INTO users VALUES (1,'a','x','owner',1,'same@shop.lk'), (2,'b','x','cashier',1,'same@shop.lk');
    INSERT INTO products VALUES (1,'Widget','W-1',10,20,5,2)`)
  const db = {
    raw,
    persist: () => {},
    transaction: work => () => {
      raw.run('BEGIN')
      try { work(); raw.run('COMMIT') } catch (error) { raw.run('ROLLBACK'); throw error }
    }
  }
  // idx_users_email is UNIQUE over the duplicated legacy emails, so creating
  // it must fail — but warranty_days (needed to save a product) must still
  // have been added rather than rolled back with the rest.
  migrate(db, () => {}, true)
  const productColumns = raw.exec('PRAGMA table_info(products)')[0].values.map(row => row[1])
  assert.ok(productColumns.includes('warranty_days'), 'warranty_days missing after index failure')
  assert.ok(productColumns.includes('warranty_type'), 'warranty_type missing after index failure')
  assert.equal(raw.exec('SELECT COUNT(*) FROM products')[0].values[0][0], 1)
})

test('check-database.cjs repairs a legacy database file standalone', async () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const { execFileSync } = require('node:child_process')
  const SQL = await initSqlJs()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bishop-check-'))
  const file = path.join(dir, 'bishop-pos.sqlite')
  const seed = new SQL.Database()
  seed.run(`PRAGMA user_version = 99;
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT, role TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, phone TEXT);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, sku TEXT, buying_price REAL, selling_price REAL, wholesale_price REAL, quantity INTEGER);
    CREATE TABLE warranties (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, description TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE sales (id INTEGER PRIMARY KEY, subtotal REAL, discount REAL, service_charge REAL, total REAL, paid REAL);
    CREATE TABLE sale_items (id INTEGER PRIMARY KEY, unit_price REAL, unit_cost REAL, discount REAL);
    CREATE TABLE payments (id INTEGER PRIMARY KEY, amount REAL);
    CREATE TABLE repairs (id INTEGER PRIMARY KEY, estimated_cost REAL, final_cost REAL);
    CREATE TABLE expenses (id INTEGER PRIMARY KEY, amount REAL);
    CREATE TABLE purchases (id INTEGER PRIMARY KEY, total REAL);
    CREATE TABLE purchase_items (id INTEGER PRIMARY KEY, unit_cost REAL);
    INSERT INTO users VALUES (1,'owner','x','owner',1);
    INSERT INTO products VALUES (1,'Widget','W-1',10,25,5,4)`)
  fs.writeFileSync(file, Buffer.from(seed.export()))
  seed.close()
  const output = execFileSync(process.execPath, [path.join(__dirname, '..', 'check-database.cjs'), file], { encoding: 'utf8' })
  assert.match(output, /DATABASE FIXED/)
  assert.match(output, /MISSING before repair/)
  const fixed = new SQL.Database(fs.readFileSync(file))
  const productColumns = fixed.exec('PRAGMA table_info(products)')[0].values.map(row => row[1])
  const warrantyColumns = fixed.exec('PRAGMA table_info(warranties)')[0].values.map(row => row[1])
  assert.ok(productColumns.includes('warranty_days'))
  assert.ok(warrantyColumns.includes('warranty_status'))
  assert.equal(fixed.exec('SELECT COUNT(*) FROM products')[0].values[0][0], 1)
  fixed.close()
  // A timestamped backup of the pre-repair file must have been left behind.
  assert.ok(fs.readdirSync(dir).some(name => name.includes('.before-check-')))
})
