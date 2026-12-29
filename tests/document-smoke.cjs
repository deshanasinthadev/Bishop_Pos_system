const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { spawn } = require('node:child_process')
const path = require('node:path')
const os = require('node:os')

if (!process.versions.electron) {
  fs.mkdtemp(path.join(os.tmpdir(), 'bishop-documents-')).then(async target => {
    try {
      const env = { ...process.env, BISHOP_DOCUMENT_TEST_DIR: target }
      delete env.ELECTRON_RUN_AS_NODE
      await fs.writeFile(path.join(target, 'package.json'), JSON.stringify({ name: 'bishop-document-qa', version: '1.0.0', main: 'main.cjs' }))
      await fs.writeFile(path.join(target, 'main.cjs'), 'require(' + JSON.stringify(__filename) + ')')
      const child = spawn(require('electron'), [target], { env, stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout.pipe(process.stdout)
      child.stderr.pipe(process.stderr)
      const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
      const result = JSON.parse(await fs.readFile(path.join(target, 'result.json'), 'utf8'))
      assert.equal(code, 0, result.error)
      assert.equal(result.verified, 8)
      console.log('Rendered and verified eight Electron PDF document types')
    } finally { await fs.rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
  }).catch(error => { console.error(error); process.exitCode = 1 })
} else {
  const { app } = require('electron')
  const { registerDocuments } = require('../electron/documents.cjs')
  const target = process.env.BISHOP_DOCUMENT_TEST_DIR
  app.setPath('userData', target)
  app.on('window-all-closed', () => {})
  app.whenReady().then(async () => {
    {
      const handlers = new Map()
      const date = '2026-12-09'
      let output
      const sale = { invoice_no: 'TEST-INVOICE', customer: 'QA <Customer>', phone: '0770001122', whatsapp_number: '0770001122', created_at: date, netTotal: 110.55, netPaid: 40,
        subtotal: 100.55, discount: 0, service_charge: 10, payment_method: 'Cash', returns: [], payments: [{ method: 'Cash', amount: 40, created_at: date }],
        items: [{ id: 1, name: 'Charger', brand: 'Anker', model: '20W', quantity: 1, unit_price: 100.55, discount: 0, serial_numbers: ['QA-SER-001'] }],
        warranties: [{ id: 1, sale_item_id: 1, warranty_code: 'WAR-000001', description: 'Charger', product: 'Charger', brand: 'Anker', model: '20W',
          serial_number: 'QA-SER-001', quantity: 1, duration_months: 6, duration_days: 0, starts_on: date, ends_on: '2027-06-09', status: 'Active', terms: 'Test warranty terms.' }] }
      const repair = { job_no: 'TEST-REPAIR', customer_id: 1, device_type: 'Laptop', reported_fault: 'Charging', status: 'Delivered', expected_date: date, final_cost: 50, estimated_cost: 60 }
      const revision = { revision: 1, expires_on: date, customer_name: 'QA Customer',
        lines: [{ description: 'Repair labour', quantity: 1, unitMinor: 5000 }], total_minor: 5000, discount_minor: 0, notes: 'Test quotation' }
      registerDocuments({
        dialog: { showSaveDialog: async () => ({ canceled: false, filePath: output }) },
        register: (channel, _roles, handler) => handlers.set(channel, handler),
        rows: () => [{ key: 'businessName', value: 'Bishop Technologies' }, { key: 'invoiceFooter', value: 'Thank you' }],
        one: query => query.includes('repair_payments') ? { repair_id: 1, id: 1, amount_minor: 4000, kind: 'Payment', method: 'Cash', created_at: date }
          : query.includes('products') ? { name: 'Charger', sku: 'CHG-001', barcode: '478000000001' } : { name: 'QA Customer', phone: '0770001122' },
        staff: ['owner'], sales: ['owner'], service: ['owner'], manage: ['owner'], getUser: () => ({ role: 'owner' }),
        localDay: () => date, integer: Number, saleDetail: () => sale, findRepair: () => repair, repairPaid: () => 4000,
        quoteDetail: () => ({ quote_no: 'TEST-QUOTE', customer: 'QA Customer', expires_on: date, status: 'Approved', revision, revisions: [revision] }),
        warrantyDetail: () => ({ id: 1, kind: 'Repair', description: 'Workmanship', starts_on: date, ends_on: '2027-03-09', job_no: repair.job_no }),
        report: () => ({ revenue: 110.55, invoices: 1, grossProfit: 55.55 }),
        restock: () => ({ recommendations: [{ name: 'Charger', quantity: 0, recommend: 2, cost: 100, priority: 'Urgent' }], budget: 150, remaining: 50, missing: [] })
      })
      for (const kind of ['invoice','quotation','repair','repair-payment','warranty','report','restock','barcode']) {
        output = path.join(target, kind + '.pdf')
        assert.equal(await handlers.get('documents:output')({ kind, id: 1, mode: 'pdf', from: date, to: date, budget: 150 }), true)
        const bytes = await fs.readFile(output)
        assert.equal(bytes.subarray(0, 5).toString(), '%PDF-', kind)
        assert.ok(bytes.length > 2000, kind)
      }
      await fs.writeFile(path.join(target, 'result.json'), JSON.stringify({ verified: 8 }))
    }
  }).then(() => app.exit(0)).catch(async error => {
    await fs.writeFile(path.join(target, 'result.json'), JSON.stringify({ error: error.stack }))
    app.exit(1)
  })
}
