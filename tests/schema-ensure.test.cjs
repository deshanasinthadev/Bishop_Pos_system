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
