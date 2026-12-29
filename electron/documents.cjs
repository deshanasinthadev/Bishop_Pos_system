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
const qrImage = async text => {
  try {
    const buffer = await require('bwip-js').toBuffer({ bcid: 'qrcode', text: String(text).slice(0, 900), scale: 4, includetext: false })
    return `<img class="qr-code" alt="Warranty QR code" src="data:image/png;base64,${buffer.toString('base64')}">`
  } catch { return '' }
}

function registerDocuments(api) {
  const { app, dialog, shell, register, rows, one, run, tx, required, text, minor, integer, now, audit, manage, service, sales, staff,
    localDay, getUser, auth, saleDetail, quoteDetail, warrantyDetail, findRepair, repairPaid, report, restock } = api

  async function document(payload = {}, presetPath = '') {
    const { kind, id, mode, from, to, budget, revision } = payload
    const role = getUser().role
    const business = Object.fromEntries(rows("SELECT key,value FROM settings WHERE key IN ('businessName','businessTagline','phone','whatsapp','email','address','invoiceFooter','receiptSize')").map(row => [row.key, row.value]))
    business.businessName ||= 'Bishop Technologies'
    business.businessTagline ||= 'Laptop Repairs | Computer Services | Mobile Repairs'
    business.phone ||= '072 748 4211'
    const sections = []
    const table = (headers, data) => sections.push(`<table><thead><tr>${headers.map(cell => `<th>${escape(cell)}</th>`).join('')}</tr></thead>
      <tbody>${data.map(row => `<tr>${row.map(cell => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
    const line = (label, value) => sections.push(`<p><strong>${escape(label)}</strong> ${escape(value)}</p>`)
    const heading = value => sections.push(`<h2>${escape(value)}</h2>`)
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
      line('Invoice', sale.invoice_no)
      line('Customer', [sale.customer || 'Walk-in customer', sale.whatsapp_number || sale.phone].filter(Boolean).join(' · '))
      line('Issued', date(sale.created_at))
      table(['Item', 'Serial number', 'Qty', 'Unit price', 'Discount', 'Amount'], sale.items.map(item => {
        const linked = warrantiesByItem.get(item.id) || []
        const serials = linked.map(warranty => warranty.serial_number).filter(Boolean)
        const itemSerials = Array.isArray(item.serial_numbers) ? item.serial_numbers : []
        return [[item.name, [item.brand, item.model].filter(Boolean).join(' ')].filter(Boolean).join(' — '),
          (serials.length ? serials : itemSerials).join(', ') || '—', item.quantity, currency(item.unit_price), currency(item.discount),
          currency(Math.round(Number(item.unit_price || 0)*100) * Number(item.quantity || 0)/100 - Number(item.discount || 0))]
      }))
      line('Subtotal', currency(sale.subtotal))
      line('Invoice discount', currency(sale.discount))
      line('Service charge', currency(sale.service_charge))
      if (sale.returns?.length) table(['Returned item', 'Qty', 'Credit', 'Refund'], sale.returns.map(item => [item.name, item.quantity, currency(item.amount_minor/100), currency(item.refund_minor/100)]))
      if (sale.payments?.length) table(['Payment method', 'Amount', 'Date'], sale.payments.map(payment => [payment.method, currency(payment.amount), date(payment.created_at)]))
      line('Total', currency(sale.netTotal))
      line('Paid', currency(sale.netPaid))
      line('Balance', currency(sale.netTotal-sale.netPaid))
      line('Payment', sale.payment_method)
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
      line('Total', currency(selected.total_minor/100))
      if (selected.notes) line('Notes', selected.notes)
    } else if (kind === 'repair' || kind === 'repair-payment') {
      if (!service.includes(role)) throw new Error('Repair access is restricted')
      const payment = kind === 'repair-payment' && one('SELECT * FROM repair_payments WHERE id=?', integer(id, 'payment ID'))
      if (kind === 'repair-payment' && !payment) throw new Error('Payment not found')
      const job = findRepair(payment ? payment.repair_id : id)
      title = payment ? 'Repair payment receipt' : 'Repair job receipt'
      reference = job.job_no
      const customer = job.customer_id && one('SELECT name,phone FROM customers WHERE id=?', job.customer_id)
      if (customer) line('Customer', customer.name + ' · ' + customer.phone)
      line('Device', [job.device_type, job.brand, job.model, job.serial_number].filter(Boolean).join(' · '))
      if (payment) {
        line('Receipt', 'PAY-' + payment.id)
        line('Date', date(payment.created_at))
        line(payment.kind + ' · ' + payment.method, currency(payment.amount_minor/100))
      } else {
        line('Reported fault', job.reported_fault)
        line('Condition', job.physical_condition)
        line('Accessories', job.accessories)
        line('Status', job.status)
        if (job.expected_date) line('Expected date', date(job.expected_date))
      }
      line('Total', currency(job.final_cost || job.estimated_cost))
      line('Balance', currency(Math.max(0, (job.final_cost || job.estimated_cost)-repairPaid(job.id)/100)))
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
      const header = thermal
        ? `<h1>${escape(business.businessName)}</h1>`
        : `<div class="brand-band"><div><h1>${escape(business.businessName)}</h1><p>${escape(business.businessTagline)}</p></div><div class="brand-contact"><strong>${escape(business.phone)}</strong>${business.email ? `<span>${escape(business.email)}</span>` : ''}</div></div>`
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title><style>
        @page{margin:${thermal ? '3mm' : '13mm'}}body{font: ${thermal ? 10 : 13}px Arial,sans-serif;color:#0f172a;margin:0}
        body.a4{background:#fff}h1{font-size:${thermal ? 16 : 25}px;margin:0 0 6px}h2{font-size:${thermal ? 13 : 17}px;margin:14px 0 8px;color:#172554}
        h3{font-size:14px;margin:12px 0 6px;color:#3730a3}p{margin:7px 0;white-space:pre-wrap}table{border-collapse:collapse;width:100%;margin:12px 0;overflow:hidden;border-radius:8px}
        th,td{text-align:left;border-bottom:1px solid #dbeafe;padding:${thermal ? 3 : 7}px;overflow-wrap:anywhere}
        body.a4 th{background:linear-gradient(90deg,#0b1e4b,#1d4ed8 55%,#7c3aed);color:#fff}body.a4 td{color:#1e293b}
        tr{break-inside:avoid}img{max-width:100%}footer{margin-top:18px;border-top:2px solid #2563eb;padding-top:9px;color:#475569}
        .brand-band{display:flex;justify-content:space-between;gap:18px;align-items:flex-end;padding:18px 20px;border-radius:12px;color:#fff;background:linear-gradient(120deg,#081736,#164e9e 52%,#6d28d9);margin-bottom:18px}
        .brand-band h1{color:#fff;margin:0}.brand-band p{margin:5px 0 0;color:#dbeafe}.brand-contact{display:flex;flex-direction:column;align-items:flex-end;gap:3px;font-size:12px}
        .terms{border:1px solid #bfdbfe;background:#eff6ff;border-radius:10px;padding:10px 14px;margin:14px 0}.qr-block{text-align:center;border:1px solid #ddd6fe;background:#f5f3ff;border-radius:10px;padding:12px;margin:14px 0}
        .qr-code{width:150px;height:150px}.qr-block p{color:#475569;font-size:11px}
        </style></head><body class="${thermal ? 'thermal' : 'a4'}">${header}<h2>${escape(title)}</h2><p>${escape(reference)}</p>
        ${sections.join('')}<footer><strong>${escape(business.businessName)}</strong> · ${escape(business.phone)}${business.address ? ' · ' + escape(business.address) : ''}<br>${escape(business.invoiceFooter || '')}</footer></body></html>`
      await win.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(html))
      if (mode === 'pdf') atomicWrite(destination, await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true }))
      else await new Promise((resolve, reject) => win.webContents.print({
        pageSize: thermal ? { width: width*1000, height: 200000 } : 'A4', printBackground: true
      }, (success, reason) => success ? resolve() : reject(new Error(reason || 'Printing was cancelled'))))
      return true
    } finally { win.destroy() }
  }

  const label = key => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase())
  register('documents:output', staff, payload => document(payload))
  register('customers:whatsapp', service, async ({ id, message }) => {
    const job = findRepair(id)
    const customer = job.customer_id && one('SELECT phone,whatsapp_number FROM customers WHERE id=?', job.customer_id)
    const international = phoneInternational(customer?.whatsapp_number || customer?.phone)
    if (!international || international.length < 9) throw new Error('This customer needs a valid phone number')
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(required(message, 'message', 1200)))
    return true
  })
  register('sales:whatsapp', sales, async ({ id }) => {
    const sale = saleDetail(id)
    const international = phoneInternational(sale.whatsapp_number || sale.phone)
    if (!international || international.length < 9) throw new Error('This customer needs a valid WhatsApp number')
    const folder = path.join(app.getPath('documents'), 'Bishop Technologies', 'Invoices')
    fs.mkdirSync(folder, { recursive: true })
    const fileName = String(sale.invoice_no || 'invoice').replace(/[^a-zA-Z0-9-]+/g, '-') + '.pdf'
    const destination = path.join(folder, fileName)
    const generated = await document({ kind: 'invoice', id: sale.id, mode: 'pdf' }, destination)
    if (!generated) throw new Error('The invoice PDF could not be generated')
    const warrantyCodes = (sale.warranties || []).map(warranty => warranty.warranty_code || 'WAR-' + warranty.id).filter(Boolean)
    const message = [
      `Hello ${sale.customer || 'Customer'}, thank you for shopping with Bishop Technologies.`,
      `Your invoice ${sale.invoice_no} total is Rs. ${Number(sale.netTotal || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}.`,
      warrantyCodes.length ? `Warranty ID: ${warrantyCodes.join(', ')}` : '',
      'Your invoice PDF has been generated. Please attach the PDF file to this chat.',
      `Need help? Call us on ${one("SELECT value FROM settings WHERE key IN ('phone','whatsapp') ORDER BY CASE key WHEN 'phone' THEN 0 ELSE 1 END LIMIT 1")?.value || '072 748 4211'}.`].filter(Boolean).join('\n')
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(message))
    if (audit) audit('Invoice WhatsApp opened', sale.invoice_no + ' · ' + destination)
    return { pdfPath: destination, phone: international, message }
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
  const parseCSVRows = file => fs.readFileSync(file, 'utf8').split(/\r?\n/)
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
                const buying = values.buyingPrice === null || values.buyingPrice === undefined || values.buyingPrice === '' ? null : minor(values.buyingPrice, 'buying price')/100
                const selling = values.sellingPrice === null || values.sellingPrice === undefined || values.sellingPrice === '' ? null : minor(values.sellingPrice, 'selling price')/100
                const result = run(`INSERT INTO products(name,sku,barcode,category,buying_price,selling_price,quantity,min_quantity,
                  warranty_months,brand,model,description,location,created_at,updated_at,external_id,category_id,category_review)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                  name, sku, barcode, category, buying, selling, quantity,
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
                        values['Buying Price'] === null || values['Buying Price'] === undefined || values['Buying Price'] === '' ? null : minor(values['Buying Price'], 'buying price')/100,
                        values['Selling Price'] === null || values['Selling Price'] === undefined || values['Selling Price'] === '' ? null : minor(values['Selling Price'], 'selling price')/100,
                        null, quantity, values['Minimum Stock'] === null || values['Minimum Stock'] === undefined || values['Minimum Stock'] === '' ? 3 : integer(values['Minimum Stock'], 'minimum stock'),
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
                  name, sku, legacyCategory, null, detail || null, null, null, quantity, 3, null, null, null, 0, now(), now(),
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
                    productName, sku, 'Mobile', 'Apple', model, null, price, quantity, 3, null, null, null, 0, now(), now(),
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
}

module.exports = { registerDocuments }
