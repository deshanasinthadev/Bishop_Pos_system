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
  const app = {
    whenReady: () => Promise.resolve(),
    getPath: () => dataDir,
    on: (name, callback) => appEvents.set(name, callback),
    quit: () => {},
    isPackaged: true
  }
  class BrowserWindow {
    constructor() {
      this.webContents = { setWindowOpenHandler() {}, on() {} }
    }
    loadFile() {}
    loadURL() {}
    static getAllWindows() { return [] }
  }
  const electron = {
    app,
    BrowserWindow,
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

    const clientId = await invoke('software:clientSave', { name: 'Acme Client', organization: 'Acme', email: 'ops@example.test', phone: '0771234567' })
    const project = await invoke('software:projectSave', { clientId, title: 'Inventory portal', requirements: 'Private client notes remain local', quotation: 1000, deposit: 100, dueOn: day })
    assert.match(project.project_no, /^SW-/)
    assert.equal(project.balance_minor, 100000)
    await invoke('software:milestoneSave', { projectId: project.id, title: 'Discovery', status: 'Done', dueOn: day })
    await invoke('software:taskSave', { projectId: project.id, title: 'Build product catalogue', assignedTo: 'Developer', priority: 'High' })
    const invoice = await invoke('software:invoice', { projectId: project.id, total: 1000, description: 'Initial delivery' })
    assert.equal(invoice.total, 1000)
    await invoke('software:payment', { projectId: project.id, amount: 250, kind: 'Deposit', method: 'Bank transfer', invoiceId: invoice.id })
    await invoke('software:approval', { projectId: project.id, decision: 'Approved', note: 'Scope approved' })
    const projectDetail = await invoke('software:detail', { id: project.id })
    assert.equal(projectDetail.status, 'Approved')
    assert.equal(projectDetail.milestones.length, 1)
    assert.equal(projectDetail.tasks.length, 1)
    assert.equal(projectDetail.payments[0].amount_minor, 25000)
    assert.equal(projectDetail.payments[0].kind, 'Deposit')
    assert.equal(projectDetail.balance_minor, 75000)
    assert.ok((await invoke('software:list')).outbox.some(row => row.state === 'pending'))
    await assert.rejects(() => invoke('software:payment', { projectId: project.id, amount: 800, method: 'Cash' }), /exceeds/)
    assert.equal((await invoke('software:detail', { id: project.id })).payments.length, 1)

    appEvents.get('before-quit')()
    const databasePath = path.join(dataDir, 'bishop-pos.sqlite')
    const legacy = new SQL.Database(new Uint8Array(fs.readFileSync(databasePath)))
    for (const table of ['software_approvals','software_payments','software_invoices','software_tasks','software_milestones','software_projects','software_clients','website_outbox']) legacy.run(`DROP TABLE ${table}`)
    legacy.run('PRAGMA user_version=7')
    fs.writeFileSync(databasePath, Buffer.from(legacy.export()))
    legacy.close()
    delete require.cache[require.resolve('../electron/main.cjs')]
    require('../electron/main.cjs')
    await new Promise(resolve => setImmediate(resolve))
    await invoke('auth:login', { username: 'owner', password: 'secure-password-01' })
    const migrated = new SQL.Database(new Uint8Array(fs.readFileSync(databasePath)))
    assert.equal(migrated.exec('PRAGMA user_version')[0].values[0][0], 8)
    assert.equal(migrated.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
    assert.equal(migrated.exec("SELECT COUNT(*) FROM products WHERE sku='CHG-001'")[0].values[0][0], 1)
    assert.equal(migrated.exec('SELECT COUNT(*) FROM software_projects')[0].values[0][0], 0)
    migrated.close()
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
