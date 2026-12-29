const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { atomicWrite } = require('./platform.cjs')
const { suggestCategory } = require('./product-categories.cjs')

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const currency = value => 'Rs. ' + Number(value).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const date = value => new Intl.DateTimeFormat('en-LK', { dateStyle: 'medium', timeZone: 'Asia/Colombo' }).format(new Date(value))
const phoneInternational = value => {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return ''
  return digits.startsWith('0') ? '94' + digits.slice(1) : digits.length === 9 ? '94' + digits : digits
}
const durationText = warranty => {
  const parts = []
  if (Number(warranty.duration_months || warranty.warranty_months || 0)) parts.push(`${warranty.duration_months || warranty.warranty_months} month${Number(warranty.duration_months || warranty.warranty_months) === 1 ? '' : 's'}`)
  if (Number(warranty.duration_days || warranty.warranty_days || 0)) parts.push(`${warranty.duration_days || warranty.warranty_days} day${Number(warranty.duration_days || warranty.warranty_days) === 1 ? '' : 's'}`)
  return parts.join(' + ') || 'No fixed duration'
}
// Invoice PDF files are named <invoice-no>-<customer-phone>.pdf so a file in
// the Invoices folder can be found by either reference (and attached to a
// WhatsApp chat in seconds). The same folder holds sales-register.csv — one
// row per sale, openable in Excel/Google Sheets and syncable to Google Drive
// by pointing Drive's folder sync at Documents/Bishop Technologies.
function invoiceFileName(sale) {
  const invoice = String(sale.invoice_no || 'invoice').replace(/[^a-zA-Z0-9-]+/g, '-')
  const phone = String(sale.whatsapp_number || sale.phone || '').replace(/\D/g, '')
  return `${invoice}${phone ? '-' + phone : ''}.pdf`
}
const csvCell = value => {
  const textValue = String(value ?? '')
  return /[",\r\n]/.test(textValue) ? '"' + textValue.replace(/"/g, '""') + '"' : textValue
}
const SALES_REGISTER_HEADER = ['Date', 'Invoice No', 'Customer', 'Phone', 'Items', 'Subtotal', 'Discount', 'Service Charge',
  'Total', 'Paid', 'Balance', 'Payment Methods', 'Warranty Codes', 'Serial Numbers']
function salesRegisterRow(sale) {
  const money2 = value => Number(value || 0).toFixed(2)
  const serials = (sale.items || []).flatMap(item => item.serial_numbers || []).filter(Boolean)
  const codes = (sale.warranties || []).map(warranty => warranty.warranty_code || 'WAR-' + warranty.id).filter(Boolean)
  return [
    sale.created_at || '', sale.invoice_no || '', sale.customer || 'Walk-in customer', sale.whatsapp_number || sale.phone || '',
    (sale.items || []).map(item => `${item.name} x${item.quantity}`).join(' | '),
    money2(sale.subtotal), money2(sale.discount), money2(sale.service_charge),
    money2(sale.netTotal ?? sale.total), money2(sale.netPaid ?? sale.paid),
    money2(Number(sale.netTotal ?? sale.total ?? 0) - Number(sale.netPaid ?? sale.paid ?? 0)),
    (sale.payments || []).map(payment => `${payment.method} ${money2(payment.amount)}`).join(' | ') || sale.payment_method || '',
    codes.join(' | '), serials.join(' | ')
  ]
}
function appendSalesRegister(folder, sale) {
  const registerPath = path.join(folder, 'sales-register.csv')
  const exists = fs.existsSync(registerPath)
  if (exists && sale.invoice_no && fs.readFileSync(registerPath, 'utf8').includes(String(sale.invoice_no))) {
    return { registerPath, added: false }
  }
  const line = salesRegisterRow(sale).map(csvCell).join(',') + '\r\n'
  fs.appendFileSync(registerPath, (exists ? '' : '\ufeff' + SALES_REGISTER_HEADER.map(csvCell).join(',') + '\r\n') + line, 'utf8')
  return { registerPath, added: true }
}
function invoicesFolderPath(app) {
  return path.join(app.getPath('documents'), 'Bishop Technologies', 'Invoices')
}
function invoiceDownloadPath(app, sale) {
  return path.join(app.getPath('downloads'), invoiceFileName(sale))
}
function archiveInvoiceCopy(app, sale, sourcePath) {
  try {
    const folder = invoicesFolderPath(app)
    fs.mkdirSync(folder, { recursive: true })
    const archivePath = path.join(folder, invoiceFileName(sale))
    if (path.resolve(archivePath) !== path.resolve(sourcePath)) fs.copyFileSync(sourcePath, archivePath)
    return archivePath
  } catch (error) { console.warn('Invoice archive copy failed:', error.message); return '' }
}

const logoDataUrl = (() => {
  try { return 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'assets', 'bishop-logo.png')).toString('base64') }
  catch { return '' }
})()
const qrImage = async text => {
  try {
    const buffer = await require('bwip-js').toBuffer({ bcid: 'qrcode', text: String(text).slice(0, 900), scale: 4, includetext: false })
    return `<img class="qr-code" alt="Warranty QR code" src="data:image/png;base64,${buffer.toString('base64')}">`
  } catch { return '' }
}

function registerDocuments(api) {
  const { app, dialog, shell, register, rows, one, run, tx, required, text, minor, integer, now, audit, manage, service, sales, staff,
    localDay, getUser, auth, saleDetail, quoteDetail, warrantyDetail, findRepair, repairPaid, decryptDevicePassword, report, restock } = api

  async function document(payload = {}, presetPath = '') {
    const { kind, id, mode, from, to, budget, revision, photoIds, silentPrint } = payload
    const role = getUser().role
    const business = Object.fromEntries(rows("SELECT key,value FROM settings WHERE key IN ('businessName','businessTagline','phone','whatsapp','email','address','invoiceFooter','receiptSize','thermalPrinter')").map(row => [row.key, row.value]))
    business.businessName ||= 'Bishop Technologies'
    business.businessTagline ||= 'Laptop Repairs | Computer Services | Mobile Repairs'
    business.phone ||= '072 748 4211'
    const sections = []
    const table = (headers, data) => sections.push(`<table><thead><tr>${headers.map(cell => `<th>${escape(cell)}</th>`).join('')}</tr></thead>
      <tbody>${data.map(row => `<tr>${row.map(cell => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
    const line = (label, value) => sections.push(`<p><strong>${escape(label)}</strong> ${escape(value)}</p>`)
    const heading = value => sections.push(`<h2>${escape(value)}</h2>`)
    const assignentDevicePassword = (jobRow, kindName, assignmentRow) => {
      try {
        if (!jobRow.device_password_enc) return ''
        const allowed = kindName === 'repair' ? manage.includes(role) : Boolean(assignmentRow?.include_customer_contact) && manage.includes(role)
        return allowed ? (decryptDevicePassword?.(jobRow.device_password_enc) || '') : ''
      } catch { return '' }
    }
    let title, reference
    if (kind === 'invoice') {
      if (!sales.includes(role)) throw new Error('Invoice access is restricted')
      const sale = saleDetail(id)
      const warranties = Array.isArray(sale.warranties) ? sale.warranties : []
      const warrantiesByItem = new Map()
      for (const warranty of warranties) {
        const list = warrantiesByItem.get(warranty.sale_item_id) || []
        list.push(warranty)
        warrantiesByItem.set(warranty.sale_item_id, list)
      }
      title = mode === 'thermal' ? 'Sales receipt' : 'Sales invoice'
      reference = sale.invoice_no
      const customerContact = sale.whatsapp_number || sale.phone
      sections.push(`<div class="doc-meta">
        <div class="doc-customer"><span class="meta-label">Billed to</span>
          <strong>${escape(sale.customer || 'Walk-in customer')}</strong>
          ${customerContact ? `<span>${escape(customerContact)}</span>` : ''}
          ${sale.address ? `<span>${escape(sale.address)}</span>` : ''}
        </div>
        <div class="doc-titleblock"><h2 class="doc-title">${escape(title)}</h2>
          <dl>
            <div><dt>Invoice No</dt><dd>${escape(sale.invoice_no)}</dd></div>
            <div><dt>Date</dt><dd>${escape(date(sale.created_at))}</dd></div>
            <div><dt>Payment</dt><dd>${escape(sale.payment_method || '—')}</dd></div>
          </dl></div></div>`)
      table(['Item', 'Serial number', 'Qty', 'Unit price', 'Discount', 'Amount'], sale.items.map(item => {
        const linked = warrantiesByItem.get(item.id) || []
        const serials = linked.map(warranty => warranty.serial_number).filter(Boolean)
        const itemSerials = Array.isArray(item.serial_numbers) ? item.serial_numbers : []
        return [[item.name, [item.brand, item.model].filter(Boolean).join(' ')].filter(Boolean).join(' — '),
          (serials.length ? serials : itemSerials).join(', ') || '—', item.quantity, currency(item.unit_price), currency(item.discount),
          currency(Math.round(Number(item.unit_price || 0)*100) * Number(item.quantity || 0)/100 - Number(item.discount || 0))]
      }))
      if (sale.returns?.length) table(['Returned item', 'Qty', 'Credit', 'Refund'], sale.returns.map(item => [item.name, item.quantity, currency(item.amount_minor/100), currency(item.refund_minor/100)]))
      sections.push(`<div class="totals-wrap">
        <div class="payment-info"><span class="meta-label">Payment information</span>
          ${(sale.payments || []).map(payment => `<span><strong>${escape(payment.method)}</strong> · ${escape(currency(payment.amount))} <small>(${escape(date(payment.created_at))})</small></span>`).join('') ||
            `<span>Payment method: <strong>${escape(sale.payment_method || '—')}</strong></span>`}
          <span class="payment-note">We accept Cash, Card and Bank transfer.</span>
        </div>
        <div class="totals-box">
          <div><span>Subtotal</span><strong>${escape(currency(sale.subtotal))}</strong></div>
          ${Number(sale.discount) > 0 ? `<div><span>Invoice discount</span><strong>− ${escape(currency(sale.discount))}</strong></div>` : ''}
          ${Number(sale.service_charge) > 0 ? `<div><span>Service charge</span><strong>${escape(currency(sale.service_charge))}</strong></div>` : ''}
          <div class="grand-total"><span>Grand total</span><strong>${escape(currency(sale.netTotal))}</strong></div>
          <div><span>Paid</span><strong>${escape(currency(sale.netPaid))}</strong></div>
          <div class="balance-row"><span>Balance due</span><strong>${escape(currency(sale.netTotal-sale.netPaid))}</strong></div>
        </div></div>`)
      sections.push(`<div class="thankyou"><h3>Thank you for your business!</h3>
        <p>Please keep this invoice safe — it is your warranty record for eligible items. For any repair or warranty claim, mention your invoice number or phone number when you visit us.</p></div>`)
      if (sale.cashier_name || sale.served_by) line('Sales assistant', sale.cashier_name || sale.served_by)
      if (warranties.length) {
        heading('Warranty details')
        table(['Warranty ID', 'Product', 'Serial', 'Qty', 'Warranty period', 'Start', 'Expiry', 'Status'], warranties.map(warranty => [
          warranty.warranty_code || 'WAR-' + warranty.id,
          [warranty.description || warranty.product_name || warranty.product, warranty.brand, warranty.model].filter(Boolean).join(' — '),
          warranty.serial_number || '—', warranty.quantity || 1, durationText(warranty), date(warranty.starts_on), date(warranty.ends_on), warranty.status || warranty.warranty_status || 'Active'
        ]))
        const terms = [...new Set(warranties.map(warranty => warranty.terms).filter(Boolean))]
        if (terms.length) sections.push(`<div class="terms"><h3>Warranty terms &amp; conditions</h3>${terms.map(term => `<p>${escape(term)}</p>`).join('')}</div>`)
        const qrText = ['BISHOP TECHNOLOGIES WARRANTY', `Invoice: ${sale.invoice_no}`, `Customer: ${sale.customer || 'Walk-in'} ${sale.phone || ''}`.trim(),
          ...warranties.map(warranty => `${warranty.warranty_code || 'WAR-' + warranty.id} | ${warranty.description || ''} | Serial: ${warranty.serial_number || '—'} | Expires: ${warranty.ends_on}`)].join('\n')
        const qr = await qrImage(qrText)
        if (qr) sections.push(`<div class="qr-block"><h3>Scan for warranty details</h3>${qr}<p>Keep this invoice safe. Mention your phone number, invoice number or serial number when you visit us.</p></div>`)
      } else {
        line('Warranty', 'No warranty is registered for the items on this invoice.')
      }
    } else if (kind === 'quotation') {
      const quote = quoteDetail(id)
      const selected = revision ? quote.revisions.find(entry => entry.revision === Number(revision)) : quote.revision
      if (!selected) throw new Error('Quotation revision not found')
      title = 'Quotation'
      reference = quote.quote_no + ' · Revision ' + selected.revision
      line('Customer', selected.customer_name || quote.customer)
      line('Expires', date(selected.expires_on || quote.expires_on))
      line('Status', quote.status)
      table(['Item', 'Qty', 'Unit price', 'Amount'], selected.lines.map(item => [item.description, item.quantity, currency(item.unitMinor/100), currency(item.quantity*item.unitMinor/100)]))
      line('Discount', currency(selected.discount_minor/100))
      sections.push(`<div class="totals-wrap"><div></div><div class="totals-box"><div class="grand-total"><span>Quotation total</span><strong>${escape(currency(selected.total_minor/100))}</strong></div></div></div>`)
      if (selected.estimated_days) line('Estimated completion', selected.estimated_days + (selected.estimated_days === 1 ? ' day' : ' days'))
      if (selected.warranty_months) line('Repair warranty', selected.warranty_months + (selected.warranty_months === 1 ? ' month' : ' months') + ' workmanship warranty')
      if (selected.notes) line('Notes', selected.notes)
    } else if (kind === 'repair' || kind === 'repair-payment' || kind === 'repair-assignment') {
      if (!service.includes(role)) throw new Error('Repair access is restricted')
      const assignment = kind === 'repair-assignment' && one(`SELECT a.*,r.job_no,r.device_type,r.brand,r.model,r.serial_number,
        r.reported_fault,r.reported_issues,r.physical_condition,r.accessories,r.expected_date job_expected,r.technician,
        r.physical_damage,r.liquid_damage,r.priority,r.repair_category,r.diagnosis job_diagnosis,r.notes job_notes,
        r.customer_id,r.device_password_enc FROM repair_assignments a JOIN repairs r ON r.id=a.repair_id WHERE a.id=?`, integer(id, 'assignment ID'))
      if (kind === 'repair-assignment' && !assignment) throw new Error('Technician assignment not found')
      const payment = kind === 'repair-payment' && one('SELECT * FROM repair_payments WHERE id=?', integer(id, 'payment ID'))
      if (kind === 'repair-payment' && !payment) throw new Error('Payment not found')
      const job = assignment ? findRepair(assignment.repair_id) : findRepair(payment ? payment.repair_id : id)
      title = kind === 'repair-assignment' ? 'External Repair Job Card' : payment ? 'Repair payment receipt' : 'Repair Job Card'
      reference = job.job_no
      const customer = job.customer_id && one('SELECT name,phone,whatsapp_number,address FROM customers WHERE id=?', job.customer_id)
      const includeContact = kind !== 'repair-assignment' || assignment.include_customer_contact
      heading('Customer')
      if (customer && includeContact) {
        line('Customer', customer.name)
        line('Phone', customer.phone || '')
        if (customer.whatsapp_number && customer.whatsapp_number !== customer.phone) line('WhatsApp', customer.whatsapp_number)
        if (customer.address) line('Address', customer.address)
      } else if (customer) line('Customer', customer.name + ' (contact details withheld — contact Bishop Technologies if needed)')
      else line('Customer', 'Not recorded')
      heading('Device')
      line('Device', [job.device_type, job.brand, job.model].filter(Boolean).join(' · '))
      if (job.serial_number) line('Serial number', job.serial_number)
      if (job.repair_category) line('Repair category', job.repair_category)
      if (job.priority) line('Priority', job.priority)
      heading('Repair details')
      line('Reported fault', [job.reported_fault, job.reported_issues].filter(Boolean).join(' · '))
      if (job.physical_damage) line('Physical damage', 'Yes — see condition notes/photos')
      if (job.liquid_damage) line('Liquid damage', 'Yes — please inspect carefully')
      if (job.physical_condition) line('Physical condition', job.physical_condition)
      if (job.accessories) line('Accessories received', job.accessories)
      if (assignentDevicePassword(job, kind, assignment)) line('Device password', assignentDevicePassword(job, kind, assignment))
      if (job.diagnosis) line('Initial diagnosis', job.diagnosis)
      if (job.notes) line('Notes', job.notes)
      heading('Job status & charges')
      line('Status', assignment ? assignment.status : job.status)
      if (!assignment) line('Technician', job.technician || 'To be assigned')
      if (job.expected_date) line('Expected date', date(assignment ? (assignment.expected_date || job.expected_date) : job.expected_date))
      if (assignment) {
        heading('External technician')
        line('Technician', assignment.technician_name + (assignment.center_name ? ' · ' + assignment.center_name : ''))
        if (assignment.phone) line('Technician phone', assignment.phone)
        if (assignment.description) line('Work requested', assignment.description)
        line('Agreed technician cost', currency((assignment.agreed_cost_minor || 0)/100))
        heading('Technician response (please complete and return)')
        line('Diagnosis', assignment.diagnosis || '—')
        line('Quotation / estimated cost', assignment.quotation_notes || '—')
        line('Required spare parts', assignment.required_parts || '—')
        line('Repair notes', assignment.repair_notes || '—')
        line('Completed work', assignment.completed_work || '—')
        if (assignment.final_cost_minor != null) line('Final technician cost', currency(assignment.final_cost_minor/100))
      }
      if (payment) {
        line('Receipt', 'PAY-' + payment.id)
        line('Date', date(payment.created_at))
        line(payment.kind + ' · ' + payment.method, currency(payment.amount_minor/100))
      }
      if (kind !== 'repair-assignment') {
        line('Advance / paid so far', currency(repairPaid(job.id)/100))
        if (job.estimated_cost) line('Estimated cost', currency(job.estimated_cost))
        if (job.final_cost) line('Final cost', currency(job.final_cost))
        line('Total', currency(job.final_cost || job.estimated_cost))
        line('Balance', currency(Math.max(0, (job.final_cost || job.estimated_cost)-repairPaid(job.id)/100)))
        if (job.warranty_months) line('Repair warranty', job.warranty_months + (job.warranty_months === 1 ? ' month' : ' months') + ' workmanship warranty')
      }
      const selectedPhotos = Array.isArray(photoIds) && photoIds.length
        ? rows(`SELECT * FROM repair_photos WHERE repair_id=? AND id IN (${photoIds.map(() => '?').join(',')}) ORDER BY id`, job.id, ...photoIds.map(value => integer(value, 'photo ID')))
        : []
      if (selectedPhotos.length) {
        heading('Selected repair photos')
        sections.push(`<div class="photo-grid">${selectedPhotos.map(photo =>
          `<figure><img src="${escape(photo.image)}" alt="${escape(photo.category || 'Repair photo')}">${photo.category || photo.description ? `<figcaption>${escape([photo.category, photo.description].filter(Boolean).join(' · '))}</figcaption>` : ''}</figure>`).join('')}</div>`)
      }
    } else if (kind === 'warranty') {
      const warranty = warrantyDetail(id)
      title = 'Warranty certificate'
      reference = warranty.warranty_code || 'WAR-' + warranty.id
      line('Warranty ID', reference)
      line('Coverage', warranty.kind + ' · ' + warranty.description)
      line('Product', [warranty.product, warranty.brand, warranty.model].filter(Boolean).join(' — ') || warranty.description)
      line('Serial number', warranty.serial_number || '—')
      line('Quantity', warranty.quantity || 1)
      line('Customer', [warranty.customer || 'Walk-in customer', warranty.whatsapp_number || warranty.phone].filter(Boolean).join(' · '))
      line('Original record', warranty.invoice_no || warranty.job_no || '')
      line('Warranty type', warranty.warranty_type || 'Shop Warranty')
      line('Warranty period', durationText(warranty))
      line('Starts', date(warranty.starts_on))
      line('Expires', date(warranty.ends_on))
      line('Status', warranty.status || warranty.warranty_status || 'Active')
      if (warranty.terms) sections.push(`<div class="terms"><h3>Warranty terms &amp; conditions</h3><p>${escape(warranty.terms)}</p></div>`)
      const qr = await qrImage(['BISHOP TECHNOLOGIES WARRANTY', `Warranty ID: ${reference}`, `Product: ${warranty.description || ''}`,
        `Serial: ${warranty.serial_number || '—'}`, `Invoice: ${warranty.invoice_no || warranty.job_no || ''}`,
        `Customer phone: ${warranty.phone || ''}`, `Expires: ${warranty.ends_on}`].join('\n'))
      if (qr) sections.push(`<div class="qr-block"><h3>Scan for warranty details</h3>${qr}</div>`)
    } else if (kind === 'report' || kind === 'restock') {
      if (!manage.includes(role)) throw new Error('Manager access required')
      if (kind === 'report') {
        title = 'Financial report'
        reference = from + ' to ' + to
        table(['Metric', 'Amount'], Object.entries(report(from, to)).map(([key, value]) => [label(key), key === 'invoices' ? value : currency(value)]))
      } else {
        title = 'Purchasing list'
        reference = localDay()
        const result = restock(budget)
        table(['Product', 'Available', 'Buy', 'Cost', 'Priority'], result.recommendations.map(item => [item.name, item.quantity, item.recommend, currency(item.cost), item.priority]))
        line('Budget', currency(result.budget))
        line('Remaining', currency(result.remaining))
        if (result.missing.length) line('Buying price required', result.missing.join(', '))
      }
    } else if (kind === 'barcode') {
      const product = one('SELECT name,sku,barcode FROM products WHERE id=?', integer(id, 'product ID'))
      if (!product) throw new Error('Product not found')
      title = product.name
      reference = product.sku
      const buffer = await require('bwip-js').toBuffer({ bcid: 'code128', text: product.barcode || product.sku, scale: 3, height: 10, includetext: true })
      sections.push(`<img alt="Product barcode" src="data:image/png;base64,${buffer.toString('base64')}">`)
    } else if (kind === 'test-receipt') {
      title = 'Printer test receipt'
      reference = date(now())
      line('Paper width', (business.receiptSize === '58mm' ? '58mm' : '80mm') + ' thermal')
      if (business.thermalPrinter) line('Printer', business.thermalPrinter)
      table(['Item', 'Qty', 'Amount'], [['Sample product A', 1, currency(1250)], ['Sample product B', 2, currency(750)]])
      line('Subtotal', currency(2000))
      line('Discount', currency(0))
      line('Total', currency(2000))
      line('Status', 'If you can read this receipt clearly, the printer connection and paper width are working.')
      sections.push('<p><strong>THANK YOU!</strong> Bishop Technologies printer test.</p>')
    } else throw new Error('Select a document to print')
    if (!['thermal', 'print', 'pdf'].includes(mode)) throw new Error('Select a document output')
    const thermal = mode === 'thermal'
    const width = business.receiptSize === '58mm' ? 58 : 80
    let destination
    if (mode === 'pdf') {
      if (presetPath) destination = presetPath
      else {
        const result = await dialog.showSaveDialog({ title: 'Save PDF', defaultPath: title + '-' + String(reference).replace(/[^a-zA-Z0-9-]+/g, '-') + '.pdf',
          filters: [{ name: 'PDF document', extensions: ['pdf'] }] })
        if (result.canceled || !result.filePath) return false
        destination = result.filePath
      }
    }
    if (getUser()?.role !== role) throw new Error('Sign in again to continue')
    const { BrowserWindow } = require('electron')
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
    try {
      const contactBlock = (label, value) => value ? `<div class="contact-item"><span>${escape(label)}</span><strong>${escape(value)}</strong></div>` : ''
      const header = thermal
        ? `${logoDataUrl ? `<img class="thermal-logo" src="${logoDataUrl}" alt="">` : ''}<h1>${escape(business.businessName)}</h1>`
        : `<div class="brand-band"><div class="brand-left">${logoDataUrl ? `<span class="logo-tile"><img src="${logoDataUrl}" alt="Bishop Technologies logo"></span>` : ''}<div><h1>${escape(business.businessName)}</h1><p>${escape(business.businessTagline)}</p></div></div><div class="brand-contacts">${contactBlock('Phone', business.phone)}${contactBlock('WhatsApp', business.whatsapp)}${contactBlock('Email', business.email)}${contactBlock('Address', business.address)}</div><div class="band-wave"></div></div>`
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title><style>
        @page{margin:${thermal ? '3mm' : '13mm'}}body{font: ${thermal ? 10 : 13}px Arial,sans-serif;color:#0f172a;margin:0}
        body.a4{background:#fff}h1{font-size:${thermal ? 16 : 25}px;margin:0 0 6px}h2{font-size:${thermal ? 13 : 17}px;margin:14px 0 8px;color:#172554}
        body.a4 tbody tr:nth-child(even){background:#f4f7fd}body.a4 td{padding-top:${thermal ? 3 : 9}px;padding-bottom:${thermal ? 3 : 9}px}
        h3{font-size:14px;margin:12px 0 6px;color:#3730a3}p{margin:7px 0;white-space:pre-wrap}table{border-collapse:collapse;width:100%;margin:12px 0;overflow:hidden;border-radius:8px}
        th,td{text-align:left;border-bottom:1px solid #dbeafe;padding:${thermal ? 3 : 7}px;overflow-wrap:anywhere}
        body.a4 th{background:linear-gradient(90deg,#0b1e4b,#1d4ed8 55%,#7c3aed);color:#fff}body.a4 td{color:#1e293b}
        tr{break-inside:avoid}img{max-width:100%}footer{margin-top:22px;border-top:3px solid transparent;border-image:linear-gradient(90deg,#164e9e,#6d28d9) 1;padding-top:10px;color:#475569;display:flex;gap:12px;align-items:center;font-size:11px}
        .footer-logo{width:44px;height:44px;object-fit:contain;flex:0 0 auto}
        .brand-band{position:relative;display:flex;justify-content:space-between;gap:18px;align-items:flex-start;padding:22px 24px 30px;border-radius:0 0 22px 22px;color:#fff;background:linear-gradient(115deg,#050f2b,#0b1e4b 42%,#164e9e 75%,#4c1d95);margin:0 -4px 20px;overflow:hidden}
        .brand-left{display:flex;gap:14px;align-items:center;position:relative;z-index:1}
        .logo-tile{display:grid;place-items:center;width:84px;height:84px;border-radius:18px;background:#fff;padding:8px;box-shadow:0 10px 24px rgba(0,0,0,.35);flex:0 0 auto}
        .logo-tile img{width:100%;height:100%;object-fit:contain}
        .brand-band h1{color:#fff;margin:0;font-size:27px;letter-spacing:.02em}
        .brand-band p{margin:5px 0 0;color:#bfdbfe;font-size:12px}
        .brand-contacts{display:flex;gap:22px;position:relative;z-index:1}
        .contact-item{display:flex;flex-direction:column;gap:2px;max-width:190px}
        .contact-item span{color:#93c5fd;font-size:9px;text-transform:uppercase;letter-spacing:.14em}
        .contact-item strong{color:#fff;font-size:12px;font-weight:600;overflow-wrap:anywhere}
        .band-wave{position:absolute;left:-10%;right:-10%;bottom:-34px;height:64px;border-radius:50%;background:linear-gradient(90deg,#ffffff00,#7c3aed55 45%,#2563eb66);transform:rotate(-1.2deg)}
        .thermal-logo{width:110px;height:110px;object-fit:contain;display:block;margin:0 auto 4px;filter:grayscale(1) contrast(1.15)}
        .doc-meta{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;margin:4px 0 18px}
        .doc-customer{display:flex;flex-direction:column;gap:3px;color:#334155;max-width:55%}
        .doc-customer strong{font-size:17px;color:#0f172a;text-transform:uppercase;letter-spacing:.02em}
        .doc-customer span{font-size:12px}
        .meta-label{color:#2563eb;font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;margin-bottom:4px}
        .doc-titleblock{text-align:right}
        .doc-title{font-size:34px;letter-spacing:.28em;color:#0b1e4b;margin:0 0 8px;font-weight:800}
        .doc-titleblock dl{margin:0;display:grid;gap:3px;font-size:12px}
        .doc-titleblock dl div{display:flex;justify-content:flex-end;gap:10px}
        .doc-titleblock dt{color:#64748b}.doc-titleblock dd{margin:0;font-weight:700;color:#0f172a;min-width:130px}
        .totals-wrap{display:flex;justify-content:space-between;gap:28px;margin:16px 0 6px;align-items:flex-start}
        .payment-info{display:flex;flex-direction:column;gap:4px;font-size:12px;color:#334155;max-width:46%}
        .payment-info .payment-note{color:#94a3b8;font-size:11px;margin-top:6px}
        .totals-box{width:320px;font-size:13px}
        .totals-box>div{display:flex;justify-content:space-between;gap:16px;padding:5px 2px;color:#334155}
        .totals-box .grand-total{background:linear-gradient(90deg,#164e9e,#6d28d9);color:#fff;border-radius:8px;padding:10px 12px;margin:8px 0;font-size:15px}
        .totals-box .grand-total strong{font-size:17px}
        .totals-box .balance-row{border-top:2px solid #0b1e4b;font-weight:700;color:#0b1e4b}
        .thankyou{margin-top:20px}
        .thankyou h3{color:#0b1e4b;font-size:16px;margin:0 0 4px}
        .thankyou p{color:#64748b;font-size:11px;max-width:640px;margin:0}
        body.thermal .doc-title{font-size:15px;letter-spacing:.08em}
        body.thermal .doc-meta{flex-direction:column;gap:6px}
        body.thermal .doc-customer{max-width:100%}
        body.thermal .doc-titleblock{text-align:left}
        body.thermal .doc-titleblock dl div{justify-content:flex-start}
        body.thermal .totals-wrap{flex-direction:column;gap:8px}
        body.thermal .totals-box{width:100%}
        body.thermal .payment-info{max-width:100%}
        body.thermal .thankyou h3{font-size:12px}
        .terms{border:1px solid #bfdbfe;background:#eff6ff;border-radius:10px;padding:10px 14px;margin:14px 0}.qr-block{text-align:center;border:1px solid #ddd6fe;background:#f5f3ff;border-radius:10px;padding:12px;margin:14px 0}
        .photo-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.photo-grid figure{margin:0}.photo-grid img{width:100%;height:180px;object-fit:cover;border-radius:8px;border:1px solid #cbd5e1}.photo-grid figcaption{font-size:11px;color:#475569;margin-top:3px}
        .qr-code{width:150px;height:150px}.qr-block p{color:#475569;font-size:11px}
        </style></head><body class="${thermal ? 'thermal' : 'a4'}">${header}<h2>${escape(title)}</h2><p>${escape(reference)}</p>
        ${sections.join('')}<footer>${logoDataUrl && !thermal ? `<img class="footer-logo" src="${logoDataUrl}" alt="">` : ''}<div><strong>${escape(business.businessName)}</strong> · ${escape(business.phone)}${business.whatsapp ? ' · WhatsApp ' + escape(business.whatsapp) : ''}${business.address ? ' · ' + escape(business.address) : ''}<br>${escape(business.invoiceFooter || '')}</div></footer></body></html>`
      await win.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(html))
      if (mode === 'pdf') atomicWrite(destination, await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true }))
      else {
        const printOptions = { pageSize: thermal ? { width: width*1000, height: 200000 } : 'A4', printBackground: true }
        if (thermal && business.thermalPrinter) { printOptions.silent = true; printOptions.deviceName = business.thermalPrinter }
        else if (thermal && silentPrint) printOptions.silent = true
        try {
          await new Promise((resolve, reject) => win.webContents.print(printOptions,
            (success, reason) => success ? resolve() : reject(new Error(reason || 'Printing was cancelled'))))
        } catch (error) {
          if (thermal && silentPrint) { console.warn('Silent thermal print did not complete:', error.message || error); return false }
          if (thermal) throw new Error('Thermal printing failed — check that the printer is switched on, connected and loaded with paper, then reprint from the invoice. (' + (error.message || 'unknown error') + ')')
          throw error
        }
      }
      return true
    } finally { try { win.destroy?.() } catch { /* window may already be gone */ } }
  }

  const label = key => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase())
  register('documents:output', staff, payload => document(payload))
  const logShare = ({ kind, repairId = null, assignmentId = null, saleId = null, recipientName = '', phone = '', template = '', pdfPath = '', status = 'Opened' }) => {
    try {
      run('INSERT INTO whatsapp_shares(kind,repair_id,assignment_id,sale_id,recipient_name,phone_last4,template,pdf_path,status,user_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        kind, repairId, assignmentId, saleId, recipientName, String(phone || '').replace(/\D/g, '').slice(-4), template, pdfPath, status, getUser().id, now())
    } catch { /* share logging must never block the message flow */ }
  }
  const repairMessage = (template, job, customerName) => {
    const businessPhone = one("SELECT value FROM settings WHERE key IN ('phone','whatsapp') ORDER BY CASE key WHEN 'phone' THEN 0 ELSE 1 END LIMIT 1")?.value || '072 748 4211'
    const balance = Math.max(0, (job.final_cost || job.estimated_cost || 0) - repairPaid(job.id)/100)
    const texts = {
      'Job Received': `Hello ${customerName || 'Customer'}, Bishop Technologies received your ${[job.device_type, job.brand, job.model].filter(Boolean).join(' ') || 'device'} for repair. Job ID: ${job.job_no}. We will update you after inspection. Questions? Call ${businessPhone}.`,
      'Diagnosis Update': `Hello ${customerName || 'Customer'}, update on job ${job.job_no}: ${job.diagnosis || 'diagnosis in progress'}. Bishop Technologies · ${businessPhone}.`,
      'Quotation Ready': `Hello ${customerName || 'Customer'}, your repair quotation for job ${job.job_no} is ready (estimated Rs. ${Number(job.estimated_cost || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}). Please review and approve so we can start. Bishop Technologies · ${businessPhone}.`,
      'Approval Request': `Hello ${customerName || 'Customer'}, we need your approval to proceed with repair job ${job.job_no}. Please reply YES to approve or call ${businessPhone}. Bishop Technologies.`,
      'Ready for Collection': `Good news ${customerName || 'Customer'} — repair job ${job.job_no} is ready for collection.${balance ? ` Balance: Rs. ${balance.toLocaleString('en-LK', { minimumFractionDigits: 2 })}.` : ''} Bishop Technologies · ${businessPhone}.`,
      'Repair Completed': `Hello ${customerName || 'Customer'}, repair job ${job.job_no} is completed. Your receipt/invoice PDF is attached/ready. Thank you for choosing Bishop Technologies. ${businessPhone}.`,
      'Status Update': `Hello ${customerName || 'Customer'}, status update for job ${job.job_no}: ${job.status}. Bishop Technologies · ${businessPhone}.`
    }
    return texts[template] || texts['Status Update']
  }
  register('customers:whatsapp', service, async ({ id, message }) => {
    const job = findRepair(id)
    const customer = job.customer_id && one('SELECT name,phone,whatsapp_number FROM customers WHERE id=?', job.customer_id)
    const international = phoneInternational(customer?.whatsapp_number || customer?.phone)
    if (!international || international.length < 9) throw new Error('This customer needs a valid phone number')
    const textMessage = required(message, 'message', 1200)
    logShare({ kind: 'customer', repairId: job.id, recipientName: customer?.name || '', phone: international, template: 'Custom message' })
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(textMessage))
    return true
  })
  register('repairs:whatsappShare', service, async ({ repairId, template = 'Status Update', customMessage = '', photoIds = [] }) => {
    const job = findRepair(repairId)
    const customer = job.customer_id && one('SELECT name,phone,whatsapp_number FROM customers WHERE id=?', job.customer_id)
    const international = phoneInternational(customer?.whatsapp_number || customer?.phone)
    if (!international || international.length < 9) throw new Error('This customer needs a valid WhatsApp number')
    const folder = path.join(app.getPath('documents'), 'Bishop Technologies', 'Repair Job Cards')
    fs.mkdirSync(folder, { recursive: true })
    const destination = path.join(folder, String(job.job_no).replace(/[^a-zA-Z0-9-]+/g, '-') + '-job-card.pdf')
    const generated = await document({ kind: 'repair', id: job.id, mode: 'pdf', photoIds }, destination)
    if (!generated) throw new Error('The repair job card PDF could not be generated')
    const message = customMessage?.trim() ? required(customMessage, 'message', 1200) : repairMessage(template, job, customer?.name)
    logShare({ kind: 'customer', repairId: job.id, recipientName: customer?.name || '', phone: international, template, pdfPath: destination })
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(message))
    audit('Repair WhatsApp opened', job.job_no + ' · ' + template + ' · ' + destination)
    return { pdfPath: destination, phone: international, message }
  })
  register('repairs:assignmentShare', service, async ({ assignmentId, photoIds = [] }) => {
    const assignment = one(`SELECT a.*,r.job_no FROM repair_assignments a JOIN repairs r ON r.id=a.repair_id WHERE a.id=?`, integer(assignmentId, 'assignment ID'))
    if (!assignment) throw new Error('Technician assignment not found')
    const international = phoneInternational(assignment.whatsapp_number || assignment.phone)
    if (!international || international.length < 9) throw new Error('This technician needs a valid WhatsApp number')
    const folder = path.join(app.getPath('documents'), 'Bishop Technologies', 'Repair Job Cards')
    fs.mkdirSync(folder, { recursive: true })
    const destination = path.join(folder, String(assignment.job_no).replace(/[^a-zA-Z0-9-]+/g, '-') + '-assignment-' + assignment.id + '.pdf')
    const generated = await document({ kind: 'repair-assignment', id: assignment.id, mode: 'pdf', photoIds }, destination)
    if (!generated) throw new Error('The assignment job card PDF could not be generated')
    const businessPhone = one("SELECT value FROM settings WHERE key IN ('phone','whatsapp') ORDER BY CASE key WHEN 'phone' THEN 0 ELSE 1 END LIMIT 1")?.value || '072 748 4211'
    const expected = assignment.expected_date ? ` Expected by ${assignment.expected_date}.` : ''
    const message = `Hello ${assignment.technician_name}, Bishop Technologies is sending you repair job ${assignment.job_no}.${expected} Please reply to accept, then send your diagnosis and quotation. The job card PDF is attached to this chat — please download and review it. Questions: ${businessPhone}.`
    logShare({ kind: 'technician', repairId: assignment.repair_id, assignmentId: assignment.id, recipientName: assignment.technician_name, phone: international, template: 'Technician Assignment', pdfPath: destination })
    run("UPDATE repair_assignments SET status=CASE WHEN status='Assigned' THEN 'Sent to Technician' ELSE status END, sent_at=COALESCE(sent_at,?),updated_at=? WHERE id=?", now(), now(), assignment.id)
    run('INSERT INTO repair_assignment_events(assignment_id,status,details,user_id,created_at) VALUES (?,?,?,?,?)',
      assignment.id, 'Sent to Technician', 'Job card sent via WhatsApp · ' + destination, getUser().id, now())
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(message))
    audit('Assignment WhatsApp opened', assignment.job_no + ' · ' + assignment.technician_name)
    return { pdfPath: destination, phone: international, message, includesCustomerContact: Boolean(assignment.include_customer_contact) }
  })
  register('repairs:shareHistory', service, ({ repairId }) => rows(
    'SELECT s.*,u.name user FROM whatsapp_shares s LEFT JOIN users u ON u.id=s.user_id WHERE s.repair_id=? ORDER BY s.id DESC LIMIT 100', integer(repairId, 'repair ID')))
  register('sales:whatsapp', sales, async ({ id }) => {
    const sale = saleDetail(id)
    const international = phoneInternational(sale.whatsapp_number || sale.phone)
    if (!international || international.length < 9) throw new Error('This customer needs a valid WhatsApp number')
    const destination = invoiceDownloadPath(app, sale)
    const generated = await document({ kind: 'invoice', id: sale.id, mode: 'pdf' }, destination)
    if (!generated) throw new Error('The invoice PDF could not be generated')
    archiveInvoiceCopy(app, sale, destination)
    const warrantyCodes = (sale.warranties || []).map(warranty => warranty.warranty_code || 'WAR-' + warranty.id).filter(Boolean)
    const message = [
      `Hello ${sale.customer || 'Customer'}, thank you for shopping with Bishop Technologies.`,
      `Your invoice ${sale.invoice_no} total is Rs. ${Number(sale.netTotal || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}.`,
      warrantyCodes.length ? `Warranty ID: ${warrantyCodes.join(', ')}` : '',
      'Your invoice PDF has been generated. Please attach the PDF file to this chat.',
      `Need help? Call us on ${one("SELECT value FROM settings WHERE key IN ('phone','whatsapp') ORDER BY CASE key WHEN 'phone' THEN 0 ELSE 1 END LIMIT 1")?.value || '072 748 4211'}.`].filter(Boolean).join('\n')
    logShare({ kind: 'customer', saleId: sale.id, recipientName: sale.customer || '', phone: international, template: 'Invoice', pdfPath: destination })
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(message))
    if (audit) audit('Invoice WhatsApp opened', sale.invoice_no + ' · ' + destination)
    return { pdfPath: destination, phone: international, message }
  })
  register('sales:saveInvoiceFile', sales, async ({ id }) => {
    const sale = saleDetail(integer(id, 'invoice ID'))
    const destination = invoiceDownloadPath(app, sale)
    const generated = await document({ kind: 'invoice', id: sale.id, mode: 'pdf' }, destination)
    if (!generated) throw new Error('The invoice PDF could not be generated')
    const folder = invoicesFolderPath(app)
    const archivePath = archiveInvoiceCopy(app, sale, destination)
    const { registerPath, added } = appendSalesRegister(folder, sale)
    if (audit) audit('Invoice PDF saved', `${sale.invoice_no} · ${destination}`)
    return { pdfPath: destination, archivePath, fileName: path.basename(destination), registerPath, registerAdded: added, folder: path.dirname(destination) }
  })
  register('sales:showInvoiceFile', sales, ({ id }) => {
    const sale = saleDetail(integer(id, 'invoice ID'))
    const downloaded = invoiceDownloadPath(app, sale)
    const archived = path.join(invoicesFolderPath(app), invoiceFileName(sale))
    const destination = fs.existsSync(downloaded) ? downloaded : archived
    if (!fs.existsSync(destination)) throw new Error('Save the invoice PDF first (Save PDF file button)')
    shell.showItemInFolder(destination)
    return destination
  })
  register('sales:openInvoicesFolder', sales, async () => {
    const folder = invoicesFolderPath(app)
    fs.mkdirSync(folder, { recursive: true })
    const error = await shell.openPath(folder)
    if (error) throw new Error(error)
    return folder
  })

  const exportColumns = ['Product ID','SKU','Product Name','Main Category','Subcategory','Brand','Model','Compatible Models','Variant','Barcode','Buying Price','Selling Price','Quantity','Minimum Stock','Supplier','Warranty']
  const templateColumns = ['Product ID','SKU','Product Name','Main Category','Subcategory','Brand','Model','Compatible Models','Variant','Barcode','Buying Price','Selling Price','Quantity','Minimum Stock','Supplier','Warranty','Notes']
  const checksum = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const normalizeCompatibility = value => String(value ?? '')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/iPhone\s+/gi, 'iPhone ')
    .trim()
  const accessorySKU = (model, type) => {
    const base = model.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase()
    return `IPH-${base}-${type === 'Back Covers' ? 'BC' : 'TG'}`
  }
  const parseCSVRows = file => fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/)
    .filter(line => line.trim())
    .map(line => line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map(cell => {
      const value = cell.endsWith(',') ? cell.slice(0, -1) : cell
      return value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1).replace(/""/g, '"') : value
    }) || [])
  const findHeader = (rows, expected) => rows.findIndex(row => row.some(value => String(value ?? '').trim().toLowerCase() === expected))
  async function detectInventoryRows(file) {
    if (/\.csv$/i.test(file)) {
      const rows = parseCSVRows(file)
      const header = findHeader(rows, 'item id')
      if (header >= 0) return [['CSV', rows]]
      return [['CSV', rows]]
    }
    const { readSheet } = require('read-excel-file/node')
    const workbooks = [
      ['Mobile Stock', 'Mobile Stock'],
      ['PC Stock', 'PC Stock'],
      ['Accessories Stock', 'Accessories Stock'],
      ['BISHOP TECHNOLOGIES | iPhone Accessories', 'iPhone Accessories']
    ]
    const found = []
    for (const [sheet] of workbooks) {
      try {
        const rows = await readSheet(file, sheet)
        if (rows?.length) found.push([sheet, rows])
      } catch {}
    }
    if (!found.length) {
      try {
        const rows = await readSheet(file, 1)
        if (rows?.length) found.push(['All Products', rows])
      } catch {}
    }
    return found
  }
  register('spreadsheet:export', manage, async ({ kind, category = '', from, to, budget, template }) => {
    const userId = getUser().id
    const writeExcel = require('write-excel-file/node').default
    let headers, data
    if (kind === 'inventory') {
      headers = template ? templateColumns : exportColumns
      data = template ? [] : rows(`SELECT p.external_id,p.sku,p.name,p.category,c.name,p.brand,p.model,p.compatible_models,p.variant,p.barcode,
        p.buying_price,p.selling_price,p.quantity,p.min_quantity,s.name,p.warranty_months
        FROM products p LEFT JOIN product_categories c ON c.id=p.category_id
        LEFT JOIN suppliers s ON s.id=p.supplier_id
        WHERE p.archived=0 AND (?='' OR p.category=? OR c.name=? OR c.root_key=?)
        ORDER BY p.name`, category, category, category, category.toLowerCase()).map(Object.values)
    } else if (kind === 'report') {
      headers = ['Metric','Value']
      data = Object.entries(report(from, to)).map(([key, value]) => [label(key), value])
    } else if (kind === 'restock') {
      const result = restock(budget)
      headers = ['Product','SKU','Available','Buy','Unit cost (LKR)','Total (LKR)','Priority']
      data = result.recommendations.map(item => [item.name,item.sku,item.quantity,item.recommend,item.unitCost,item.cost,item.priority])
      data.push([], ['Budget', result.budget], ['Remaining', result.remaining], ['Missing buying prices', result.missing.join(', ')])
    } else throw new Error('Select a valid Excel export')
    const header = headers.map(value => ({ value, fontWeight: 'bold', color: '#FFFFFF', backgroundColor: '#2563EB' }))
    const cells = data.map(row => row.map(value => value == null ? null : { value }))
    const todayStamp = new Date().toISOString().slice(0, 10)
    const result = await dialog.showSaveDialog({ defaultPath: (template ? 'Bishop_POS_Inventory_Template.xlsx' : 'Bishop_POS_Inventory_' + todayStamp + '.xlsx'),
      filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }] })
    if (result.canceled || !result.filePath) return false
    const bytes = await writeExcel([header, ...cells], { sheet: label(kind), columns: headers.map(() => ({ width: 23 })) }).toBuffer()
    if (getUser()?.id !== userId) throw new Error('Sign in again to continue')
    auth.requirePassword()
    atomicWrite(result.filePath, bytes)
    return true
  })
  register('spreadsheet:import', manage, async () => {
    const userId = getUser().id
    const selection = await dialog.showOpenDialog({ title: 'Import inventory from Excel',
      properties: ['openFile','multiSelections'],
      filters: [{ name: 'Inventory workbooks', extensions: ['xlsx','csv'] }] })
    if (selection.canceled || !selection.filePaths.length) return null
    for (const file of selection.filePaths) {
      if (fs.statSync(file).size > 12_000_000) throw new Error('Choose an inventory file smaller than 12 MB')
    }
    const confirmation = await dialog.showMessageBox({ type: 'question', title: 'Import inventory',
      message: 'Import the selected inventory workbooks?', detail: 'The updated iPhone workbook is preferred. Existing products and quantities are checked for duplicates; blank values are not used to overwrite stock.',
      buttons: ['Cancel', 'Import products'], defaultId: 0, cancelId: 0 })
    if (confirmation.response !== 1) return null
    const preparedFiles = []
    const importFiles = selection.filePaths.slice().sort((a,b) => {
      const rank = file => /Updated/i.test(file) ? 0 : /iPhone|Accessories/i.test(file) ? 1 : 2
      return rank(a) - rank(b)
    })
    for (const file of importFiles) preparedFiles.push([file, await detectInventoryRows(file)])
    if (getUser()?.id !== userId) throw new Error('Sign in again to continue')
    auth.requirePassword()
    return tx(() => {
      let added = 0
      let updated = 0
      const skipped = []
      const sources = []
      for (const [file, groups] of preparedFiles) {
        const fileName = file.replace(/^.*[\\/]/, '')
        sources.push(fileName)
        for (const [sheetName, rows] of groups) {
          if (!rows?.length) continue
          const legacyNameHeader = findHeader(rows, 'name')
          const legacyHeaders = legacyNameHeader >= 0 ? rows[legacyNameHeader].map(value => String(value ?? '').trim()) : []
          if (legacyNameHeader >= 0 && legacyHeaders.includes('sku') && legacyHeaders.includes('category')) {
            for (let index = legacyNameHeader + 1; index < rows.length; index++) {
              const row = rows[index]
              if (!row?.some(value => value !== null && value !== undefined && String(value).trim())) continue
              const values = Object.fromEntries(legacyHeaders.map((key, i) => [key, row[i]]))
              try {
                const name = required(values.name, 'product name', 150)
                const sku = required(String(values.sku ?? ''), 'SKU', 60)
                const barcode = values.barcode == null ? null : text(String(values.barcode), 'barcode', 80) || null
                const category = String(values.category ?? '')
                if (!['Computer','Mobile','Other'].includes(category)) throw new Error('invalid inventory section')
                if (one('SELECT id FROM products WHERE sku=? COLLATE NOCASE OR (? IS NOT NULL AND barcode=? COLLATE NOCASE)', sku, barcode, barcode)) {
                  skipped.push('Row ' + (index + 1) + ' · duplicate SKU or barcode')
                  continue
                }
                const quantity = values.quantity === null || values.quantity === undefined || values.quantity === '' ? null : integer(values.quantity, 'quantity')
                const buying = values.buyingPrice === null || values.buyingPrice === undefined || values.buyingPrice === '' ? 0 : minor(values.buyingPrice, 'buying price')/100
                const selling = values.sellingPrice === null || values.sellingPrice === undefined || values.sellingPrice === '' ? 0 : minor(values.sellingPrice, 'selling price')/100
                const result = run(`INSERT INTO products(name,sku,barcode,category,buying_price,selling_price,quantity,min_quantity,
                  warranty_months,brand,model,description,location,created_at,updated_at,external_id,category_id,category_review)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                  name, sku, barcode, category, buying, selling, quantity ?? 0,
                  values.minQuantity === null || values.minQuantity === undefined || values.minQuantity === '' ? 3 : integer(values.minQuantity, 'minimum stock'),
                  values.warrantyMonths === null || values.warrantyMonths === undefined || values.warrantyMonths === '' ? 0 : integer(values.warrantyMonths, 'warranty'),
                  text(String(values.brand ?? ''), 'brand', 80) || null, text(String(values.model ?? ''), 'model', 80) || null,
                  text(String(values.description ?? ''), 'description', 1000) || null, text(String(values.location ?? ''), 'location', 80) || null,
                  now(), now(), null, null, 0)
                if (quantity !== null && quantity > 0) run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
                  result.lastInsertRowid, quantity, 'Excel initial import', sku, now())
                added++
              } catch (error) { skipped.push('Row ' + (index + 1) + ' · ' + error.message) }
            }
            continue
          }
          const itemHeader = findHeader(rows, 'item id')
          if (itemHeader >= 0) {
            const headers = rows[itemHeader].map(value => String(value ?? '').trim())
            for (let index = itemHeader + 1; index < rows.length; index++) {
              const row = rows[index]
              if (!row?.some(value => value !== null && value !== undefined && String(value).trim())) continue
              const values = Object.fromEntries(headers.map((key, i) => [key, row[i]]))
              const externalId = String(values['Item ID'] ?? '').trim()
              const name = String(values['Item Name'] ?? '').trim()
              if (!externalId || !name) continue
              try {
                const quantityValue = values.Quantity
                const quantity = quantityValue === null || quantityValue === undefined || quantityValue === '' ? null : integer(quantityValue, 'quantity')
                const detail = String(values['Cable Type / Detail'] ?? '').trim()
                const sourceCategory = String(values.Category ?? '').trim()
                const suggestion = suggestCategory({ name, detail, sourceCategory, legacy: sheetName.includes('Mobile') ? 'Mobile' : 'Computer' })
                const rootKey = suggestion.root
                const categoryId = one('SELECT id FROM product_categories WHERE name=? COLLATE NOCASE', suggestion.subcategory)?.id
                    ?? one('SELECT id FROM product_categories WHERE root_key=?', rootKey)?.id
                const legacyCategory = rootKey === 'computer' ? 'Computer' : rootKey === 'phones' || rootKey === 'mobile' ? 'Mobile' : 'Other'
                const sku = externalId
                const existing = one('SELECT * FROM products WHERE external_id=? COLLATE NOCASE OR sku=? COLLATE NOCASE', externalId, sku)
                if (existing) {
                if (quantity !== null && !/iPhone_Accessories_Stock\.xlsx$/i.test(fileName)) {
                    const before = existing.quantity ?? null
                    if (before !== quantity) {
                      run('UPDATE products SET quantity=?,updated_at=? WHERE id=?', quantity, now(), existing.id)
                      run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
                        existing.id, quantity - (before ?? 0), 'Excel stock import', externalId, now())
                      updated++
                    }
                  }
                  continue
                }
                const standardNameHeader = findHeader(rows, 'product name')
                if (standardNameHeader >= 0) {
                  const headers = rows[standardNameHeader].map(value => String(value ?? '').trim())
                  for (let index = standardNameHeader + 1; index < rows.length; index++) {
                    const row = rows[index]
                    if (!row?.some(value => value !== null && value !== undefined && String(value).trim())) continue
                    const values = Object.fromEntries(headers.map((key, i) => [key, row[i]]))
                    const name = String(values['Product Name'] ?? '').trim()
                    if (!name) continue
                    try {
                      const externalId = String(values['Product ID'] ?? '').trim() || null
                      const sku = String(values.SKU ?? '').trim() || ('SKU-' + crypto.randomBytes(4).toString('hex').toUpperCase())
                      if (one('SELECT id FROM products WHERE (? IS NOT NULL AND external_id=? COLLATE NOCASE) OR sku=? COLLATE NOCASE',
                        externalId, externalId, sku)) continue
                      const main = String(values['Main Category'] ?? '').trim()
                      const sub = String(values.Subcategory ?? '').trim()
                      const root = main === 'Computer & Laptop' ? 'computer' : main === 'Mobile Phones' ? 'phones'
                        : main === 'Spare Parts & Components' ? 'parts' : main === 'Tools & Other Accessories' ? 'tools' : 'mobile'
                      const legacy = root === 'computer' ? 'Computer' : root === 'phones' || root === 'mobile' ? 'Mobile' : 'Other'
                      const categoryId = sub ? one('SELECT id FROM product_categories WHERE name=? COLLATE NOCASE', sub)?.id : null
                      const quantity = values.Quantity === null || values.Quantity === undefined || values.Quantity === '' ? null : integer(values.Quantity, 'quantity')
                      const result = run(`INSERT INTO products(name,sku,category,brand,model,buying_price,selling_price,wholesale_price,quantity,
                        min_quantity,warranty_months,description,location,barcode,archived,created_at,updated_at,external_id,category_id,
                        compatible_models,variant,supplier_id,notes,source_file,source_sheet,source_category,source_detail,category_review)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                        name, sku, legacy, text(String(values.Brand ?? ''), 'brand', 80) || null,
                        text(String(values.Model ?? ''), 'model', 80) || null,
                        values['Buying Price'] === null || values['Buying Price'] === undefined || values['Buying Price'] === '' ? 0 : minor(values['Buying Price'], 'buying price')/100,
                        values['Selling Price'] === null || values['Selling Price'] === undefined || values['Selling Price'] === '' ? 0 : minor(values['Selling Price'], 'selling price')/100,
                        0, quantity ?? 0, values['Minimum Stock'] === null || values['Minimum Stock'] === undefined || values['Minimum Stock'] === '' ? 3 : integer(values['Minimum Stock'], 'minimum stock'),
                        values.Warranty === null || values.Warranty === undefined || values.Warranty === '' ? null : integer(values.Warranty, 'warranty'),
                        null, null, text(String(values.Barcode ?? ''), 'barcode', 80) || null, 0, now(), now(),
                        externalId, categoryId, text(String(values['Compatible Models'] ?? ''), 'compatible models', 500) || null,
                        text(String(values.Variant ?? ''), 'variant', 100) || null, null,
                        text(String(values.Notes ?? ''), 'notes', 1000) || null, fileName, sheetName, main, sub, 0)
                      if (quantity !== null && quantity > 0) run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
                        result.lastInsertRowid, quantity, 'Excel initial import', externalId || sku, now())
                      added++
                    } catch (error) { skipped.push('Row ' + (index + 1) + ' · ' + error.message) }
                  }
                  continue
                }
                const result = run(`INSERT INTO products(name,sku,category,brand,model,buying_price,selling_price,quantity,min_quantity,
                  warranty_months,description,location,archived,created_at,updated_at,external_id,category_id,
                  compatible_models,variant,notes,source_file,source_sheet,source_category,source_detail,category_review)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                  name, sku, legacyCategory, null, detail || null, 0, 0, quantity ?? 0, 3, null, null, null, 0, now(), now(),
                  externalId, categoryId, null, null, null, fileName, sheetName, sourceCategory, detail || null, suggestion.review ? 1 : 0)
                if (quantity !== null && quantity > 0) run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
                  result.lastInsertRowid, quantity, 'Excel initial import', externalId, now())
                added++
              } catch (error) { skipped.push('Row ' + (index + 1) + ' · ' + error.message) }
            }
            continue
          }
          const modelHeader = findHeader(rows, 'iphone model')
          if (modelHeader >= 0) {
            const headers = rows[modelHeader].map(value => String(value ?? '').trim())
            for (let index = modelHeader + 1; index < rows.length; index++) {
              const row = rows[index]
              if (!row?.some(value => value !== null && value !== undefined && String(value).trim())) continue
              const values = Object.fromEntries(headers.map((key, i) => [key, row[i]]))
              const model = normalizeCompatibility(values['iPhone Model'])
              if (!model || /^model source/i.test(model)) continue
              const coverQuantity = values['Stock Qty'] === undefined || values['Stock Qty'] === null || values['Stock Qty'] === ''
                ? null : integer(values['Stock Qty'], 'back cover quantity')
              const coverPrice = values['Price (Rs.)'] === undefined || values['Price (Rs.)'] === null || values['Price (Rs.)'] === ''
                ? null : minor(values['Price (Rs.)'], 'back cover price') / 100
              for (const [type, quantity, price, suffix] of [
                ['Back Covers', coverQuantity, coverPrice, 'BC'],
                ['Tempered Glass', null, null, 'TG']
              ]) {
                const productName = `${model} ${type === 'Back Covers' ? 'Back Cover' : 'Tempered Glass'}`
                const sku = accessorySKU(model, type)
                const externalId = `IPH-${model.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toUpperCase()}-${suffix}`
                try {
                  const existing = one('SELECT * FROM products WHERE external_id=? COLLATE NOCASE OR sku=? COLLATE NOCASE', externalId, sku)
                  if (existing) {
                    if (type === 'Back Covers' && quantity !== null) {
                      const before = existing.quantity ?? null
                      if (before !== quantity) {
                        run('UPDATE products SET quantity=?,selling_price=?,updated_at=? WHERE id=?',
                          quantity, price ?? existing.selling_price, now(), existing.id)
                        run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
                          existing.id, quantity - (before ?? 0), 'Excel iPhone stock import', externalId, now())
                        updated++
                      }
                    }
                    continue
                  }
                  const categoryId = one('SELECT id FROM product_categories WHERE name=? COLLATE NOCASE', type)?.id
                  const result = run(`INSERT INTO products(name,sku,category,brand,model,buying_price,selling_price,quantity,min_quantity,
                    warranty_months,description,location,archived,created_at,updated_at,external_id,category_id,
                    compatible_models,accessory_type,variant,notes,source_file,source_sheet,source_category,source_detail,category_review)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                    productName, sku, 'Mobile', 'Apple', model, 0, price ?? 0, quantity ?? 0, 3, null, null, null, 0, now(), now(),
                    externalId, categoryId, model, type, null, null, fileName, 'Accessories Stock', 'iPhone Accessories', model, 0)
                  if (type === 'Back Covers' && quantity !== null && quantity > 0) run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
                    result.lastInsertRowid, quantity, 'Excel iPhone initial import', externalId, now())
                  added++
                } catch (error) { skipped.push('iPhone row ' + (index + 1) + ' · ' + error.message) }
              }
            }
          }
        }
      }
      const importRecord = run(`INSERT INTO inventory_imports(created_at,user_id,operator,mode,sources,summary,backup_name)
        VALUES (?,?,?,?,?,?,?)`, now(), getUser().id, getUser().name, 'Add New Products Only',
        JSON.stringify(sources), JSON.stringify({ added, updated, skipped: skipped.length }), 'pre-import-' + now().replace(/[:.]/g,'-'))
      for (const file of importFiles) {
        const checksumValue = checksum(file)
        run('INSERT OR IGNORE INTO inventory_import_files(import_id,checksum,worksheet,mode) VALUES (?,?,?,?)',
          importRecord.lastInsertRowid, checksumValue, 'All detected worksheets', 'Add New Products Only')
      }
      audit('Inventory imported', added + ' products added, ' + updated + ' quantities updated')
      return { added, updated, skipped }
    })
  })

  // ---- Price Management: repair services, import preview/apply, history ----
  const priceCellMinor = value => {
    if (value === null || value === undefined || String(value).trim() === '') return null
    const cleaned = String(value).replace(/rs\.?/i, '').replace(/,/g, '').trim()
    const parsed = Number(cleaned)
    if (!Number.isFinite(parsed) || parsed < 0) return 'invalid'
    return Math.round(parsed * 100)
  }
  const priceHeaderIndex = (headers, aliases) => {
    const normalized = headers.map(value => String(value ?? '').trim().toLowerCase())
    for (const alias of aliases) {
      const index = normalized.indexOf(alias)
      if (index >= 0) return index
    }
    return -1
  }
  async function readPriceRows(file) {
    if (/\.csv$/i.test(file)) return parseCSVRows(file)
    const { readSheet } = require('read-excel-file/node')
    return await readSheet(file, 1)
  }
  const PRICE_KINDS = ['products', 'services', 'spareParts']
  function buildPricePreview(kind, rawRows) {
    if (!rawRows?.length) throw new Error('The selected file has no rows')
    const headerRowIndex = rawRows.findIndex(row => row?.some(value => ['product id', 'sku', 'service code', 'code', 'id'].includes(String(value ?? '').trim().toLowerCase())))
    if (headerRowIndex < 0) throw new Error('No recognizable price header row was found (product ID / SKU or service code)')
    const headers = rawRows[headerRowIndex].map(value => String(value ?? '').trim())
    const isService = kind === 'services'
    const columns = isService ? {
      key: priceHeaderIndex(headers, ['service code', 'code', 'id']),
      name: priceHeaderIndex(headers, ['service name', 'name']),
      category: priceHeaderIndex(headers, ['category']),
      standard: priceHeaderIndex(headers, ['standard price', 'selling price', 'price']),
      min: priceHeaderIndex(headers, ['min price', 'minimum price']),
      max: priceHeaderIndex(headers, ['max price', 'maximum price']),
      duration: priceHeaderIndex(headers, ['duration (minutes)', 'duration minutes', 'duration']),
      notes: priceHeaderIndex(headers, ['notes'])
    } : {
      id: priceHeaderIndex(headers, ['product id', 'item id', 'id']),
      sku: priceHeaderIndex(headers, ['sku']),
      buying: priceHeaderIndex(headers, ['buying price', 'cost price', 'cost']),
      selling: priceHeaderIndex(headers, ['selling price', 'price']),
      wholesale: priceHeaderIndex(headers, ['wholesale price', 'wholesale'])
    }
    if (isService && columns.key < 0) throw new Error('Add a Service Code column')
    if (!isService && columns.id < 0 && columns.sku < 0) throw new Error('Add a Product ID or SKU column')
    if (isService && columns.standard < 0) throw new Error('Add a Standard Price column')
    if (!isService && columns.selling < 0 && columns.buying < 0 && columns.wholesale < 0) throw new Error('Add at least one price column (buying / selling / wholesale)')
    const val = (row, index) => index >= 0 ? row[index] : undefined
    const seen = new Set()
    const preview = []
    for (let index = headerRowIndex + 1; index < rawRows.length; index++) {
      const row = rawRows[index] || []
      if (!row.some(value => value !== null && value !== undefined && String(value).trim() !== '')) continue
      const rowNo = index + 1
      const errors = []
      if (isService) {
        const code = String(val(row, columns.key) ?? '').trim()
        const name = String(val(row, columns.name) ?? '').trim()
        const standard = priceCellMinor(val(row, columns.standard))
        const minPrice = priceCellMinor(val(row, columns.min))
        const maxPrice = priceCellMinor(val(row, columns.max))
        if (!code) errors.push('Missing service code')
        if (code && seen.has(code.toLowerCase())) errors.push('Duplicate service code in file')
        if (code) seen.add(code.toLowerCase())
        if (standard === 'invalid') errors.push('Invalid standard price')
        if (minPrice === 'invalid') errors.push('Invalid minimum price')
        if (maxPrice === 'invalid') errors.push('Invalid maximum price')
        if (typeof standard === 'number' && typeof minPrice === 'number' && minPrice > standard) errors.push('Minimum price exceeds standard price')
        if (typeof standard === 'number' && typeof maxPrice === 'number' && maxPrice > 0 && standard > maxPrice) errors.push('Standard price exceeds maximum price')
        const existing = code ? one('SELECT * FROM repair_services WHERE code=? COLLATE NOCASE', code) : null
        const newValues = {
          code, name: name || existing?.name || '', category: String(val(row, columns.category) ?? existing?.category ?? 'General').trim() || 'General',
          standard_minor: standard === 'invalid' || standard === null ? (existing?.standard_price_minor ?? 0) : standard,
          min_minor: minPrice === 'invalid' || minPrice === null ? (existing?.min_price_minor ?? 0) : minPrice,
          max_minor: maxPrice === 'invalid' || maxPrice === null ? (existing?.max_price_minor ?? 0) : maxPrice,
          duration_minutes: Number(val(row, columns.duration)) || existing?.duration_minutes || 0,
          notes: String(val(row, columns.notes) ?? existing?.notes ?? '')
        }
        const changed = !existing || existing.name !== newValues.name || existing.category !== newValues.category ||
          existing.standard_price_minor !== newValues.standard_minor || existing.min_price_minor !== newValues.min_minor ||
          existing.max_price_minor !== newValues.max_minor || existing.duration_minutes !== newValues.duration_minutes
        if (!existing && !name) errors.push('New service needs a service name')
        if (!existing && standard === null) errors.push('New service needs a standard price')
        preview.push({ rowNo, entityKey: code, label: name || existing?.name || code || ('Row ' + rowNo),
          action: errors.length ? 'Error' : existing ? (changed ? 'Update' : 'No change') : 'Create',
          status: errors.length ? 'Error' : changed ? 'Ready' : 'Unchanged', errors,
          old: existing ? { name: existing.name, category: existing.category, standard_minor: existing.standard_price_minor,
            min_minor: existing.min_price_minor, max_minor: existing.max_price_minor, duration_minutes: existing.duration_minutes } : {},
          next: newValues, entityId: existing?.id || null })
      } else {
        const idRaw = columns.id >= 0 ? String(val(row, columns.id) ?? '').trim() : ''
        const sku = columns.sku >= 0 ? String(val(row, columns.sku) ?? '').trim() : ''
        const key = idRaw || sku
        const buying = priceCellMinor(val(row, columns.buying))
        const selling = priceCellMinor(val(row, columns.selling))
        const wholesale = priceCellMinor(val(row, columns.wholesale))
        if (!key) errors.push('Missing product ID / SKU')
        if (key && seen.has(key.toLowerCase())) errors.push('Duplicate product key in file')
        if (key) seen.add(key.toLowerCase())
        if (buying === 'invalid') errors.push('Invalid buying price')
        if (selling === 'invalid') errors.push('Invalid selling price')
        if (wholesale === 'invalid') errors.push('Invalid wholesale price')
        if (kind === 'spareParts' && selling === null) errors.push('Spare-part rows need a selling price')
        let product = null
        if (/^\d+$/.test(idRaw)) product = one('SELECT * FROM products WHERE id=? AND archived=0', Number(idRaw))
        if (!product && sku) product = one('SELECT * FROM products WHERE sku=? COLLATE NOCASE AND archived=0', sku)
        if (!product && (idRaw || sku)) errors.push('Product not found for ' + key)
        const next = {}
        if (typeof buying === 'number') next.buying_minor = buying
        if (typeof selling === 'number') next.selling_minor = selling
        if (typeof wholesale === 'number') next.wholesale_minor = wholesale
        if (!Object.keys(next).length && !errors.length) errors.push('No price columns provided for this row')
        const changed = product && Object.entries(next).some(([field, value]) =>
          product[{ buying_minor: 'buying_price', selling_minor: 'selling_price', wholesale_minor: 'wholesale_price' }[field]] * 100 !== value)
        preview.push({ rowNo, entityKey: key, label: product?.name || sku || key || ('Row ' + rowNo),
          action: errors.length ? 'Error' : changed ? 'Update' : 'No change',
          status: errors.length ? 'Error' : changed ? 'Ready' : 'Unchanged', errors,
          old: product ? { buying_minor: Math.round(product.buying_price * 100), selling_minor: Math.round(product.selling_price * 100),
            wholesale_minor: Math.round((product.wholesale_price || 0) * 100) } : {},
          next, entityId: product?.id || null })
      }
    }
    return preview
  }
  const recordPriceChange = (entityType, entityId, entityLabel, field, oldMinor, newMinor, batchId, details) => run(
    'INSERT INTO price_change_history(entity_type,entity_id,entity_label,field,old_minor,new_minor,batch_id,user_id,details,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    entityType, entityId, entityLabel, field, oldMinor, newMinor, batchId, getUser().id, details, now())

  register('prices:services', staff, () => rows('SELECT * FROM repair_services ORDER BY category,name,code'))
  register('prices:serviceSave', manage, p => tx(() => {
    const code = required(p.code, 'service code', 60)
    const name = required(p.name, 'service name', 150)
    const standard = minor(p.standardPrice || 0, 'standard price')
    const minPrice = minor(p.minPrice || 0, 'minimum price')
    const maxPrice = minor(p.maxPrice || 0, 'maximum price')
    if (minPrice > standard) throw new Error('Minimum price cannot exceed the standard price')
    if (maxPrice > 0 && standard > maxPrice) throw new Error('Standard price cannot exceed the maximum price')
    const existing = p.id ? one('SELECT * FROM repair_services WHERE id=?', integer(p.id, 'service ID')) : null
    if (p.id && !existing) throw new Error('Repair service not found')
    const duplicate = one('SELECT id FROM repair_services WHERE code=? COLLATE NOCASE AND id<>?', code, existing?.id || 0)
    if (duplicate) throw new Error('That service code is already used')
    const duration = integer(p.durationMinutes || 0, 'duration minutes', 0, 100000)
    const active = p.active === undefined ? (existing?.active ?? 1) : (p.active ? 1 : 0)
    let serviceId = existing?.id
    if (existing) {
      run('UPDATE repair_services SET code=?,name=?,category=?,standard_price_minor=?,min_price_minor=?,max_price_minor=?,duration_minutes=?,notes=?,active=?,updated_at=? WHERE id=?',
        code, name, text(p.category || 'General', 'category', 80), standard, minPrice, maxPrice, duration,
        text(p.notes || '', 'notes', 1000), active, now(), existing.id)
      if (existing.standard_price_minor !== standard) recordPriceChange('Repair Service', existing.id, name, 'standard_price', existing.standard_price_minor, standard, null, 'Service price edited')
    } else {
      serviceId = run('INSERT INTO repair_services(code,name,category,standard_price_minor,min_price_minor,max_price_minor,duration_minutes,notes,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        code, name, text(p.category || 'General', 'category', 80), standard, minPrice, maxPrice, duration,
        text(p.notes || '', 'notes', 1000), active, now(), now()).lastInsertRowid
      recordPriceChange('Repair Service', serviceId, name, 'standard_price', null, standard, null, 'Service created')
    }
    audit(existing ? 'Repair service price updated' : 'Repair service created', code + ' · ' + name)
    return serviceId
  }))
  register('prices:export', manage, async ({ kind, template = false }) => {
    if (!PRICE_KINDS.includes(kind)) throw new Error('Select a price list to export')
    const userId = getUser().id
    const writeExcel = require('write-excel-file/node').default
    let headers, data
    if (kind === 'services') {
      headers = ['Service Code', 'Service Name', 'Category', 'Standard Price', 'Min Price', 'Max Price', 'Duration (Minutes)', 'Notes']
      data = template ? [] : rows('SELECT code,name,category,standard_price_minor,min_price_minor,max_price_minor,duration_minutes,notes FROM repair_services ORDER BY category,name')
        .map(service => [service.code, service.name, service.category, service.standard_price_minor/100, service.min_price_minor/100,
          service.max_price_minor/100 || '', service.duration_minutes || '', service.notes])
    } else if (kind === 'spareParts') {
      headers = ['Product ID', 'SKU', 'Spare Part Name', 'Selling Price']
      data = template ? [] : rows("SELECT id,sku,name,selling_price FROM products WHERE archived=0 AND category IN ('Computer','Mobile') ORDER BY name")
        .map(product => [product.id, product.sku, product.name, product.selling_price])
    } else {
      headers = ['Product ID', 'SKU', 'Product Name', 'Buying Price', 'Selling Price', 'Wholesale Price']
      data = template ? [] : rows('SELECT id,sku,name,buying_price,selling_price,wholesale_price FROM products WHERE archived=0 ORDER BY name')
        .map(product => [product.id, product.sku, product.name, product.buying_price, product.selling_price, product.wholesale_price || ''])
    }
    const header = headers.map(value => ({ value, fontWeight: 'bold', color: '#FFFFFF', backgroundColor: '#2563EB' }))
    const cells = data.map(row => row.map(value => value == null || value === '' ? null : { value }))
    const stamp = new Date().toISOString().slice(0, 10)
    const result = await dialog.showSaveDialog({ title: template ? 'Save price template' : 'Export prices',
      defaultPath: (template ? 'Bishop_' : 'Bishop_Prices_') + kind + (template ? '_Template_' : '_' + stamp + '_') + '.xlsx',
      filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }] })
    if (result.canceled || !result.filePath) return false
    const bytes = await writeExcel([header, ...cells], { sheet: 'Prices', columns: headers.map(() => ({ width: 24 })) }).toBuffer()
    if (getUser()?.id !== userId) throw new Error('Sign in again to continue')
    auth.requirePassword()
    atomicWrite(result.filePath, bytes)
    audit(template ? 'Price template downloaded' : 'Prices exported', kind)
    return true
  })
  register('prices:importPreview', manage, async ({ kind }) => {
    if (!PRICE_KINDS.includes(kind)) throw new Error('Select a price list to import')
    const selection = await dialog.showOpenDialog({ title: 'Import prices — choose spreadsheet',
      properties: ['openFile'], filters: [{ name: 'Price spreadsheets', extensions: ['xlsx', 'csv'] }] })
    if (selection.canceled || !selection.filePaths.length) return null
    const file = selection.filePaths[0]
    if (fs.statSync(file).size > 12_000_000) throw new Error('Choose a price file smaller than 12 MB')
    const previewRows = buildPricePreview(kind, await readPriceRows(file))
    const summary = { total: previewRows.length,
      ready: previewRows.filter(row => row.status === 'Ready').length,
      errors: previewRows.filter(row => row.status === 'Error').length,
      unchanged: previewRows.filter(row => row.status === 'Unchanged').length,
      creates: previewRows.filter(row => row.action === 'Create').length,
      fileName: path.basename(file) }
    const batchId = tx(() => {
      const batch = run('INSERT INTO price_import_batches(kind,source_name,status,summary_json,created_by,created_at) VALUES (?,?,?,?,?,?)',
        kind, path.basename(file), 'Preview', JSON.stringify(summary), getUser().id, now())
      for (const row of previewRows) run('INSERT INTO price_import_preview_rows(batch_id,row_no,entity_key,label,action,status,errors_json,old_json,new_json) VALUES (?,?,?,?,?,?,?,?,?)',
        batch.lastInsertRowid, row.rowNo, row.entityKey, row.label, row.action, row.status,
        JSON.stringify(row.errors), JSON.stringify(row.old), JSON.stringify(row.next))
      return batch.lastInsertRowid
    })
    audit('Price import preview created', kind + ' · ' + summary.ready + ' ready, ' + summary.errors + ' errors')
    return { batchId, kind, summary, rows: previewRows }
  })
  register('prices:importBatch', manage, ({ id }) => {
    const batch = one('SELECT * FROM price_import_batches WHERE id=?', integer(id, 'batch ID'))
    if (!batch) throw new Error('Import batch not found')
    return { ...batch, summary: JSON.parse(batch.summary_json || '{}'),
      rows: rows('SELECT * FROM price_import_preview_rows WHERE batch_id=? ORDER BY row_no', batch.id).map(row => ({ ...row,
        errors: JSON.parse(row.errors_json || '[]'), old: JSON.parse(row.old_json || '{}'), next: JSON.parse(row.new_json || '{}') })) }
  })
  register('prices:importBatches', manage, () => rows('SELECT b.*,u.name user FROM price_import_batches b LEFT JOIN users u ON u.id=b.created_by ORDER BY b.id DESC LIMIT 50')
    .map(batch => ({ ...batch, summary: JSON.parse(batch.summary_json || '{}') })))
  register('prices:importApply', manage, ({ id }) => tx(() => {
    const batch = one('SELECT * FROM price_import_batches WHERE id=?', integer(id, 'batch ID'))
    if (!batch) throw new Error('Import batch not found')
    if (batch.applied_at) throw new Error('This price import has already been applied')
    const previewRows = rows("SELECT * FROM price_import_preview_rows WHERE batch_id=? AND status='Ready' ORDER BY row_no", batch.id)
    let updated = 0, created = 0
    const failures = []
    for (const row of previewRows) {
      const next = JSON.parse(row.new_json || '{}')
      try {
        if (batch.kind === 'services') {
          const existing = one('SELECT * FROM repair_services WHERE code=? COLLATE NOCASE', row.entity_key)
          if (existing) {
            run('UPDATE repair_services SET name=?,category=?,standard_price_minor=?,min_price_minor=?,max_price_minor=?,duration_minutes=?,notes=?,updated_at=? WHERE id=?',
              next.name, next.category, next.standard_minor, next.min_minor, next.max_minor, next.duration_minutes, next.notes, now(), existing.id)
            if (existing.standard_price_minor !== next.standard_minor) recordPriceChange('Repair Service', existing.id, next.name, 'standard_price', existing.standard_price_minor, next.standard_minor, batch.id, 'Price import batch #' + batch.id)
            updated++
          } else {
            const inserted = run('INSERT INTO repair_services(code,name,category,standard_price_minor,min_price_minor,max_price_minor,duration_minutes,notes,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)',
              next.code, next.name, next.category, next.standard_minor, next.min_minor, next.max_minor, next.duration_minutes, next.notes, now(), now())
            recordPriceChange('Repair Service', inserted.lastInsertRowid, next.name, 'standard_price', null, next.standard_minor, batch.id, 'Price import batch #' + batch.id)
            created++
          }
        } else {
          const product = /^\d+$/.test(row.entity_key) ? one('SELECT * FROM products WHERE id=? AND archived=0', Number(row.entity_key)) : null
          const target = product || one('SELECT * FROM products WHERE sku=? COLLATE NOCASE AND archived=0', row.entity_key)
          if (!target) { failures.push('Row ' + row.row_no + ': product no longer exists'); continue }
          const fieldMap = { buying_minor: 'buying_price', selling_minor: 'selling_price', wholesale_minor: 'wholesale_price' }
          const assignments = [], values = []
          for (const [field, column] of Object.entries(fieldMap)) {
            if (next[field] === undefined) continue
            assignments.push(column + '=?'); values.push(next[field]/100)
            const oldMinor = Math.round((target[column] || 0) * 100)
            if (oldMinor !== next[field]) recordPriceChange(batch.kind === 'spareParts' ? 'Spare Part' : 'Product', target.id, target.name, column, oldMinor, next[field], batch.id, 'Price import batch #' + batch.id)
          }
          if (assignments.length) { run(`UPDATE products SET ${assignments.join(',')},updated_at=? WHERE id=?`, ...values, now(), target.id); updated++ }
        }
      } catch (error) { failures.push('Row ' + row.row_no + ': ' + error.message) }
    }
    const summary = { ...JSON.parse(batch.summary_json || '{}'), result: { updated, created, failed: failures.length, failures } }
    run("UPDATE price_import_batches SET status='Applied',summary_json=?,applied_at=? WHERE id=?", JSON.stringify(summary), now(), batch.id)
    audit('Prices imported', batch.kind + ' · ' + updated + ' updated, ' + created + ' created, ' + failures.length + ' failed')
    return { batchId: batch.id, updated, created, failed: failures.length, failures }
  }))
  register('prices:history', manage, ({ entityType = '' }) => rows(
    `SELECT h.*,u.name user FROM price_change_history h LEFT JOIN users u ON u.id=h.user_id
     WHERE (?='' OR h.entity_type=?) ORDER BY h.id DESC LIMIT 200`, entityType, entityType))
}

module.exports = { registerDocuments, invoiceFileName, invoiceDownloadPath, salesRegisterRow, appendSalesRegister, SALES_REGISTER_HEADER }
