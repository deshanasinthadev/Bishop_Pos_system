const fs = require('node:fs')
const crypto = require('node:crypto')
const { atomicWrite } = require('./platform.cjs')
const { suggestCategory } = require('./product-categories.cjs')

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const currency = value => 'Rs. ' + Number(value).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const date = value => new Intl.DateTimeFormat('en-LK', { dateStyle: 'medium', timeZone: 'Asia/Colombo' }).format(new Date(value))

function registerDocuments(api) {
  const { dialog, shell, register, rows, one, run, tx, required, text, minor, integer, now, audit, manage, service, sales, staff,
    localDay, getUser, auth, saleDetail, quoteDetail, warrantyDetail, findRepair, repairPaid, report, restock } = api

  async function document({ kind, id, mode, from, to, budget, revision }) {
    const role = getUser().role
    const business = Object.fromEntries(rows("SELECT key,value FROM settings WHERE key IN ('businessName','invoiceFooter','receiptSize')").map(row => [row.key, row.value]))
    const sections = []
    const table = (headers, data) => sections.push(`<table><thead><tr>${headers.map(cell => `<th>${escape(cell)}</th>`).join('')}</tr></thead>
      <tbody>${data.map(row => `<tr>${row.map(cell => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
    const line = (label, value) => sections.push(`<p><strong>${escape(label)}</strong> ${escape(value)}</p>`)
    let title, reference
    if (kind === 'invoice') {
      if (!sales.includes(role)) throw new Error('Invoice access is restricted')
      const sale = saleDetail(id)
      title = mode === 'thermal' ? 'Sales receipt' : 'Sales invoice'
      reference = sale.invoice_no
      line('Customer', sale.customer || 'Walk-in customer')
      line('Issued', date(sale.created_at))
      table(['Item', 'Qty', 'Unit price', 'Discount'], sale.items.map(item => [item.name, item.quantity, currency(item.unit_price), currency(item.discount)]))
      line('Subtotal', currency(sale.subtotal))
      line('Invoice discount', currency(sale.discount))
      line('Service charge', currency(sale.service_charge))
      if (sale.returns.length) table(['Returned item', 'Qty', 'Credit', 'Refund'], sale.returns.map(item => [item.name, item.quantity, currency(item.amount_minor/100), currency(item.refund_minor/100)]))
      line('Total', currency(sale.netTotal))
      line('Paid', currency(sale.netPaid))
      line('Balance', currency(sale.netTotal-sale.netPaid))
      line('Payment', sale.payment_method)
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
      reference = 'WAR-' + warranty.id
      line('Coverage', warranty.kind + ' · ' + warranty.description)
      line('Customer', warranty.customer || 'Walk-in customer')
      line('Original record', warranty.invoice_no || warranty.job_no || '')
      line('Starts', date(warranty.starts_on))
      line('Expires', date(warranty.ends_on))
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
      const result = await dialog.showSaveDialog({ title: 'Save PDF', defaultPath: title + '-' + String(reference).replace(/[^a-zA-Z0-9-]+/g, '-') + '.pdf',
        filters: [{ name: 'PDF document', extensions: ['pdf'] }] })
      if (result.canceled || !result.filePath) return false
      destination = result.filePath
    }
    if (getUser()?.role !== role) throw new Error('Sign in again to continue')
    const { BrowserWindow } = require('electron')
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
    try {
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title><style>
        @page{margin:${thermal ? '3mm' : '14mm'}}body{font: ${thermal ? 10 : 13}px Arial,sans-serif;color:#0f172a;margin:0}
        h1{font-size:${thermal ? 16 : 25}px;margin:0 0 6px}h2{font-size:${thermal ? 13 : 17}px;margin:8px 0}
        p{margin:7px 0;white-space:pre-wrap}table{border-collapse:collapse;width:100%;margin:12px 0}
        th,td{text-align:left;border-bottom:1px solid #cbd5e1;padding:${thermal ? 3 : 7}px;overflow-wrap:anywhere}
        tr{break-inside:avoid}img{max-width:100%}footer{margin-top:15px;border-top:1px solid #cbd5e1;padding-top:8px}
        </style></head><body><h1>${escape(business.businessName)}</h1><h2>${escape(title)}</h2><p>${escape(reference)}</p>
        ${sections.join('')}<footer>${escape(business.invoiceFooter)}</footer></body></html>`
      await win.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(html))
      if (mode === 'pdf') atomicWrite(destination, await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true }))
      else await new Promise((resolve, reject) => win.webContents.print({
        pageSize: thermal ? { width: width*1000, height: 200000 } : 'A4', printBackground: true
      }, (success, reason) => success ? resolve() : reject(new Error(reason || 'Printing was cancelled'))))
      return true
    } finally { win.destroy() }
  }

  const label = key => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase())
  register('documents:output', staff, document)
  register('customers:whatsapp', service, async ({ id, message }) => {
    const job = findRepair(id)
    const phone = job.customer_id && one('SELECT phone FROM customers WHERE id=?', job.customer_id)?.phone?.replace(/\D/g, '')
    if (!phone || phone.length < 9) throw new Error('This customer needs a valid phone number')
    const international = phone.startsWith('0') ? '94' + phone.slice(1) : phone.length === 9 ? '94' + phone : phone
    await shell.openExternal('https://wa.me/' + international + '?text=' + encodeURIComponent(required(message, 'message', 1200)))
    return true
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
