const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { invoiceFileName, invoiceDownloadPath, appendSalesRegister, salesRegisterRow, SALES_REGISTER_HEADER } = require('../electron/documents.cjs')

const sampleSale = {
  invoice_no: 'BTP-123-AB', phone: '077 800 4786', whatsapp_number: '', customer: 'Shan "S" Perera, Colombo',
  created_at: '2026-12-29T10:00:00.000Z', subtotal: 500, discount: 100, service_charge: 500, total: 900, paid: 400,
  netTotal: 900, netPaid: 400, payment_method: 'Cash',
  items: [{ name: 'A Plus 2.4A Power Adapter', quantity: 2, serial_numbers: ['SN-001', 'SN-002'] }],
  payments: [{ method: 'Cash', amount: 400 }],
  warranties: [{ id: 7, warranty_code: 'WAR-000007' }, { id: 8, warranty_code: 'WAR-000008' }]
}

test('invoice PDF filename carries invoice number and customer phone', () => {
  assert.equal(invoiceFileName(sampleSale), 'BTP-123-AB-0778004786.pdf')
  assert.equal(invoiceFileName({ invoice_no: 'BTP-9' }), 'BTP-9.pdf')
  assert.equal(invoiceFileName({ invoice_no: 'BTP/9 x', whatsapp_number: '+94 77 123 4567' }), 'BTP-9-x-94771234567.pdf')
})

test('invoice PDF downloads to the Downloads folder with invoice-phone name', () => {
  const app = { getPath: name => `/fake/${name}` }
  assert.equal(invoiceDownloadPath(app, sampleSale), '/fake/downloads/BTP-123-AB-0778004786.pdf')
  assert.equal(invoiceDownloadPath(app, { invoice_no: 'BTP-9' }), '/fake/downloads/BTP-9.pdf')
})

test('sales register CSV row carries totals, warranty codes and serials', () => {
  const row = salesRegisterRow(sampleSale)
  assert.equal(row.length, SALES_REGISTER_HEADER.length)
  assert.equal(row[1], 'BTP-123-AB')
  assert.equal(row[4], 'A Plus 2.4A Power Adapter x2')
  assert.equal(row[8], '900.00') // total
  assert.equal(row[9], '400.00') // paid
  assert.equal(row[10], '500.00') // balance
  assert.equal(row[12], 'WAR-000007 | WAR-000008')
  assert.equal(row[13], 'SN-001 | SN-002')
})

test('appendSalesRegister writes header once and never duplicates an invoice', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bishop-register-'))
  const first = appendSalesRegister(dir, sampleSale)
  assert.equal(first.added, true)
  const second = appendSalesRegister(dir, sampleSale)
  assert.equal(second.added, false)
  const content = fs.readFileSync(first.registerPath, 'utf8')
  assert.ok(content.startsWith('\ufeffDate,Invoice No,Customer,Phone,Items'))
  assert.equal(content.split('BTP-123-AB').length - 1, 1)
  // Commas/quotes in names are CSV-escaped so Excel reads one clean row.
  assert.match(content, /"Shan ""S"" Perera, Colombo"/)
})
