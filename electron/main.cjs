const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, powerMonitor, screen } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const crypto = require('node:crypto')
const initSqlJs = require('sql.js')
const { migrate } = require('./schema.cjs')
const { createPlatform, atomicWrite } = require('./platform.cjs')
const { createAuth, accountEmail, hashPassword, userSelect } = require('./auth.cjs')
const { registerExtensions, minor, imageData, paymentMethod, localDay, warrantyExpiry, phoneKey, DEFAULT_WARRANTY_TERMS, WARRANTY_TYPES } = require('./operations.cjs')

let db
let activeUser = null
let SQL
let platform
let auth
let mainWindow
let customerDisplayWindow = null
let lastCustomerDisplayState = null
let lastCustomerDisplayAt = null
const HARDWARE_SETTING_KEYS = ['scannerEnabled', 'autoPrintReceipt', 'receiptSize', 'thermalPrinter',
  'customerDisplayEnabled', 'customerDisplayFullscreen', 'customerDisplayId']
let backupTimer
let lockTimer
const canManage = () => ["owner", "admin"].includes(activeUser?.role)

const now = () => new Date().toISOString()
const text = (value, label, max = 250) => {
  if (typeof value !== 'string' || value.trim().length > max) throw new Error(`Invalid ${label}`)
  return value.trim()
}
const number = (value, label, min = 0) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < min) throw new Error(`Invalid ${label}`)
  return parsed
}
const rows = (sql, ...args) => db.prepare(sql).all(...args)
const one = (sql, ...args) => db.prepare(sql).get(...args)

class LocalDatabase {
  constructor(database, filePath) {
    this.raw = database
    this.filePath = filePath
    this.transactionDepth = 0
    this.isOpen = true
    this.raw.run('PRAGMA foreign_keys = ON')
  }

  get open() { return this.isOpen }

  persist() {
    if (!this.isOpen || this.transactionDepth > 0) return
    const bytes = Buffer.from(this.raw.export())
    this.raw.run('PRAGMA foreign_keys = ON')
    try { atomicWrite(this.filePath, bytes) } catch (error) {
      if (fs.existsSync(this.filePath)) {
        this.raw.close()
        this.raw = new SQL.Database(fs.readFileSync(this.filePath))
        this.raw.run('PRAGMA foreign_keys = ON')
      }
      throw error
    }
  }

  prepare(sql) {
    const execute = (params, readAll) => {
      if (!this.isOpen) throw new Error('Database connection is closed')
      const statement = this.raw.prepare(sql)
      try {
        statement.bind(params)
        if (readAll) {
          const result = []
          while (statement.step()) result.push(statement.getAsObject())
          return result
        }
        return statement.step() ? statement.getAsObject() : undefined
      } finally {
        statement.free()
      }
    }
    return {
      all: (...params) => execute(params, true),
      get: (...params) => execute(params, false),
      run: (...params) => {
        if (!this.isOpen) throw new Error('Database connection is closed')
        this.raw.run(sql, params)
        const changes = this.raw.getRowsModified()
        const lastInsertRowid = this.raw.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] ?? 0
        this.persist()
        return { changes, lastInsertRowid }
      }
    }
  }

  exec(sql) {
    this.raw.exec(sql)
    this.persist()
  }

  pragma(statement) {
    if (/^\s*wal_checkpoint/i.test(statement)) return this.persist()
    this.raw.run(`PRAGMA ${statement}`)
    this.persist()
  }

  transaction(callback) {
    return (...args) => {
      if (this.transactionDepth > 0) throw new Error('Nested database transactions are not supported')
      this.raw.run('BEGIN IMMEDIATE')
      this.transactionDepth = 1
      let result
      try {
        result = callback(...args)
        this.raw.run('COMMIT')
      } catch (error) {
        this.raw.run('ROLLBACK')
        this.transactionDepth = 0
        throw error
      }
      this.transactionDepth = 0
      this.persist()
      return result
    }
  }

  close() {
    if (!this.isOpen) return
    this.persist()
    this.raw.close()
    this.isOpen = false
  }
}

async function initializeDatabase() {
  const databaseDir = app.getPath('userData')
  fs.mkdirSync(databaseDir, { recursive: true })
  const filePath = path.join(databaseDir, 'bishop-pos.sqlite')
  SQL ??= await initSqlJs()
  const existing = fs.existsSync(filePath) ? new Uint8Array(fs.readFileSync(filePath)) : undefined
  db = new LocalDatabase(new SQL.Database(existing), filePath)
  if (!existing) db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','cashier','technician')),
      active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, sku TEXT NOT NULL UNIQUE,
      barcode TEXT UNIQUE, category TEXT NOT NULL, brand TEXT DEFAULT '',
      model TEXT DEFAULT '', buying_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0, wholesale_price REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
      min_quantity INTEGER NOT NULL DEFAULT 3, warranty_months INTEGER NOT NULL DEFAULT 0,
      description TEXT DEFAULT '', location TEXT DEFAULT '', archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY, invoice_no TEXT NOT NULL UNIQUE, customer_id INTEGER,
      subtotal REAL NOT NULL, discount REAL NOT NULL DEFAULT 0,
      service_charge REAL NOT NULL DEFAULT 0, total REAL NOT NULL,
      paid REAL NOT NULL DEFAULT 0, payment_method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed', created_at TEXT NOT NULL,
      FOREIGN KEY(customer_id) REFERENCES customers(id)
    );
    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
      name TEXT NOT NULL, quantity INTEGER NOT NULL, unit_price REAL NOT NULL,
      unit_cost REAL NOT NULL, discount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY(sale_id) REFERENCES sales(id), FOREIGN KEY(product_id) REFERENCES products(id)
    );
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL, method TEXT NOT NULL,
      amount REAL NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(sale_id) REFERENCES sales(id)
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, quantity_delta INTEGER NOT NULL,
      reason TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
      FOREIGN KEY(product_id) REFERENCES products(id)
    );
    CREATE TABLE IF NOT EXISTS repairs (
      id INTEGER PRIMARY KEY, job_no TEXT NOT NULL UNIQUE, customer_id INTEGER,
      device_type TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
      serial_number TEXT NOT NULL DEFAULT '', reported_fault TEXT NOT NULL,
      diagnosis TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Received',
      estimated_cost REAL NOT NULL DEFAULT 0, advance REAL NOT NULL DEFAULT 0,
      final_cost REAL NOT NULL DEFAULT 0, technician TEXT NOT NULL DEFAULT '',
      expected_date TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      FOREIGN KEY(customer_id) REFERENCES customers(id)
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY, category TEXT NOT NULL, description TEXT NOT NULL,
      amount REAL NOT NULL, payment_method TEXT NOT NULL DEFAULT 'Cash', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY, reference TEXT NOT NULL UNIQUE, supplier_id INTEGER,
      total REAL NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(supplier_id) REFERENCES suppliers(id)
    );
    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL, unit_cost REAL NOT NULL,
      FOREIGN KEY(purchase_id) REFERENCES purchases(id), FOREIGN KEY(product_id) REFERENCES products(id)
    );
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);
    CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status);
    CREATE INDEX IF NOT EXISTS idx_repairs_serial ON repairs(serial_number);
    CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id, created_at);
  `)
  migrate(db, platform.internalBackup, Boolean(existing))
  // One-time owner password recovery for shops migrating from a locally
  // customized build whose stored hashes don't verify here. Because the app
  // itself performs the update on the database it actually opened, there is
  // no external-file race. Set BISHOP_RESET_OWNER_PASSWORD for a single
  // launch, sign in, change the password, then unset the variable.
  const resetOwnerPassword = process.env.BISHOP_RESET_OWNER_PASSWORD
  if (resetOwnerPassword) {
    delete process.env.BISHOP_RESET_OWNER_PASSWORD
    try {
      const owner = one("SELECT id, username FROM users WHERE role='owner' ORDER BY id LIMIT 1")
      if (owner) {
        db.transaction(() => {
          db.prepare('UPDATE users SET password_hash=?, username=LOWER(username), active=1 WHERE id=?').run(hashPassword(resetOwnerPassword), owner.id)
          try { db.prepare('UPDATE login_protection SET failures=0, until_at=NULL WHERE id=1').run() } catch { /* schema variant without lockout table */ }
          try { db.prepare('DELETE FROM auth_limits').run() } catch { /* schema variant without limits table */ }
        })()
        console.log(`Owner password reset for ${String(owner.username).toLowerCase()}. Sign in, change the password, then unset BISHOP_RESET_OWNER_PASSWORD.`)
      }
      const accounts = rows('SELECT username, role, active FROM users ORDER BY id')
      console.log('Accounts in this database:', accounts.length ? accounts.map(account => `${account.username} (${account.role}${account.active ? '' : ', disabled'})`).join(' · ') : '(none — use the setup screen)')
    } catch (error) { console.warn('Owner password reset skipped:', error.message) }
  }
  const defaults = {
    businessName: 'Bishop Technologies',
    currency: 'LKR',
    timezone: 'Asia/Colombo',
    minStock: '3',
    invoicePrefix: 'BTP',
    repairPrefix: 'REP',
    receiptSize: '80mm',
    phone: '072 748 4211',
    whatsapp: '072 748 4211',
    businessTagline: 'Laptop Repairs | Computer Services | Mobile Repairs',
    invoiceFooter: 'Thank you for choosing Bishop Technologies. Please retain this invoice for warranty claims.'
  }
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)')
  db.transaction(() => Object.entries(defaults).forEach(([key, value]) => insertSetting.run(key, value)))()
}

function audit(action, details, userId = activeUser?.id ?? null) {
  db.prepare('INSERT INTO activity_log(user_id,action,details,created_at) VALUES (?,?,?,?)')
    .run(userId, action, details, now())
}

function requireRole(...roles) {
  if (!activeUser) throw new Error('Please sign in to continue')
  if (!roles.includes(activeUser.role)) throw new Error('You do not have permission to perform this action')
}

function register(channel, roles, handler) {
  ipcMain.handle(channel, (event, input = {}) => {
    if (event.sender && (event.sender !== mainWindow?.webContents || event.senderFrame?.url !== rendererUrl())) {
      throw new Error('Untrusted application window')
    }
    auth.lockIfIdle()
    if (roles.length) requireRole(...roles)
    auth.requireSensitivePassword(channel)
    return handler(input)
  })
}

function reservedStock(id) {
  return one("SELECT COALESCE(SUM(quantity),0) quantity FROM repair_parts WHERE product_id=? AND state='Reserved'", id).quantity
}

function availableStock(id) {
  return (one('SELECT quantity FROM products WHERE id=? AND archived=0', id)?.quantity || 0) - reservedStock(id)
}

function createSale(sale, quotedPrices = false) {
    if (!Array.isArray(sale.items) || (!sale.items.length && !sale.serviceCharge) || sale.items.length > 200) throw new Error('A sale must contain products')
    const discount = minor(sale.discount || 0, 'discount')
    const serviceCharge = minor(sale.serviceCharge || 0, 'service charge')
    const payments = Array.isArray(sale.payments) ? sale.payments : []
    if (!payments.length || payments.length > 5) throw new Error('Add at least one payment method')
    const key = sale.checkoutKey ? text(sale.checkoutKey, 'checkout key', 100) : null
    const previous = key && one('SELECT * FROM sales WHERE checkout_key=?', key)
    if (previous) return { id: previous.id, invoiceNo: previous.invoice_no, total: previous.total, paid: previous.paid, balance: (minor(previous.total)-minor(previous.paid))/100 }
    if (sale.heldId && !one('SELECT id FROM held_sales WHERE id=? AND user_id=?', sale.heldId, activeUser.id)) throw new Error('The held bill is no longer available')
    const ordered = new Map()
      const seenSerials = new Set()
      const existingSerials = new Set()
      for (const row of rows('SELECT serial_numbers FROM sale_items WHERE serial_numbers IS NOT NULL AND serial_numbers<>? AND serial_numbers<>?', '', '[]')) {
        try { for (const serial of JSON.parse(row.serial_numbers)) if (serial) existingSerials.add(String(serial).toLowerCase()) } catch {}
      }
      for (const row of rows("SELECT serial_number FROM warranties WHERE serial_number<>''")) existingSerials.add(String(row.serial_number).toLowerCase())
      const wholeNumber = (value, label, min, max) => {
        const parsed = Number(value)
        if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error(`Invalid ${label}`)
        return parsed
      }
      const warrantyFor = (item, product, qty) => {
        const months = wholeNumber(item.warrantyMonths ?? item.warranty_months ?? product.warranty_months ?? 0, 'warranty months', 0, 120)
        const days = wholeNumber(item.warrantyDays ?? item.warranty_days ?? product.warranty_days ?? 0, 'warranty days', 0, 3650)
        const type = text(item.warrantyType ?? item.warranty_type ?? product.warranty_type ?? '', 'warranty type', 80)
        if (type && !WARRANTY_TYPES.includes(type)) throw new Error('Select a valid warranty type')
        const terms = text(item.warrantyTerms ?? item.terms ?? '', 'warranty terms', 1000)
        const source = item.serialNumbers ?? item.serials ?? item.serial_number ?? ''
        let serials = []
        if (Array.isArray(source)) serials = source.map(serial => text(serial ?? '', 'serial number', 80)).filter(Boolean)
        else if (typeof source === 'string') serials = source.split(/[\n,;]+/).map(serial => serial.trim()).filter(Boolean)
        else if (source != null && source !== '') throw new Error('Invalid serial number')
        if (serials.length && serials.length !== qty) throw new Error(`Enter ${qty} serial number${qty === 1 ? '' : 's'} for ${product.name}, or leave serial numbers blank`)
        for (const serial of serials) {
          const key = serial.toLowerCase()
          if (existingSerials.has(key)) throw new Error(`Serial number ${serial} has already been sold and registered`)
          if (seenSerials.has(key)) throw new Error(`Serial number ${serial} is duplicated on this invoice`)
          seenSerials.add(key)
          if (one('SELECT id FROM warranties WHERE serial_number<>? AND serial_number=? COLLATE NOCASE', '', serial)) {
            throw new Error(`Serial number ${serial} is already registered under warranty`)
          }
        }
        return { months, days, type: type || (months || days ? 'Shop Warranty' : ''), terms: terms || DEFAULT_WARRANTY_TERMS, serials }
      }
      let subtotal = 0
      let cost = 0
      const priceOverrides = []
      const cart = sale.items.map(item => {
        const qty = Math.floor(number(item.quantity, 'quantity', 1))
        const product = one('SELECT id,name,brand,model,COALESCE(selling_price,0) AS selling_price,COALESCE(buying_price,0) AS buying_price,COALESCE(quantity,0) AS quantity,warranty_months,warranty_days,warranty_type FROM products WHERE id=? AND archived=0', number(item.productId, 'product id', 1))
        if (!product) throw new Error('A selected product is no longer available')
        ordered.set(product.id, (ordered.get(product.id) || 0) + qty)
        if (ordered.get(product.id) > availableStock(product.id)) throw new Error(`Insufficient stock for ${product.name}`)
        const price = minor(quotedPrices && item.unitPrice !== undefined && item.unitPrice !== null && item.unitPrice !== '' ? item.unitPrice : product.selling_price, 'unit price')
        if (quotedPrices && price !== minor(product.selling_price)) {
          priceOverrides.push(`${product.name}: Rs.${(minor(product.selling_price) / 100).toFixed(2)} -> Rs.${(price / 100).toFixed(2)}`)
        }
        const lineDiscount = minor(item.discount || 0, 'line discount')
        if (lineDiscount > price * qty) throw new Error(`Discount exceeds line total for ${product.name}`)
        const warranty = warrantyFor(item, product, qty)
        subtotal += price * qty - lineDiscount
        cost += minor(product.buying_price) * qty
        return { product, qty, price, lineDiscount, warranty }
      })
      if (discount > subtotal + serviceCharge) throw new Error('Invoice discount exceeds subtotal')
      const total = subtotal - discount + serviceCharge
      const paymentTotal = payments.reduce((sum, payment) => sum + minor(payment.amount, 'payment amount'), 0)
      if (paymentTotal > total + 0.005) throw new Error('Payment total exceeds invoice total')
      if (paymentTotal + 0.005 < total && !sale.customerId) throw new Error('Select a customer for a sale with an outstanding balance')
      payments.forEach(p => paymentMethod(p.method, true, minor(p.amount)))
      const paid = paymentTotal
      const prefix = one("SELECT value FROM settings WHERE key='invoicePrefix'").value
      const invoiceNo = `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
      const result = db.prepare(`INSERT INTO sales(invoice_no,customer_id,subtotal,discount,service_charge,total,paid,payment_method,created_at,checkout_key)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(invoiceNo, sale.customerId ? number(sale.customerId, 'customer id', 1) : null,
        subtotal/100, discount/100, serviceCharge/100, total/100, paid/100, payments.map(p => p.method).join(', '), now(), key)
      const saleId = Number(result.lastInsertRowid)
      const saleDay = localDay()
      let warrantiesCreated = 0
      const warrantyCodes = []
      for (const item of cart) {
        db.prepare('UPDATE products SET quantity=quantity-?,updated_at=? WHERE id=?').run(item.qty, now(), item.product.id)
        const itemResult = db.prepare(`INSERT INTO sale_items(sale_id,product_id,name,quantity,unit_price,unit_cost,discount,serial_numbers,warranty_months,warranty_days,warranty_type)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(saleId, item.product.id, item.product.name, item.qty, item.price/100, (item.product.buying_price ?? 0), item.lineDiscount/100,
          JSON.stringify(item.warranty.serials), item.warranty.months, item.warranty.days, item.warranty.type)
        const saleItemId = Number(itemResult.lastInsertRowid)
        if (item.warranty.months > 0 || item.warranty.days > 0) {
          const records = item.warranty.serials.length
            ? item.warranty.serials.map(serial => ({ serial, quantity: 1 }))
            : [{ serial: '', quantity: item.qty }]
          const endsOn = warrantyExpiry(saleDay, item.warranty.months, item.warranty.days)
          for (const record of records) {
            const warrantyResult = db.prepare(`INSERT INTO warranties(kind,customer_id,product_id,sale_id,sale_item_id,serial_number,quantity,brand,model,
              starts_on,ends_on,duration_months,duration_days,warranty_type,warranty_status,terms,description,created_at,updated_at)
              VALUES ('Product',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
              .run(sale.customerId || null, item.product.id, saleId, saleItemId, record.serial, record.quantity,
                item.product.brand || '', item.product.model || '', saleDay, endsOn, item.warranty.months, item.warranty.days,
                item.warranty.type, 'Active', item.warranty.terms, item.product.name, now(), now())
            const warrantyId = Number(warrantyResult.lastInsertRowid)
            const warrantyCode = 'WAR-' + String(warrantyId).padStart(6, '0')
            db.prepare('UPDATE warranties SET warranty_code=? WHERE id=?').run(warrantyCode, warrantyId)
            db.prepare('INSERT INTO warranty_audit_logs(warranty_id,user_id,action,details,created_at) VALUES (?,?,?,?,?)')
              .run(warrantyId, activeUser?.id ?? null, 'Warranty registered',
                `${warrantyCode} · ${invoiceNo} · ${item.product.name}${record.serial ? ' · ' + record.serial : ''}`, now())
            warrantiesCreated++
            warrantyCodes.push(warrantyCode)
          }
        }
        db.prepare(`INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at)
          VALUES (?,?,'Sale',?,?)`).run(item.product.id, -item.qty, invoiceNo, now())
      }
      for (const payment of payments) {
        db.prepare('INSERT INTO payments(sale_id,method,amount,created_at) VALUES (?,?,?,?)')
          .run(saleId, payment.method, minor(payment.amount)/100, now())
      }
      if (sale.heldId) db.prepare('DELETE FROM held_sales WHERE id=? AND user_id=?').run(sale.heldId, activeUser.id)
      audit('Sale completed', `${invoiceNo}; total ${(total/100).toFixed(2)}; cost ${(cost/100).toFixed(2)}${priceOverrides.length ? '; counter prices: ' + priceOverrides.join(', ') : ''}`)
      return { id: saleId, invoiceNo, subtotal: subtotal/100, discount: discount/100, serviceCharge: serviceCharge/100, total: total/100, paid: paid/100, balance: (total-paid)/100, warrantiesCreated, warrantyCodes }
}

function registerIpc() {
  auth.registerAuth(register)
  platform.registerPlatform(register)
  register('auth:setup', [], ({ name, username, password, email }) => {
    if (one('SELECT COUNT(*) AS count FROM users').count !== 0) throw new Error('Owner account already exists')
    const safeName = text(name, 'name', 100)
    const safeUsername = text(username, 'username', 50).toLowerCase()
    if (safeName.length < 2 || !/^[a-z0-9._-]{3,50}$/.test(safeUsername) ||
      typeof password !== 'string' || password.length < 10 || password.length > 256) {
      throw new Error('Use a name and username, and a password of at least 10 characters')
    }
    const result = db.prepare("INSERT INTO users(name,username,password_hash,role,created_at,pending_email) VALUES (?,?,?,'owner',?,?)")
      .run(safeName, safeUsername, hashPassword(password), now(), accountEmail(email, true))
    auth.activate(one(`${userSelect} WHERE u.id=?`, Number(result.lastInsertRowid)), true)
    audit('Account created', `Owner account ${safeUsername}`)
    return activeUser
  })
  register('users:list', ['owner'], () => rows(`SELECT id,name,username,email,effective_role role,active,created_at FROM (${userSelect}) ORDER BY id`))
  register('users:create', ['owner'], ({ name, username, password, role, email }) => {
    const safeName = text(name, 'name', 100)
    const safeUsername = text(username, 'username', 50).toLowerCase()
    const safeRole = text(role, 'role', 20)
    if (safeName.length < 2 || !/^[a-z0-9._-]{3,50}$/.test(safeUsername) ||
      !['admin', 'cashier', 'technician'].includes(safeRole) || typeof password !== 'string' ||
      password.length < 10 || password.length > 256) {
      throw new Error('Provide valid staff details and a password of at least 10 characters')
    }
    const passwordHash = hashPassword(password)
    db.transaction(() => {
      const result = db.prepare('INSERT INTO users(name,username,password_hash,role,created_at,pending_email) VALUES (?,?,?,?,?,?)')
        .run(safeName, safeUsername, passwordHash, safeRole === 'admin' ? 'cashier' : safeRole, now(), accountEmail(email, true))
      if (safeRole === 'admin') db.prepare('INSERT INTO staff_admins VALUES (?)').run(result.lastInsertRowid)
      audit('Staff account created', safeUsername + ' (' + safeRole + ')')
    })()
    return true
  })

  register('products:list', ['owner', 'admin', 'cashier', 'technician'], ({ search = '', category = '' }) =>
    rows(`SELECT id,name,sku,barcode,category,brand,model,selling_price,wholesale_price,
      ${canManage() ? 'buying_price' : 'NULL AS buying_price'},
      quantity AS on_hand, quantity - COALESCE((SELECT SUM(rp.quantity) FROM repair_parts rp WHERE rp.product_id=products.id AND rp.state='Reserved'),0) quantity,
      min_quantity,warranty_months,warranty_days,warranty_type,location,description,image,updated_at FROM products
      WHERE archived=0 AND (?='' OR category=?) AND (?='' OR name LIKE ? OR sku LIKE ? OR barcode LIKE ?)
      ORDER BY name LIMIT 500`, category, category, text(search, 'search', 100), `%${search}%`, `%${search}%`, `%${search}%`))
  register('products:save', ['owner', 'admin'], (p) => {
    const timestamp = now()
    const current = p.id ? one('SELECT * FROM products WHERE id=? AND archived=0', p.id) : null
    if (p.id && !current) throw new Error('Product not found')
    const warrantyType = text(p.warrantyType ?? current?.warranty_type ?? '', 'warranty type', 80)
    if (warrantyType && !WARRANTY_TYPES.includes(warrantyType)) throw new Error('Select a valid warranty type')
    const data = [
      text(p.name, 'product name', 150), text(p.sku, 'SKU', 60), p.barcode ? text(p.barcode, 'barcode', 80) : null,
      text(p.category, 'category', 80), text(p.brand ?? current?.brand ?? '', 'brand', 80), text(p.model ?? current?.model ?? '', 'model', 80),
      minor(p.buyingPrice, 'buying price')/100, minor(p.sellingPrice, 'selling price')/100,
      minor(p.wholesalePrice ?? current?.wholesale_price ?? 0, 'wholesale price')/100, current ? current.quantity : Math.floor(number(p.quantity ?? 0, 'quantity')),
      Math.floor(number(p.minQuantity ?? current?.min_quantity ?? one("SELECT value FROM settings WHERE key='minStock'").value, 'minimum quantity')), Math.floor(number(p.warrantyMonths ?? current?.warranty_months ?? 0, 'warranty')),
      Math.floor(number(p.warrantyDays ?? current?.warranty_days ?? 0, 'warranty days')), warrantyType,
      text(p.description ?? current?.description ?? '', 'description', 1000), text(p.location ?? current?.location ?? '', 'location', 80), timestamp
    ]
    if (!data[0] || !data[1] || !['Computer','Mobile','Other'].includes(data[3])) throw new Error('Enter a product name, SKU and inventory section')
    if (one('SELECT id FROM products WHERE (sku=? COLLATE NOCASE OR barcode=? COLLATE NOCASE) AND id<>?', data[1], data[2], p.id || 0)) {
      throw new Error('That SKU or barcode is already assigned to a product')
    }
    const transaction = db.transaction(() => {
      if (p.id) {
        db.prepare(`UPDATE products SET name=?,sku=?,barcode=?,category=?,brand=?,model=?,buying_price=?,
          selling_price=?,wholesale_price=?,quantity=?,min_quantity=?,warranty_months=?,warranty_days=?,warranty_type=?,description=?,location=?,updated_at=?
          WHERE id=?`).run(...data, number(p.id, 'product id', 1))
      } else {
        const result = db.prepare(`INSERT INTO products(name,sku,barcode,category,brand,model,buying_price,selling_price,
          wholesale_price,quantity,min_quantity,warranty_months,warranty_days,warranty_type,description,location,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...data.slice(0, -1), timestamp, timestamp)
        if (data[9] > 0) db.prepare(`INSERT INTO stock_movements(product_id,quantity_delta,reason,created_at)
          VALUES (?,?,'Initial stock',?)`).run(result.lastInsertRowid, data[9], timestamp)
      }
      if (typeof p.image === 'string') db.prepare('UPDATE products SET image=? WHERE sku=?').run(imageData(p.image), data[1])
      if (current) {
        const priceFields = [['buying_price', data[6]], ['selling_price', data[7]], ['wholesale_price', data[8]]]
        for (const [field, value] of priceFields) {
          const oldMinor = current[field] == null ? null : minor(current[field])
          const newMinor = minor(value)
          if (oldMinor !== newMinor) db.prepare(`INSERT INTO price_change_history(entity_type,entity_id,entity_label,field,old_minor,new_minor,user_id,details,created_at)
            VALUES ('Product',?,?,?,?,?,?,?,?)`).run(number(p.id, 'product id', 1), data[0], field, oldMinor, newMinor, activeUser.id, 'Product edit', now())
        }
      }
      audit(p.id ? 'Product updated' : 'Product created', `${data[0]} (${data[1]})`)
    })
    transaction()
    return true
  })
  register('products:adjust', ['owner', 'admin'], ({ id, delta, reason }) => {
    const quantityDelta = Math.trunc(Number(delta))
    if (!Number.isSafeInteger(quantityDelta) || quantityDelta === 0) throw new Error('Enter a non-zero whole number')
    const productId = number(id, 'product id', 1)
    const result = db.transaction(() => {
      const product = one('SELECT name,quantity FROM products WHERE id=? AND archived=0', productId)
      if (!product || availableStock(productId) + quantityDelta < 0) throw new Error('Adjustment exceeds available stock')
      db.prepare('UPDATE products SET quantity=?,updated_at=? WHERE id=?').run(product.quantity + quantityDelta, now(), productId)
      db.prepare('INSERT INTO stock_movements(product_id,quantity_delta,reason,created_at) VALUES (?,?,?,?)')
        .run(productId, quantityDelta, text(reason, 'reason', 100), now())
      audit('Stock adjusted', `${product.name}: ${quantityDelta}`)
      return true
    })()
    return result
  })
  register('products:archive', ['owner', 'admin'], ({ id }) => {
    if (reservedStock(id)) throw new Error('Release the reserved parts before archiving this product')
    const result = db.prepare('UPDATE products SET archived=1,updated_at=? WHERE id=?').run(now(), number(id, 'id', 1))
    audit('Product archived', `Product ${id}`)
    return result.changes > 0
  })

  register('customers:list', ['owner', 'admin', 'cashier', 'technician'], ({ search = '' }) =>
    rows(`SELECT c.*, ${canManage() ? '(SELECT COALESCE(SUM(total),0) FROM sales s WHERE s.customer_id=c.id AND s.status=\'completed\')' : 'NULL'} spending
      FROM customers c WHERE ?='' OR c.name LIKE ? OR c.phone LIKE ? ORDER BY c.name LIMIT 500`,
    text(search, 'search', 100), `%${search}%`, `%${search}%`))
  register('customers:save', ['owner', 'admin', 'cashier'], (p) => {
    const values = [text(p.name, 'customer name', 150), text(p.phone || '', 'phone', 40),
      text(p.email || '', 'email', 150), text(p.address || '', 'address', 300), text(p.notes || '', 'notes', 1000),
      text(p.whatsappNumber ?? p.whatsapp_number ?? p.phone ?? '', 'WhatsApp number', 40)]
    const searchedPhone = phoneKey(values[1])
    if (searchedPhone) {
      const duplicate = rows('SELECT id,name,phone FROM customers WHERE id<>?', p.id ? number(p.id, 'id', 1) : 0)
        .find(customer => phoneKey(customer.phone) === searchedPhone)
      if (duplicate) throw new Error(`A customer with this phone number already exists (${duplicate.name})`)
    }
    if (p.id) db.prepare('UPDATE customers SET name=?,phone=?,email=?,address=?,notes=?,whatsapp_number=? WHERE id=?').run(...values, number(p.id, 'id', 1))
    else db.prepare('INSERT INTO customers(name,phone,email,address,notes,whatsapp_number,created_at) VALUES (?,?,?,?,?,?,?)').run(...values, now())
    audit(p.id ? 'Customer updated' : 'Customer created', values[0])
    return true
  })
  register('suppliers:list', ['owner', 'admin'], () => rows(`SELECT s.*,COALESCE((SELECT SUM(ROUND(p.total*100)-p.paid_minor) FROM purchases p
    WHERE p.supplier_id=s.id AND p.paid_minor IS NOT NULL),0)/100.0 balance FROM suppliers s ORDER BY name LIMIT 500`))
  register('suppliers:save', ['owner', 'admin'], (p) => {
    const values = [text(p.name, 'supplier name', 150), text(p.phone || '', 'phone', 40),
      text(p.email || '', 'email', 150), text(p.address || '', 'address', 300)]
    if (p.id) db.prepare('UPDATE suppliers SET name=?,phone=?,email=?,address=? WHERE id=?').run(...values, number(p.id, 'id', 1))
    else db.prepare('INSERT INTO suppliers(name,phone,email,address,created_at) VALUES (?,?,?,?,?)').run(...values, now())
    return true
  })
  register('purchases:list', ['owner', 'admin'], () => rows(`SELECT p.*,s.name supplier,
    (SELECT COUNT(*) FROM purchase_items i WHERE i.purchase_id=p.id) lines
    FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.id DESC LIMIT 500`))
  register('purchases:create', ['owner', 'admin'], (purchase) => {
    if (!Array.isArray(purchase.items) || purchase.items.length === 0 || purchase.items.length > 200) {
      throw new Error('Add at least one product to the purchase')
    }
    const supplierId = number(purchase.supplierId, 'supplier id', 1)
    const reference = `PUR-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    return db.transaction(() => {
      let total = 0
      const items = purchase.items.map(item => {
        const productId = number(item.productId, 'product id', 1)
        const quantity = Math.floor(number(item.quantity, 'quantity', 1))
        const unitCost = minor(item.unitCost, 'unit cost')
        const product = one('SELECT id,name FROM products WHERE id=? AND archived=0', productId)
        if (!product) throw new Error('A selected product is no longer available')
        total += quantity * unitCost
        return { product, quantity, unitCost }
      })
      const paid = purchase.paid === undefined ? total : minor(purchase.paid, 'paid amount')
      if (paid > total) throw new Error('Payment exceeds the purchase total')
      const result = db.prepare('INSERT INTO purchases(reference,supplier_id,total,created_at,paid_minor) VALUES (?,?,?,?,?)')
        .run(reference, supplierId, total/100, now(), paid)
      if (paid) db.prepare('INSERT INTO supplier_payments(purchase_id,amount_minor,method,created_at) VALUES (?,?,?,?)')
        .run(result.lastInsertRowid, paid, paymentMethod(purchase.method || 'Cash'), now())
      for (const item of items) {
        db.prepare('INSERT INTO purchase_items(purchase_id,product_id,quantity,unit_cost) VALUES (?,?,?,?)')
          .run(result.lastInsertRowid, item.product.id, item.quantity, item.unitCost/100)
        db.prepare('UPDATE products SET quantity=quantity+?,buying_price=?,updated_at=? WHERE id=?')
          .run(item.quantity, item.unitCost/100, now(), item.product.id)
        db.prepare(`INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at)
          VALUES (?,?,'Purchase received',?,?)`).run(item.product.id, item.quantity, reference, now())
      }
      audit('Purchase received', `${reference}; total ${(total/100).toFixed(2)}`)
      return { reference, total: total/100 }
    })()
  })

  register('sales:list', ['owner', 'admin', 'cashier'], ({ search = '', from = '', to = '' }) => {
    const term = '%' + text(search, 'search', 100) + '%'
    return rows(`SELECT s.*,c.name customer FROM sales s LEFT JOIN customers c ON c.id=s.customer_id
      WHERE (s.invoice_no LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)
      AND (?='' OR date(s.created_at,'+5 hours','+30 minutes')>=date(?))
      AND (?='' OR date(s.created_at,'+5 hours','+30 minutes')<=date(?)) ORDER BY s.id DESC LIMIT 500`, term, term, term, from, from, to, to)
  })
  // POS sales honour a counter-entered unit price per line (the cashier may
  // type the agreed price at the till); omitted prices fall back to the
  // product's selling price and every override is written to the audit log.
  register('sales:create', ['owner', 'admin', 'cashier'], sale => db.transaction(() => createSale(sale, true))())
  register('expenses:list', ['owner', 'admin'], () => rows('SELECT * FROM expenses ORDER BY id DESC LIMIT 500'))
  register('expenses:save', ['owner', 'admin'], ({ category, description, amount, paymentMethod: method }) => {
    db.prepare('INSERT INTO expenses(category,description,amount,payment_method,created_at) VALUES (?,?,?,?,?)')
      .run(text(category, 'category', 80), text(description, 'description', 250), minor(amount)/100,
        paymentMethod(method || 'Cash'), now())
    audit('Expense recorded', `${category}: ${amount}`)
    return true
  })
  register('settings:get', ['owner'], () => Object.fromEntries(rows('SELECT key,value FROM settings').map(item => [item.key, item.value])))
  register('settings:save', ['owner'], ({ values }) => {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid settings')
    const save = db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    const tx = db.transaction(() => Object.entries(values).forEach(([key, value]) =>
      save.run(text(key, 'setting key', 60), text(String(value), 'setting value', 1000))))
    tx()
    audit('Settings updated', 'Business settings')
    return true
  })
  register('hardware:get', ['owner', 'admin', 'cashier'], () => hardwareSettings())
  register('hardware:set', ['owner', 'admin'], ({ values }) => {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid hardware settings')
    const allowed = Object.fromEntries(Object.entries(values).filter(([key]) => HARDWARE_SETTING_KEYS.includes(key))
      .map(([key, value]) => [key, text(String(value ?? ''), 'hardware setting', 200)]))
    if (allowed.receiptSize && !['58mm', '80mm'].includes(allowed.receiptSize)) throw new Error('Select a 58mm or 80mm receipt width')
    for (const toggle of ['scannerEnabled', 'autoPrintReceipt', 'customerDisplayEnabled', 'customerDisplayFullscreen']) {
      if (allowed[toggle] !== undefined) allowed[toggle] = allowed[toggle] === '1' ? '1' : '0'
    }
    const save = db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    db.transaction(() => Object.entries(allowed).forEach(([key, value]) => save.run(key, value)))()
    audit('Hardware settings updated', Object.keys(allowed).join(', ') || 'No changes')
    if (allowed.customerDisplayEnabled === '1') createCustomerDisplayWindow()
    if (allowed.customerDisplayEnabled === '0') closeCustomerDisplayWindow()
    if (allowed.customerDisplayId !== undefined && customerDisplayWindow) {
      closeCustomerDisplayWindow()
      if (settingValue('customerDisplayEnabled') === '1') createCustomerDisplayWindow()
    }
    if (allowed.customerDisplayFullscreen !== undefined && customerDisplayWindow) {
      try { customerDisplayWindow.setFullscreen?.(allowed.customerDisplayFullscreen === '1') } catch { /* noop */ }
    }
    return hardwareSettings()
  })
  register('displays:list', ['owner', 'admin', 'cashier'], () => listDisplays())
  register('printers:list', ['owner', 'admin', 'cashier'], async () => {
    try {
      const printers = await (mainWindow?.webContents?.getPrintersAsync?.() || [])
      return (Array.isArray(printers) ? printers : []).map(printer => ({
        name: printer.name, displayName: printer.displayName || printer.name,
        description: printer.description || '', isDefault: Boolean(printer.isDefault), status: printer.status ?? null
      }))
    } catch { return [] }
  })
  register('customerDisplay:update', ['owner', 'admin', 'cashier'], payload => {
    forwardCustomerDisplayState(sanitizeCustomerDisplayState(payload || {}))
    return true
  })
  register('customerDisplay:state', ['owner', 'admin', 'cashier', 'technician'], () =>
    lastCustomerDisplayState || sanitizeCustomerDisplayState({ mode: 'welcome' }))
  register('customerDisplay:open', ['owner', 'admin'], () => {
    createCustomerDisplayWindow()
    return { open: true }
  })
  register('customerDisplay:close', ['owner', 'admin'], () => {
    closeCustomerDisplayWindow()
    return { open: false }
  })
  register('customerDisplay:status', ['owner', 'admin', 'cashier'], () => ({
    open: Boolean(customerDisplayWindow && !customerDisplayWindow.isDestroyed?.()),
    displays: listDisplays(),
    mode: lastCustomerDisplayState?.mode || 'welcome',
    lastUpdatedAt: lastCustomerDisplayAt
  }))
  register('stock:movements', ['owner', 'admin'], ({ productId }) =>
    rows(`SELECT * FROM stock_movements WHERE product_id=? ORDER BY id DESC LIMIT 100`, number(productId, 'product id', 1)))
  register('audit:list', ['owner'], () => rows(`SELECT a.*,u.name user FROM activity_log a LEFT JOIN users u ON u.id=a.user_id
    ORDER BY a.id DESC LIMIT 200`))
  registerExtensions({ register, auth, getDb: () => db, getUser: () => activeUser, app, dialog, shell, safeStorage, audit, now, text, number, rows, one, availableStock, reservedStock, canManage, imageData, createSale })
}

const settingValue = key => { try { return one("SELECT value FROM settings WHERE key=?", key)?.value || '' } catch { return '' } }
function hardwareSettings() {
  return Object.fromEntries(HARDWARE_SETTING_KEYS.map(key => [key, settingValue(key)]))
}
function sanitizeCustomerDisplayState(payload = {}) {
  const moneyValue = value => { const parsed = Number(value); return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0 }
  const textValue = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 100).map(item => ({
    name: textValue(item?.name, 90) || 'Item',
    quantity: Math.max(0, Math.min(100000, Number(item?.quantity) || 0)),
    unitPrice: moneyValue(item?.unitPrice)
  })) : []
  return {
    mode: ['welcome', 'checkout', 'complete'].includes(payload.mode) ? payload.mode : 'welcome',
    branding: {
      name: textValue(payload.branding?.name, 80) || 'Bishop Technologies',
      tagline: textValue(payload.branding?.tagline, 120),
      phone: textValue(payload.branding?.phone, 40)
    },
    items,
    subtotal: moneyValue(payload.subtotal),
    discount: moneyValue(payload.discount),
    serviceCharge: moneyValue(payload.serviceCharge),
    total: moneyValue(payload.total),
    paymentMethod: textValue(payload.paymentMethod, 30),
    paidAmount: moneyValue(payload.paidAmount),
    change: moneyValue(payload.change),
    invoiceNo: textValue(payload.invoiceNo, 40)
  }
}
function listDisplays() {
  try {
    return (screen?.getAllDisplays?.() || []).map(display => ({
      id: String(display.id), label: display.label || ('Display ' + display.id),
      isPrimary: Boolean(display.isPrimary), width: display.workArea?.width || display.bounds?.width || 0,
      height: display.workArea?.height || display.bounds?.height || 0
    }))
  } catch { return [] }
}
function pickCustomerDisplayTarget() {
  const displays = screen?.getAllDisplays?.() || []
  if (!displays.length) return null
  const savedId = settingValue('customerDisplayId')
  return displays.find(display => String(display.id) === savedId) || displays.find(display => !display.isPrimary) || displays[0]
}
function loadCustomerDisplayRenderer(win) {
  if (!app.isPackaged && process.env.BISHOP_USE_DIST !== '1') win.loadURL('http://127.0.0.1:5173/#customer-display')
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: 'customer-display' })
}
function forwardCustomerDisplayState(state) {
  lastCustomerDisplayState = state
  lastCustomerDisplayAt = now()
  try { customerDisplayWindow?.webContents.send?.('customer-display:update', state) } catch { /* display may be closing */ }
}
function createCustomerDisplayWindow() {
  if (customerDisplayWindow && !customerDisplayWindow.isDestroyed?.()) {
    try { customerDisplayWindow.focus?.() } catch { /* noop */ }
    return customerDisplayWindow
  }
  const target = pickCustomerDisplayTarget()
  const bounds = target?.workArea || target?.bounds || { x: 0, y: 0, width: 1280, height: 800 }
  const fullscreen = settingValue('customerDisplayFullscreen') === '1'
  const win = new BrowserWindow({
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    fullscreen, frame: !fullscreen, title: 'Bishop Technologies — Customer Display',
    backgroundColor: '#081736', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'dist', 'bishop.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  customerDisplayWindow = win
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => { const allowed = url === rendererUrl() || url.startsWith(rendererUrl() + '#'); if (!allowed) event.preventDefault() })
  win.webContents.on?.('did-finish-load', () => { if (lastCustomerDisplayState) forwardCustomerDisplayState(lastCustomerDisplayState) })
  win.on?.('closed', () => { if (customerDisplayWindow === win) customerDisplayWindow = null })
  loadCustomerDisplayRenderer(win)
  if (fullscreen) { try { win.setBounds?.(bounds) } catch { /* noop */ } }
  return win
}
function closeCustomerDisplayWindow() {
  const win = customerDisplayWindow
  customerDisplayWindow = null
  try { win?.close?.() } catch { /* noop */ }
}

function rendererUrl() {
  return app.isPackaged || process.env.BISHOP_USE_DIST === '1'
    ? require('node:url').pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href
    : 'http://127.0.0.1:5173/'
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 360, minHeight: 520,
    backgroundColor: '#f8fafc',
    icon: path.join(__dirname, '..', 'dist', 'bishop.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  mainWindow = win
  win.webContents.on('will-prevent-unload', event => {
    const result = dialog.showMessageBoxSync(win, {
      type: 'warning', title: 'Unsaved changes', message: 'Close BISHOP POS and discard unsaved changes?',
      buttons: ['Keep working', 'Discard changes'], defaultId: 0, cancelId: 0
    })
    if (result === 1) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on?.('closed', () => {
    if (mainWindow !== win) return
    mainWindow = null
    if (db?.open) auth.lock()
  })
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = url === rendererUrl()
    if (!allowed) event.preventDefault()
  })
  if (!app.isPackaged && process.env.BISHOP_USE_DIST !== '1') win.loadURL('http://127.0.0.1:5173')
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

if (process.argv.includes('--bishop-demo')) {
  const profile = process.env.BISHOP_TEST_PROFILE || path.join(app.getPath('appData'), 'bishop-pos-demo')
  if (path.resolve(profile).toLowerCase() === path.resolve(app.getPath('userData')).toLowerCase()) {
    throw new Error('The demo profile must be separate from the live workspace')
  }
  fs.mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
} else if (process.env.BISHOP_TEST_PROFILE && !app.isPackaged) app.setPath('userData', process.env.BISHOP_TEST_PROFILE)
else if (app.setPath && app.isPackaged) {
  const original = app.getPath('userData')
  const development = path.join(app.getPath('appData'), 'bishop-pos')
  if (!fs.existsSync(path.join(original, 'bishop-pos.sqlite')) && fs.existsSync(path.join(development, 'bishop-pos.sqlite'))) {
    app.setPath('userData', development)
  }
}
const singleInstance = app.requestSingleInstanceLock?.() ?? true
if (!singleInstance) app.quit()
else app.whenReady().then(async () => {
  auth = createAuth({ app, safeStorage, getDb: () => db, getUser: () => activeUser,
    setUser: user => { activeUser = user }, audit, now,
    onLock: challenge => {
      mainWindow?.webContents.send?.('auth:locked', challenge)
      try {
        forwardCustomerDisplayState(sanitizeCustomerDisplayState({
          mode: 'welcome',
          branding: { name: settingValue('businessName'), tagline: settingValue('businessTagline'), phone: settingValue('phone') }
        }))
      } catch { /* customer display is optional */ }
    },
    onPasswordRequired: () => mainWindow?.webContents.send?.('auth:password-required') })
  platform = createPlatform({ app, dialog, getDb: () => db, getUser: () => activeUser,
    auth, audit, now, getSql: () => SQL, initialize: initializeDatabase })
  await initializeDatabase()
  // One-time PIN assignment paired with BISHOP_RESET_OWNER_PASSWORD (see the
  // reset block in initializeDatabase): sets the owner's security PIN so the
  // sign-in screen's PIN entry works on this terminal. Unset after one launch.
  const resetOwnerPin = process.env.BISHOP_RESET_OWNER_PIN
  if (resetOwnerPin) {
    delete process.env.BISHOP_RESET_OWNER_PIN
    try {
      if (!/^(?:\d{4}|\d{6})$/.test(resetOwnerPin)) throw new Error('PIN must be 4 or 6 digits')
      const owner = one("SELECT id, username FROM users WHERE role='owner' ORDER BY id LIMIT 1")
      if (owner) {
        db.transaction(() => {
          db.prepare('UPDATE users SET pin_hash=?, pin_length=? WHERE id=?').run(auth.hashPin(resetOwnerPin), resetOwnerPin.length, owner.id)
          db.prepare('DELETE FROM auth_limits WHERE scope=?').run('pin-login')
          db.prepare('DELETE FROM auth_limits WHERE scope=?').run('pin:' + owner.id)
        })()
        console.log(`Owner PIN set for ${String(owner.username).toLowerCase()} — use "Use PIN instead" on the sign-in screen, then unset BISHOP_RESET_OWNER_PIN.`)
      }
    } catch (error) { console.warn('Owner PIN reset skipped:', error.message) }
  }
  auth.restoreDevice()
  try { platform.dailyBackup() } catch (error) { console.error('Daily backup failed', error.message) }
  backupTimer = setInterval(() => {
    try { platform.dailyBackup() } catch (error) { console.error('Daily backup failed', error.message) }
  }, 30_000)
  backupTimer.unref()
  lockTimer = setInterval(auth.lockIfIdle, 1_000)
  lockTimer.unref()
  powerMonitor?.on('lock-screen', () => auth.lock())
  powerMonitor?.on('suspend', () => auth.lock())
  registerIpc()
  createWindow()
  screen?.on?.('display-added', () => { if (settingValue('customerDisplayEnabled') === '1') createCustomerDisplayWindow() })
  screen?.on?.('display-removed', () => {
    if (!customerDisplayWindow) return
    const target = pickCustomerDisplayTarget()
    if (target) { try { customerDisplayWindow.setBounds?.(target.workArea || target.bounds) } catch { /* noop */ } }
  })
  if (settingValue('customerDisplayEnabled') === '1') createCustomerDisplayWindow()
  app.on('activate', () => { if (!mainWindow) createWindow() })
}).catch(error => {
  dialog.showErrorBox('BISHOP POS failed to start', error instanceof Error ? error.message : String(error))
  app.quit()
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('second-instance', () => { mainWindow?.restore(); mainWindow?.focus() })
app.on('before-quit', () => { clearInterval(backupTimer); clearInterval(lockTimer); if (db?.open) db.close() })
