const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const initSqlJs = require('sql.js')
const { test } = require('node:test')

test('SQLite sale, stock, profit, role boundaries, repairs and backup', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bishop-pos-test-'))
  const SQL = await initSqlJs()
  const handlers = new Map()
  const appEvents = new Map()
  let backupPath = path.join(dataDir, 'backup.sqlite')
  let openPath = backupPath
  let printSucceeds = true
  const app = {
    whenReady: () => Promise.resolve(),
    getPath: () => dataDir,
    on: (name, callback) => appEvents.set(name, callback),
    quit: () => {},
    isPackaged: true
  }
  class BrowserWindow {
    constructor() {
      this.webContents = {
        setWindowOpenHandler() {}, on() {}, send() {},
        printToPDF: async () => Buffer.from('%PDF-fake-content-for-integration-tests'),
        print: (_options, callback) => printSucceeds ? callback(true) : callback(false, 'No printers available on the network'),
        getPrintersAsync: async () => [{ name: 'Test Printer', displayName: 'Test Printer', description: '', isDefault: true, status: 0 }]
      }
    }
    loadFile() {}
    loadURL() {}
    destroy() {}
    on() {}
    close() {}
    focus() {}
    isDestroyed() { return false }
    setBounds() {}
    setFullscreen() {}
    static getAllWindows() { return [] }
  }
  const electron = {
    app,
    BrowserWindow,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: value => Buffer.from(Buffer.from(String(value), 'utf8').reverse()),
      decryptString: value => Buffer.from(value).reverse().toString('utf8')
    },
    shell: { openExternal: async () => {} },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    dialog: {
      showSaveDialog: async () => ({ canceled: false, filePath: backupPath }),
      showOpenDialog: async () => ({ canceled: false, filePaths: [openPath] }),
      showMessageBox: async () => ({ response: 1 }),
      showErrorBox: (_title, message) => console.error(message)
    }
  }
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electron
    return originalLoad.call(this, request, parent, isMain)
  }
  t.after(() => {
    appEvents.get('before-quit')?.()
    Module._load = originalLoad
    fs.rmSync(dataDir, { recursive: true, force: true })
  })

  require('../electron/main.cjs')
  await new Promise(resolve => setImmediate(resolve))
  const invoke = async (channel, payload = {}) => handlers.get(channel)({}, payload)

  const owner = await invoke('auth:setup', { name: 'Owner', username: 'owner', password: 'secure-password-01' })
  assert.equal(owner.role, 'owner')
  await invoke('products:save', {
    name: 'USB-C charger', sku: 'CHG-001', category: 'Mobile',
    buyingPrice: 50, sellingPrice: 100, quantity: 4, minQuantity: 3
  })
  await invoke('customers:save', { name: 'Test customer', phone: '0771234567' })

  await assert.rejects(() => invoke('sales:create', {
    items: [{ productId: 1, quantity: 5 }],
    payments: [{ method: 'Cash', amount: 500 }]
  }), /Insufficient stock/)
  await assert.rejects(() => invoke('sales:create', {
    items: [{ productId: 1, quantity: 1 }],
    payments: [{ method: 'Credit', amount: 0 }]
  }), /Select a customer/)
  assert.equal((await invoke('products:list', { search: '', category: '' }))[0].quantity, 4)
  assert.equal((await invoke('sales:list', { search: '' })).length, 0)

  const sale = await invoke('sales:create', {
    customerId: 1,
    discount: 5,
    serviceCharge: 2,
    items: [{ productId: 1, quantity: 2, discount: 10 }],
    payments: [{ method: 'Cash', amount: 40 }, { method: 'Card', amount: 60 }]
  })
  assert.equal(sale.total, 187)
  assert.equal(sale.paid, 100)
  assert.equal(sale.balance, 87)
  assert.equal((await invoke('products:list', { search: '', category: '' }))[0].quantity, 2)

  await invoke('expenses:save', { category: 'Other', description: 'Courier', amount: 20 })
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
  const summary = await invoke('dashboard:summary', { from: day, to: day })
  assert.equal(summary.revenue, 187)
  assert.equal(summary.grossProfit, 87)
  assert.equal(summary.operatingProfit, 67)
  assert.equal(summary.low_stock, 1)

  await invoke('suppliers:save', { name: 'Local Distributor', phone: '0115550000' })
  const purchase = await invoke('purchases:create', {
    supplierId: 1, items: [{ productId: 1, quantity: 5, unitCost: 60 }]
  })
  assert.equal(purchase.total, 300)
  const stockedProduct = (await invoke('products:list', { search: '', category: '' }))[0]
  assert.equal(stockedProduct.quantity, 7)
  assert.equal(stockedProduct.buying_price, 60)

  assert.equal((await invoke('credits:list'))[0].balance, 87)
  assert.equal(await invoke('credits:receive', { saleId: sale.id, method: 'Cash', amount: 40 }), 47)
  await assert.rejects(() => invoke('credits:receive', { saleId: sale.id, method: 'Cash', amount: 100 }), /exceeds/)
  assert.equal((await invoke('credits:list'))[0].balance, 47)

  await invoke('users:create', { name: 'Cashier', username: 'cashier', role: 'cashier', password: 'another-secure-password' })
  await invoke('users:create', { name: 'Technician', username: 'tech', role: 'technician', password: 'another-secure-password' })

  await invoke('auth:logout')
  await invoke('auth:login', { username: 'cashier', password: 'another-secure-password' })
  const cashierProduct = (await invoke('products:list', { search: '', category: '' }))[0]
  assert.equal(cashierProduct.buying_price, null)
  const cashierSummary = await invoke('dashboard:summary', { from: day, to: day })
  assert.equal(cashierSummary.grossProfit, null)
  assert.equal(cashierSummary.stock_value, null)
  await assert.rejects(() => invoke('products:save', {
    name: 'Restricted', sku: 'NO-ACCESS', category: 'Other', buyingPrice: 1, sellingPrice: 2, quantity: 1
  }), /permission/)

  await invoke('auth:logout')
  await invoke('auth:login', { username: 'tech', password: 'another-secure-password' })
  const jobNo = await invoke('repairs:save', {
    deviceType: 'Laptop', brand: 'Bishop', model: 'Test', reportedFault: 'Does not start',
    status: 'Received', estimatedCost: 1000, advance: 200
  })
  assert.match(jobNo, /^REP-/)
  await assert.rejects(() => invoke('reports:summary', { from: day, to: day }), /permission/)
  const technicianSummary = await invoke('dashboard:summary', { from: day, to: day })
  assert.equal(technicianSummary.revenue, null)

  await invoke('auth:logout')
  await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
  assert.equal(await invoke('backup:create'), true)
  assert.equal(fs.existsSync(backupPath), true)
  const backup = new SQL.Database(new Uint8Array(fs.readFileSync(backupPath)))
  assert.equal(backup.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
  const backupProduct = backup.prepare('SELECT quantity FROM products WHERE sku=?')
  backupProduct.bind(['CHG-001'])
  assert.equal(backupProduct.step() && backupProduct.getAsObject().quantity, 7)
  backupProduct.free()
  backup.close()
  appEvents.get('before-quit')()
  const reopened = new SQL.Database(new Uint8Array(fs.readFileSync(path.join(dataDir, 'bishop-pos.sqlite'))))
  assert.equal(reopened.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
  const saleCount = reopened.exec('SELECT COUNT(*) AS count FROM sales')[0].values[0][0]
  assert.equal(saleCount, 1)
  reopened.close()

  await t.test('repair approval, stock allocation, payments and warranty history', async () => {
    delete require.cache[require.resolve('../electron/main.cjs')]
    require('../electron/main.cjs')
    await new Promise(resolve => setImmediate(resolve))
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
    await invoke('products:save', { name: 'USB-C charger', sku: 'CHG-001', category: 'Mobile', id: 1,
      buyingPrice: 60, sellingPrice: 100, quantity: 0, minQuantity: 3, warrantyMonths: 6 })
    assert.equal((await invoke('products:list'))[0].quantity, 7)
    const job = (await invoke('repairs:list'))[0]
    assert.equal(job.paid, 200)
    const edit = { id: job.id, customerId: 1, deviceType: 'Laptop', brand: job.brand, model: job.model, reportedFault: job.reported_fault,
      expectedDate: day, warrantyMonths: 3, labour: 150, estimatedCost: 1000, finalCost: 850, status: 'Quality Checking' }
    await invoke('repairs:save', edit)
    await assert.rejects(() => invoke('repairs:save', { ...edit, status: 'Ready for Collection' }), /Approve the current quality/)
    await invoke('repairs:part', { id: job.id, productId: 1, quantity: 7, action: 'Reserve' })
    await assert.rejects(() => invoke('sales:create', { items: [{ productId: 1, quantity: 1 }], payments: [{ method: 'Cash', amount: 100 }] }), /Insufficient stock/)
    assert.equal((await invoke('products:list'))[0].quantity, 0)
    const detail = await invoke('repairs:detail', { id: job.id })
    await invoke('repairs:part', { id: job.id, partId: detail.parts[0].id, action: 'Release' })
    await invoke('repairs:part', { id: job.id, productId: 1, quantity: 2, action: 'Reserve' })
    const reserved = (await invoke('repairs:detail', { id: job.id })).parts[0]
    await invoke('repairs:part', { id: job.id, partId: reserved.id, action: 'Consume' })
    await assert.rejects(() => invoke('repairs:part', { id: job.id, partId: reserved.id, action: 'Consume' }), /no longer available/)
    assert.equal((await invoke('products:list'))[0].on_hand, 5)
    const checklist = Object.fromEntries(detail.checklist.map(test => [test, 'Pass']))
    await assert.rejects(() => invoke('repairs:quality', { id: job.id, results: { ...checklist, 'Device powers on': 'Fail' }, approved: true }), /Resolve failed checks/)
    await invoke('repairs:quality', { id: job.id, results: checklist, approved: true })
    await invoke('repairs:save', { ...edit, status: 'Ready for Collection' })
    await assert.rejects(() => invoke('repairs:save', { ...edit, status: 'Delivered' }), /remaining balance/)
    const repairPayment = { id: job.id, kind: 'Payment', amount: 650, method: 'Card', requestKey: 'test-payment-idempotency' }
    const firstPayment = await invoke('repairs:payment', repairPayment)
    assert.equal(await invoke('repairs:payment', repairPayment), firstPayment)
    assert.equal((await invoke('reports:summary', { from: day, to: day })).repairIncome, 0)
    await invoke('repairs:save', { ...edit, status: 'Delivered' })
    const report = await invoke('reports:summary', { from: day, to: day })
    assert.equal(report.repairIncome, 850)
    assert.equal(report.repairProfit, 730)
    assert.equal(report.revenue, 1037)
    const warranties = await invoke('warranties:list')
    assert.deepEqual(warranties.map(warranty => warranty.kind).sort(), ['Repair', 'Spare part'])
    await invoke('warranties:claim', { id: warranties[0].id, notes: 'Charger intermittent', replacement: 'Inspection requested', createJob: true })
    assert.equal((await invoke('warranties:detail', { id: warranties[0].id })).claims.length, 1)
  })

  await t.test('quotations, idempotent checkout, returns, budget and cash', async () => {
    const quote = { customerId: 1, expiresOn: day, discount: '0.10',
      lines: [{ kind: 'Product', productId: 1, quantity: 1, unitPrice: '99.99' }] }
    const id = await invoke('quotes:save', quote)
    await invoke('quotes:save', { ...quote, id, discount: '1.20' })
    const detail = await invoke('quotes:detail', { id })
    assert.equal(detail.revisions.length, 2)
    assert.equal(detail.revisions[0].total_minor, 9879)
    assert.equal(detail.revisions[1].total_minor, 9989)
    await assert.rejects(() => invoke('quotes:convert', { id, target: 'Invoice' }), /Approve the quotation/)
    await invoke('quotes:status', { id, status: 'Approved' })
    const converted = await invoke('quotes:convert', { id, target: 'Invoice' })
    assert.equal((await invoke('quotes:convert', { id, target: 'Invoice' })).saleId, converted.saleId)
    const invoice = await invoke('sales:detail', { id: converted.saleId })
    assert.equal(invoice.netTotal, 98.79)
    const draft = { checkoutKey: 'test-checkout-key', items: [{ productId: 1, quantity: 1 }], payments: [{ method: 'Cash', amount: 100 }] }
    await invoke('cash:open', { amount: 1000 })
    const posted = await invoke('sales:create', draft)
    assert.equal((await invoke('sales:create', draft)).id, posted.id)
    assert.equal((await invoke('cash:state')).open.expected_minor, 110000)
    const saleDetail = await invoke('sales:detail', { id: posted.id })
    const result = await invoke('sales:return', { id: posted.id, lineId: saleDetail.items[0].id, quantity: 1, method: 'Cash', reason: 'Customer return' })
    assert.equal(result.refund, 100)
    await assert.rejects(() => invoke('sales:return', { id: posted.id, lineId: saleDetail.items[0].id, quantity: 1, method: 'Cash', reason: 'Duplicate' }), /exceeds/)
    const closed = await invoke('cash:close', { amount: 1000 })
    assert.equal(closed.history[0].expected_minor, 100000)
    const restock = await invoke('restock:recommend', { budget: 50 })
    assert.equal(restock.remaining, 50)
    assert.equal(restock.recommendations.length, 0)
    await invoke('products:adjust', { id: 1, delta: -4, reason: 'Damaged stock' })
    const after = await invoke('restock:recommend', { budget: 100 })
    assert.equal(after.recommendations[0].recommend, 1)
    assert.equal(after.remaining, 40)
    assert.ok((await invoke('search:global', { query: 'charger' })).some(match => match.kind === 'Product'))
    assert.match(await invoke('assistant:ask', { question: 'Which products are selling fastest?' }), /charger/i)
  })

  await t.test('smart warranty checkout, lookup, profile and audit', async () => {
    const { warrantyExpiry } = require('../electron/operations.cjs')
    await invoke('purchases:create', { supplierId: 1, items: [{ productId: 1, quantity: 10, unitCost: 60 }] })
    await invoke('products:save', { id: 1, name: 'USB-C charger', sku: 'CHG-001', category: 'Mobile',
      buyingPrice: 60, sellingPrice: 100, quantity: 0, minQuantity: 3, warrantyMonths: 12, warrantyDays: 0, warrantyType: 'Parts & Labour' })
    await assert.rejects(() => invoke('customers:save', { name: 'Duplicate phone', phone: '+94 77 123 4567' }), /already exists/)
    const sale = await invoke('sales:create', { customerId: 1, checkoutKey: 'smart-warranty-sale',
      items: [{ productId: 1, quantity: 2, serialNumbers: ['SSD-001', 'SSD-002'], warrantyMonths: 3, warrantyDays: 7, warrantyType: 'Parts Only' }],
      payments: [{ method: 'Cash', amount: 200 }] })
    assert.equal(sale.warrantiesCreated, 2)
    assert.match(sale.warrantyCodes[0], /^WAR-\d{6}$/)
    const detail = await invoke('sales:detail', { id: sale.id })
    assert.equal(detail.warranties.length, 2)
    assert.deepEqual(detail.warranties.map(warranty => warranty.serial_number).sort(), ['SSD-001', 'SSD-002'])
    assert.equal(detail.warranties[0].ends_on, warrantyExpiry(day, 3, 7))
    assert.equal(detail.warranties[0].warranty_type, 'Parts Only')
    assert.deepEqual(detail.items[0].serial_numbers, ['SSD-001', 'SSD-002'])
    await assert.rejects(() => invoke('sales:create', { customerId: 1,
      items: [{ productId: 1, quantity: 1, serialNumbers: ['SSD-001'] }], payments: [{ method: 'Cash', amount: 100 }] }), /already .*registered/)
    await assert.rejects(() => invoke('sales:create', { customerId: 1,
      items: [{ productId: 1, quantity: 2, serialNumbers: ['SSD-ONLY-ONE'] }], payments: [{ method: 'Cash', amount: 200 }] }), /Enter 2 serial/)
    const bySerial = await invoke('warranties:list', { search: 'SSD-002' })
    assert.equal(bySerial.length, 1)
    assert.equal(bySerial[0].status, 'Active')
    const byPhone = await invoke('warranties:list', { search: '0771234567' })
    assert.ok(byPhone.length >= 2)
    const byCode = await invoke('warranties:list', { search: sale.warrantyCodes[0] })
    assert.equal(byCode.length, 1)
    const heldId = await invoke('sales:hold', { label: 'Warranty held bill', payload: { customerId: 1, discount: 0, serviceCharge: 0,
      cart: [{ id: 1, quantity: 1, discount: 0, serialNumbers: ['HELD-001'], warrantyMonths: 6 }] } })
    const resumed = await invoke('sales:resume', { id: heldId })
    assert.deepEqual(resumed.cart[0].serialNumbers, ['HELD-001'])
    assert.equal(resumed.cart[0].warrantyMonths, 6)
    await invoke('sales:discardHold', { id: heldId })
    const warrantyId = bySerial[0].id
    const updated = await invoke('warranties:update', { id: warrantyId, serialNumber: 'SSD-002-A',
      startsOn: bySerial[0].starts_on, endsOn: bySerial[0].ends_on, warrantyType: 'Parts Only',
      terms: 'Updated test terms', status: 'Active', reason: 'Serial label corrected' })
    assert.equal(updated.serial_number, 'SSD-002-A')
    assert.ok(updated.auditLogs.length >= 2)
    const profile = await invoke('customers:profile', { id: 1 })
    assert.ok(profile.summary.purchases >= 1)
    assert.ok(profile.invoices.some(invoice => invoice.id === sale.id))
    assert.ok(profile.items.some(item => item.serial_numbers?.includes('SSD-001')))
    assert.ok(profile.warranties.some(warranty => warranty.serial_number === 'SSD-002-A'))
    const warrantySummary = await invoke('warranties:summary')
    assert.ok(warrantySummary.active >= 2)
    const dashboard = await invoke('dashboard:summary', { from: day, to: day })
    assert.ok(dashboard.warranties.active >= 2)
    assert.ok(Array.isArray(dashboard.expiringWarranties))
  })

  await t.test('counter-entered unit price is honoured and audit-logged', async () => {
    await invoke('products:save', { name: 'Zebra Counter Widget', sku: 'CTR-001', category: 'Mobile',
      buyingPrice: 800, sellingPrice: 1000, quantity: 10, minQuantity: 1 })
    const priced = (await invoke('products:list', { search: 'CTR-001' })).find(product => product.sku === 'CTR-001')
    const sale = await invoke('sales:create', { customerId: 1, checkoutKey: 'counter-price-sale',
      items: [{ productId: priced.id, quantity: 2, unitPrice: 750 }], payments: [{ method: 'Cash', amount: 1500 }] })
    assert.equal(sale.total, 1500)
    const detail = await invoke('sales:detail', { id: sale.id })
    assert.equal(detail.items[0].unit_price, 750)
    const failuresIgnored = await invoke('sales:create', { customerId: 1, checkoutKey: 'catalog-price-sale',
      items: [{ productId: priced.id, quantity: 1 }], payments: [{ method: 'Cash', amount: 1000 }] })
    assert.equal(failuresIgnored.total, 1000) // no unitPrice -> catalogue price still applies
    const log = await invoke('audit:list')
    assert.ok(log.some(entry => String(entry.details || '').includes('counter prices')))
  })

  await t.test('admin permissions, Excel round-trip and validated restore', async () => {
    await invoke('users:create', { name: 'Shop Admin', username: 'admin', role: 'admin', password: 'admin-secure-password' })
    await invoke('auth:logout')
    assert.equal((await invoke('auth:login', { username: 'admin', password: 'admin-secure-password' })).role, 'admin')
    assert.equal((await invoke('products:list'))[0].buying_price, 60)
    await assert.rejects(() => invoke('backup:restore'), /permission/)
    backupPath = path.join(dataDir, 'stock.xlsx')
    assert.equal(await invoke('spreadsheet:export', { kind: 'inventory' }), true)
    const { readSheet } = require('read-excel-file/node')
    assert.ok((await readSheet(backupPath)).flat().includes('CHG-001'))
    const writeExcel = require('write-excel-file/node').default
    openPath = path.join(dataDir, 'import.xlsx')
    await writeExcel([
      ['name','sku','category','buyingPrice','sellingPrice','quantity'].map(value => ({ value })),
      ['Switch','SW-NEW','Other',125.52,210.31,5].map(value => ({ value })),
      ['Duplicate','CHG-001','Mobile',1,2,2].map(value => ({ value }))
    ]).toFile(openPath)
    const imported = await invoke('spreadsheet:import')
    assert.equal(imported.added, 1)
    assert.match(imported.skipped[0], /duplicate/)
    const importedProduct = (await invoke('products:list', { search: 'SW-NEW' }))[0]
    assert.equal(importedProduct.quantity, 5)
    assert.equal(importedProduct.selling_price, 210.31)
    await invoke('auth:logout')
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
    openPath = path.join(dataDir, 'invalid.sqlite')
    fs.writeFileSync(openPath, 'not sqlite')
    await assert.rejects(() => invoke('backup:restore'))
    assert.equal((await invoke('products:list', { search: 'SW-NEW' })).length, 1)
    openPath = path.join(dataDir, 'backup.sqlite')
    assert.equal(await invoke('backup:restore'), true)
    assert.equal((await invoke('auth:status')).user, null)
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
    assert.equal((await invoke('products:list', { search: 'SW-NEW' })).length, 0)
    assert.equal((await invoke('sales:list')).length, 1)
    assert.ok((await invoke('backup:list')).some(row => row.name.startsWith('before-restore-')))
  })

  await t.test('advanced repairs, external assignment, quotation gate and price imports', async () => {
    assert.equal((await invoke('auth:status')).user.username, 'owner')
    await invoke('customers:save', { name: 'Repair customer', phone: '0779998888', whatsappNumber: '0779998888' })
    const customer = (await invoke('customers:list', { search: '0779998888' }))[0]
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
    const jobNo = await invoke('repairs:save', {
      customerId: customer.id, deviceType: 'Laptop', brand: 'HP', model: 'Victory 15', serialNumber: 'HP-001',
      reportedFault: 'No power', reportedIssues: 'Sparks near hinge', diagnosis: 'Initial: suspected motherboard short',
      physicalDamage: true, liquidDamage: false, repairCategory: 'Motherboard Repair', priority: 'Urgent',
      devicePassword: 'pin1234', technician: 'Nimal', estimatedCost: 15000, expectedDate: '2099-01-01', warrantyMonths: 3,
      photos: [{ image: tinyPng, category: 'Received Condition', description: 'Hinge damage visible' }]
    })
    const created = (await invoke('repairs:list', { search: 'HP-001' }))[0]
    assert.equal(created.job_no, jobNo)
    assert.equal(created.priority, 'Urgent')
    assert.equal(created.physical_damage, 1)
    assert.equal(created.has_device_password, true)
    assert.equal(created.device_password_enc, undefined)
    assert.equal(created.photo_count, 1)
    let detail = await invoke('repairs:detail', { id: created.id })
    assert.equal(detail.photos[0].category, 'Received Condition')
    assert.equal(detail.photos[0].description, 'Hinge damage visible')
    assert.equal(await invoke('repairs:devicePassword', { id: created.id }), 'pin1234')
    await invoke('repairs:photoAdd', { repairId: created.id, photos: [{ image: tinyPng, category: 'Damage', description: 'Cracked hinge' }] })
    detail = await invoke('repairs:detail', { id: created.id })
    const damagePhoto = detail.photos.find(photo => photo.category === 'Damage')
    assert.ok(damagePhoto)
    await invoke('repairs:photoUpdate', { id: damagePhoto.id, description: 'Cracked hinge close-up' })
    detail = await invoke('repairs:detail', { id: created.id })
    assert.equal(detail.photos.find(photo => photo.id === damagePhoto.id).description, 'Cracked hinge close-up')
    await invoke('repairs:photoDelete', { id: damagePhoto.id })
    detail = await invoke('repairs:detail', { id: created.id })
    assert.equal(detail.photos.length, 1)

    const assignment = await invoke('repairs:assignmentSave', {
      repairId: created.id, technicianName: 'External Tech', centerName: 'City Repairs', phone: '0711111111',
      whatsappNumber: '0711111111', description: 'Board level diagnosis and repair', expectedDate: '2099-01-05', agreedCost: 8000
    })
    assert.equal(assignment.status, 'Assigned')
    assert.equal(assignment.agreed_cost, 8000)
    assert.equal(assignment.include_customer_contact, 0)
    let updated = await invoke('repairs:assignmentStatus', { id: assignment.id, status: 'Sent to Technician' })
    assert.equal(updated.status, 'Sent to Technician')
    assert.ok(updated.sent_at)
    updated = await invoke('repairs:assignmentStatus', { id: assignment.id, status: 'Quotation Received',
      diagnosis: 'Shorted charging IC', quotationNotes: 'Replace IC and board traces', requiredParts: 'Charging IC', finalCost: 9500 })
    assert.equal(updated.diagnosis, 'Shorted charging IC')
    assert.equal(updated.final_cost, 9500)
    updated = await invoke('repairs:assignmentStatus', { id: assignment.id, status: 'Completed', completedWork: 'IC replaced, device charging' })
    assert.equal(updated.status, 'Completed')
    assert.ok(updated.completed_at)
    detail = await invoke('repairs:detail', { id: created.id })
    assert.equal(detail.reported_fault, 'No power')
    assert.equal(detail.assignments.length, 1)
    assert.ok(detail.assignments[0].events.length >= 4)
    assert.ok(detail.events.some(event => String(event.description).includes('External technician')))

    const baseEdit = { id: created.id, customerId: customer.id, deviceType: 'Laptop', brand: 'HP', model: 'Victory 15',
      serialNumber: 'HP-001', reportedFault: 'No power', diagnosis: 'Initial: suspected motherboard short' }
    await invoke('repairs:save', { ...baseEdit, estimatedCost: 15000, status: 'Awaiting Quotation Approval' })
    await assert.rejects(() => invoke('repairs:save', { ...baseEdit, estimatedCost: 15000, status: 'Repairing' }), /customer approval/)
    const quoteId = await invoke('quotes:save', { customerId: customer.id, repairId: created.id, expiresOn: '2099-01-01',
      lines: [{ kind: 'Labour', description: 'Board repair', quantity: 1, unitPrice: 15000 }], discount: 0, estimatedDays: 4, warrantyMonths: 3 })
    await invoke('quotes:status', { id: quoteId, status: 'Approved' })
    const quote = await invoke('quotes:detail', { id: quoteId })
    assert.equal(quote.revision.estimated_days, 4)
    assert.equal(quote.revision.warranty_months, 3)
    await invoke('repairs:save', { ...baseEdit, estimatedCost: 15000, status: 'Repairing' })
    assert.equal((await invoke('repairs:detail', { id: created.id })).status, 'Repairing')

    const serviceId = await invoke('prices:serviceSave', { code: 'LAB-BOARD', name: 'Board level repair', category: 'Hardware',
      standardPrice: 15000, minPrice: 10000, maxPrice: 20000, durationMinutes: 120 })
    assert.ok(serviceId)
    await invoke('prices:serviceSave', { id: serviceId, code: 'LAB-BOARD', name: 'Board level repair', category: 'Hardware',
      standardPrice: 16000, minPrice: 10000, maxPrice: 20000, durationMinutes: 120 })
    assert.equal((await invoke('prices:services')).find(service => service.code === 'LAB-BOARD').standard_price_minor, 1600000)
    assert.ok((await invoke('prices:history', {})).some(row => row.entity_type === 'Repair Service' && row.new_minor === 1600000))

    const before = (await invoke('products:list', { search: '', category: '' })).find(product => product.id === 1)
    const priceCsv = path.join(dataDir, 'prices.csv')
    fs.writeFileSync(priceCsv, [
      'Product ID,SKU,Product Name,Buying Price,Selling Price,Wholesale Price',
      '1,CHG-001,USB-C charger,70,130,90',
      '99999,,Missing product,10,10,',
      '1,CHG-001,Duplicate row,70,140,90',
      ',NOPE,,abc,10,'
    ].join('\n'))
    openPath = priceCsv
    const preview = await invoke('prices:importPreview', { kind: 'products' })
    assert.equal(preview.summary.ready, 1)
    assert.ok(preview.summary.errors >= 3)
    assert.equal(preview.rows[0].old.selling_minor, Math.round(before.selling_price * 100))
    assert.equal(preview.rows[0].next.selling_minor, 13000)
    assert.equal((await invoke('products:list', { search: '', category: '' })).find(product => product.id === 1).selling_price, before.selling_price)
    const applied = await invoke('prices:importApply', { id: preview.batchId })
    assert.equal(applied.updated, 1)
    assert.equal((await invoke('products:list', { search: '', category: '' })).find(product => product.id === 1).selling_price, 130)
    await assert.rejects(() => invoke('prices:importApply', { id: preview.batchId }), /already been applied/)
    const batches = await invoke('prices:importBatches')
    assert.ok(batches.some(batch => batch.id === preview.batchId && batch.status === 'Applied'))
    assert.ok((await invoke('prices:history', {})).some(row => row.entity_type === 'Product' && row.field === 'selling_price' && row.new_minor === 13000))

    const serviceCsv = path.join(dataDir, 'services.csv')
    fs.writeFileSync(serviceCsv, [
      'Service Code,Service Name,Category,Standard Price,Min Price,Max Price,Duration (Minutes),Notes',
      'OS-INSTALL,OS Installation,Software,3500,2500,5000,60,'
    ].join('\n'))
    openPath = serviceCsv
    const servicePreview = await invoke('prices:importPreview', { kind: 'services' })
    assert.equal(servicePreview.summary.creates, 1)
    const serviceApplied = await invoke('prices:importApply', { id: servicePreview.batchId })
    assert.equal(serviceApplied.created, 1)
    assert.ok((await invoke('prices:services')).some(service => service.code === 'OS-INSTALL'))

    appEvents.get('before-quit')()
    const persisted = new SQL.Database(new Uint8Array(fs.readFileSync(path.join(dataDir, 'bishop-pos.sqlite'))))
    assert.equal(persisted.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
    assert.ok(persisted.exec('SELECT COUNT(*) FROM repair_assignments')[0].values[0][0] >= 1)
    assert.ok(persisted.exec('SELECT COUNT(*) FROM price_change_history')[0].values[0][0] >= 2)
    persisted.close()
    delete require.cache[require.resolve('../electron/main.cjs')]
    require('../electron/main.cjs')
    await new Promise(resolve => setImmediate(resolve))
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
  })

  await t.test('hardware settings, customer display sync and printer test handling', async () => {
    assert.equal((await invoke('auth:status')).user.username, 'owner')
    let hardware = await invoke('hardware:get')
    assert.equal(hardware.scannerEnabled, '')
    hardware = await invoke('hardware:set', { values: { scannerEnabled: '1', autoPrintReceipt: '1', receiptSize: '58mm',
      thermalPrinter: 'Test Printer 80', customerDisplayEnabled: '0', customerDisplayFullscreen: '1', customerDisplayId: '123', evilKey: 'x' } })
    assert.equal(hardware.receiptSize, '58mm')
    assert.equal(hardware.thermalPrinter, 'Test Printer 80')
    assert.equal(hardware.evilKey, undefined)
    await assert.rejects(() => invoke('hardware:set', { values: { receiptSize: 'A4' } }), /58mm or 80mm/)
    assert.deepEqual(await invoke('displays:list'), [])
    const printerList = await invoke('printers:list')
    assert.equal(printerList.length, 1)
    assert.equal(printerList[0].name, 'Test Printer')
    await invoke('customerDisplay:update', { mode: 'checkout', branding: { name: 'Bishop Technologies' },
      items: [{ name: 'USB-C charger', quantity: 2, unitPrice: 130, cost: 9999, buying_price: 1 }],
      subtotal: 260, discount: 10, total: 250, paymentMethod: 'Cash', paidAmount: 300, change: 50, invoiceNo: 'INV-TEST', secret: 'no' })
    const state = await invoke('customerDisplay:state')
    assert.equal(state.mode, 'checkout')
    assert.equal(state.items[0].name, 'USB-C charger')
    assert.equal(state.items[0].cost, undefined)
    assert.equal(state.secret, undefined)
    assert.equal(state.total, 250)
    assert.equal(state.change, 50)
    const opened = await invoke('customerDisplay:open')
    assert.equal(opened.open, true)
    const status = await invoke('customerDisplay:status')
    assert.equal(status.open, true)
    assert.equal(status.mode, 'checkout')
    const closed = await invoke('customerDisplay:close')
    assert.equal(closed.open, false)
    assert.equal(await invoke('documents:output', { kind: 'test-receipt', mode: 'thermal', silentPrint: true }), true)
    await invoke('hardware:set', { values: { autoPrintReceipt: '0', thermalPrinter: '', receiptSize: '80mm' } })
  })

  await t.test('whatsapp sharing, assignment pdf, price export, BOM import and lock privacy', async () => {
    assert.equal((await invoke('auth:status')).user.username, 'owner')
    const job = (await invoke('repairs:list', { search: 'HP-001' }))[0]
    assert.ok(job)
    const share = await invoke('repairs:whatsappShare', { repairId: job.id, template: 'Job Received', photoIds: [] })
    assert.ok(String(share.pdfPath).includes('Repair Job Cards'))
    assert.equal(fs.readFileSync(share.pdfPath).subarray(0, 4).toString(), '%PDF')
    let history = await invoke('repairs:shareHistory', { repairId: job.id })
    assert.ok(history.some(row => row.template === 'Job Received' && row.kind === 'customer'))
    const assignment = await invoke('repairs:assignmentSave', { repairId: job.id, technicianName: 'Share Tech',
      phone: '0712223333', whatsappNumber: '0712223333', agreedCost: 5000 })
    const sent = await invoke('repairs:assignmentShare', { assignmentId: assignment.id, photoIds: [] })
    assert.ok(sent.pdfPath)
    assert.equal(sent.includesCustomerContact, false)
    const detailAfterShare = await invoke('repairs:detail', { id: job.id })
    assert.equal(detailAfterShare.assignments.find(item => item.id === assignment.id).status, 'Sent to Technician')
    history = await invoke('repairs:shareHistory', { repairId: job.id })
    assert.ok(history.some(row => row.kind === 'technician' && row.assignment_id === assignment.id))
    assert.equal(await invoke('documents:output', { kind: 'repair-assignment', id: assignment.id, mode: 'pdf' }), true)
    assert.equal(await invoke('documents:output', { kind: 'invoice', id: 1, mode: 'pdf' }), true)
    assert.equal(await invoke('prices:export', { kind: 'products' }), true)
    assert.equal(await invoke('prices:export', { kind: 'services', template: true }), true)
    const bomCsv = path.join(dataDir, 'bom-prices.csv')
    fs.writeFileSync(bomCsv, '\ufeffProduct ID,SKU,Selling Price\n1,CHG-001,140\n')
    openPath = bomCsv
    const bomPreview = await invoke('prices:importPreview', { kind: 'products' })
    assert.equal(bomPreview.summary.ready, 1)
    assert.equal(bomPreview.summary.errors, 0)
    await invoke('customerDisplay:update', { mode: 'checkout', items: [{ name: 'X', quantity: 1, unitPrice: 10 }], total: 10 })
    assert.equal((await invoke('customerDisplay:state')).mode, 'checkout')
    await invoke('auth:lock')
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
    assert.equal((await invoke('customerDisplay:state')).mode, 'welcome')
  })

  await t.test('blank-price imports, legacy NULL prices and silent printer failure', async () => {
    const blankCsv = path.join(dataDir, 'blank-prices.csv')
    fs.writeFileSync(blankCsv, 'name,sku,category,buyingPrice,sellingPrice,quantity\nBlank Price Cable,BLANK-001,Mobile,,,10\n')
    openPath = blankCsv
    const imported = await invoke('spreadsheet:import')
    assert.equal(imported.added, 1)
    openPath = backupPath
    const blank = (await invoke('products:list', { search: 'BLANK-001', category: '' })).find(product => product.sku === 'BLANK-001')
    assert.ok(blank)
    assert.equal(blank.buying_price, 0)
    assert.equal(blank.selling_price, 0)
    await invoke('products:save', { id: blank.id, name: blank.name, sku: blank.sku, category: blank.category,
      buyingPrice: 0, sellingPrice: 50, quantity: 10, minQuantity: 3, warrantyMonths: 0 })
    const blankSale = await invoke('sales:create', {
      items: [{ productId: blank.id, quantity: 1 }],
      payments: [{ method: 'Cash', amount: 50 }]
    })
    assert.ok(blankSale.id)
    printSucceeds = false
    assert.equal(await invoke('documents:output', { kind: 'invoice', id: blankSale.id, mode: 'thermal', silentPrint: true }), false)
    assert.equal(await invoke('documents:output', { kind: 'test-receipt', mode: 'thermal', silentPrint: true }), false)
    printSucceeds = true
    assert.equal(await invoke('documents:output', { kind: 'invoice', id: blankSale.id, mode: 'thermal', silentPrint: true }), true)
    // Legacy databases can already contain NULL prices (imports with blank
    // cells on older builds), and a locally customized build may have bumped
    // the schema version past this build. Reopening must repair the NULLs,
    // tolerate the newer version, and sales must work.
    appEvents.get('before-quit')()
    const poisoned = new SQL.Database(new Uint8Array(fs.readFileSync(path.join(dataDir, 'bishop-pos.sqlite'))))
    const storedCost = poisoned.prepare('SELECT unit_cost FROM sale_items WHERE sale_id=?')
    storedCost.bind([blankSale.id])
    assert.equal(storedCost.step() && storedCost.getAsObject().unit_cost, 0)
    storedCost.free()
    poisoned.run("UPDATE products SET buying_price=NULL, selling_price=NULL WHERE sku='BLANK-001'")
    poisoned.run('PRAGMA user_version = 99')
    poisoned.run("UPDATE users SET username='OWNER' WHERE username='owner'")
    fs.writeFileSync(path.join(dataDir, 'bishop-pos.sqlite'), Buffer.from(poisoned.export()))
    poisoned.close()
    delete require.cache[require.resolve('../electron/main.cjs')]
    require('../electron/main.cjs')
    await new Promise(resolve => setImmediate(resolve))
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
    const repaired = (await invoke('products:list', { search: 'BLANK-001', category: '' })).find(product => product.sku === 'BLANK-001')
    assert.equal(repaired.buying_price, 0)
    assert.equal(repaired.selling_price, 0)
    await invoke('products:save', { id: repaired.id, name: repaired.name, sku: repaired.sku, category: repaired.category,
      buyingPrice: 0, sellingPrice: 50, quantity: 9, minQuantity: 3, warrantyMonths: 0 })
    const repairedSale = await invoke('sales:create', {
      items: [{ productId: repaired.id, quantity: 1 }],
      payments: [{ method: 'Cash', amount: 50 }]
    })
    assert.ok(repairedSale.id)
    // Lenient product save: fields omitted from the simplified form keep
    // their existing values on edit instead of being wiped.
    await invoke('products:save', { name: 'Preserve Me', sku: 'KEEP-001', category: 'Other', brand: 'Acme', model: 'X1',
      buyingPrice: 10, sellingPrice: 25, wholesalePrice: 20, quantity: 4, minQuantity: 2, warrantyMonths: 12, warrantyDays: 30 })
    const keptId = (await invoke('products:list', { search: 'KEEP-001', category: '' })).find(product => product.sku === 'KEEP-001').id
    await invoke('products:save', { id: keptId, name: 'Preserve Me', sku: 'KEEP-001', category: 'Other', buyingPrice: 10, sellingPrice: 30 })
    const kept = (await invoke('products:list', { search: 'KEEP-001', category: '' })).find(product => product.sku === 'KEEP-001')
    assert.equal(kept.brand, 'Acme')
    assert.equal(kept.model, 'X1')
    assert.equal(kept.wholesale_price, 20)
    assert.equal(kept.warranty_months, 12)
    assert.equal(kept.warranty_days, 30)
    assert.equal(kept.min_quantity, 2)
    assert.equal(kept.selling_price, 30)
  })

  await t.test('environment-driven owner password reset', async () => {
    const reopenWithReset = async (password, pin) => {
      appEvents.get('before-quit')()
      process.env.BISHOP_RESET_OWNER_PASSWORD = password
      if (pin) process.env.BISHOP_RESET_OWNER_PIN = pin
      delete require.cache[require.resolve('../electron/main.cjs')]
      require('../electron/main.cjs')
      await new Promise(resolve => setImmediate(resolve))
    }
    await reopenWithReset('Bishop12345', '0927')
    const resetUser = await invoke('auth:login', { username: 'owner', password: 'Bishop12345' })
    assert.equal(resetUser.role, 'owner')
    await invoke('auth:logout')
    assert.equal((await invoke('auth:status')).pinLoginAvailable, true)
    await assert.rejects(() => invoke('auth:pinLogin', { pin: '0000' }), /Incorrect PIN/)
    const pinUser = await invoke('auth:pinLogin', { pin: '0927' })
    assert.equal(pinUser.role, 'owner')
    await invoke('auth:logout')
    await reopenWithReset('secure-password-01')
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
  })

  await t.test('diagnostic edits, staff permissions and timed screen lock', async () => {
    const defaultRule = await invoke('diagnostics:run', { device: 'Laptop', fault: 'Charging problems' })
    assert.match(defaultRule.sequence, /compatible charger/)
    await invoke('diagnostics:save', { device: 'Laptop', fault: 'Charging problems', rule: { ...defaultRule, causes: 'Known charger fault' } })
    assert.equal((await invoke('diagnostics:run', { device: 'Laptop', fault: 'Charging problems' })).causes, 'Known charger fault')
    await invoke('auth:logout')
    await invoke('auth:login', { username: 'tech', password: 'another-secure-password' })
    await assert.rejects(() => invoke('diagnostics:save', { device: 'Laptop', fault: 'Charging problems', rule: defaultRule }), /permission/)
    assert.match(await invoke('assistant:ask', { question: 'What is my profit this month?' }), /does not have access/)
    const clock = Date.now
    const lockedAt = Date.now() + 16*60_000
    try {
      Date.now = () => lockedAt
      assert.equal((await invoke('auth:status')).user, null)
    } finally { Date.now = clock }
    for (let attempt = 0; attempt < 5; attempt++) {
      await assert.rejects(() => invoke('auth:login', { username: 'owner', password: 'wrong-password' }), /Incorrect/)
    }
    await assert.rejects(() => invoke('auth:login', { username: 'owner', password: 'secure-password-01' }), /Too many/)
  })
})
