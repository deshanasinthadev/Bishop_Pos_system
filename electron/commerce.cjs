function registerCommerce(api) {
  const { register, one, rows, run, tx, audit, now, text, required, minor, integer, localDay, checkedDate, addDays,
    DEFAULT_WARRANTY_TERMS, WARRANTY_TYPES, reference, manage, service, sales, staff, getUser, createSale, saveRepair, findRepair, addRepairEvent, movement, paymentMethod } = api
  const warrantyStatusSql = (alias = 'w') => `CASE
    WHEN EXISTS (SELECT 1 FROM warranty_claims cl JOIN repairs r ON r.id=cl.repair_id WHERE cl.warranty_id=${alias}.id
      AND r.status NOT IN ('Delivered','Cancelled','Unrepairable')) THEN 'Under Service'
    WHEN EXISTS (SELECT 1 FROM warranty_claims cl WHERE cl.warranty_id=${alias}.id AND cl.status IN ('Open','In Service')) THEN 'Warranty Claim'
    WHEN ${alias}.ends_on<date('now','+5 hours','+30 minutes') THEN 'Expired'
    WHEN ${alias}.warranty_status='No Warranty' THEN 'No Warranty'
    ELSE 'Active' END`
  const warrantyAudit = (warrantyId, action, details) => run(
    'INSERT INTO warranty_audit_logs(warranty_id,user_id,action,details,created_at) VALUES (?,?,?,?,?)',
    warrantyId, getUser().id, action, details, now())

  function quoteDetail(id) {
    const quote = one(`SELECT q.*,c.name customer,c.phone FROM quotations q JOIN customers c ON c.id=q.customer_id WHERE q.id=?`,
      integer(id, 'quotation ID'))
    if (!quote) throw new Error('Quotation not found')
    const revisions = rows('SELECT * FROM quote_revisions WHERE quote_id=? ORDER BY revision DESC', quote.id)
      .map(revision => ({ ...revision, lines: JSON.parse(revision.lines) }))
    const events = rows('SELECT * FROM quote_events WHERE quote_id=? ORDER BY id DESC', quote.id)
    return { ...quote, status: currentStatus(quote), revision: revisions[0], revisions, events }
  }

  function currentStatus(quote) {
    return ['Draft', 'Sent', 'Approved'].includes(quote.status) && quote.expires_on < localDay() ? 'Expired' : quote.status
  }
  function quoteStatus(id, status) {
    run('UPDATE quotations SET status=?,updated_at=? WHERE id=?', status, now(), id)
    run('INSERT INTO quote_events(quote_id,status,created_at) VALUES (?,?,?)', id, status, now())
  }

  register('quotes:list', staff, () => rows(`SELECT q.*,c.name customer,r.total_minor,r.revision
    FROM quotations q JOIN customers c ON c.id=q.customer_id JOIN quote_revisions r ON r.id=
    (SELECT id FROM quote_revisions WHERE quote_id=q.id ORDER BY revision DESC LIMIT 1)
    ORDER BY q.id DESC LIMIT 500`).map(quote => ({ ...quote, status: currentStatus(quote) })))
  register('quotes:detail', staff, ({ id }) => quoteDetail(id))
  register('quotes:save', staff, ({ id, customerId, repairId, expiresOn, lines, discount, notes, estimatedDays, warrantyMonths }) => tx(() => {
    const existing = id ? quoteDetail(id) : null
    if (existing?.status === 'Converted') throw new Error('A converted quotation cannot be edited')
    if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw new Error('Add at least one quotation line')
    const customer = integer(customerId, 'customer ID')
    const repair = repairId ? findRepair(repairId) : null
    if (repair && repair.customer_id !== customer) throw new Error('The linked repair belongs to a different customer')
    const expiry = checkedDate(expiresOn, 'expiry date')
    if (expiry < localDay()) throw new Error('Expiry must be today or later')
    const prepared = lines.map(line => {
      if (!['Product', 'Labour', 'Spare part', 'Service'].includes(line.kind)) throw new Error('Select a quotation line type')
      const productId = line.productId ? integer(line.productId, 'product ID') : null
      const product = productId && one('SELECT name FROM products WHERE id=? AND archived=0', productId)
      if (['Product', 'Spare part'].includes(line.kind) && !product) throw new Error('Select a product for each stock line')
      if (!['Product', 'Spare part'].includes(line.kind) && productId) throw new Error('Use a stock line type for products')
      return { kind: line.kind, productId, description: required(line.description || product?.name, 'line description', 200),
        quantity: integer(line.quantity, 'line quantity', 1, 10000), unitMinor: minor(line.unitPrice, 'unit price') }
    })
    const reduction = minor(discount || 0, 'discount')
    const subtotal = prepared.reduce((sum, line) => sum + line.quantity * line.unitMinor, 0)
    if (!Number.isSafeInteger(subtotal) || reduction > subtotal) throw new Error('Check the quotation prices and discount')
    const quoteNo = existing?.quote_no || reference('QUO')
    let quoteId = existing?.id
    if (existing) run('UPDATE quotations SET customer_id=?,repair_id=?,expires_on=?,updated_at=? WHERE id=?', customer, repair?.id ?? null, expiry, now(), quoteId)
    else quoteId = run(`INSERT INTO quotations(quote_no,customer_id,repair_id,status,expires_on,created_at,updated_at)
      VALUES (?,?,?,'Draft',?,?,?)`, quoteNo, customer, repair?.id ?? null, expiry, now(), now()).lastInsertRowid
    quoteStatus(quoteId, 'Draft')
    run('INSERT INTO quote_revisions(quote_id,revision,lines,discount_minor,total_minor,notes,created_at,customer_name,expires_on,estimated_days,warranty_months) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      quoteId, (existing?.revision.revision ?? 0) + 1, JSON.stringify(prepared), reduction, subtotal - reduction,
      text(notes || '', 'notes', 1000), now(), one('SELECT name FROM customers WHERE id=?', customer).name, expiry,
      integer(estimatedDays ?? existing?.revision.estimated_days ?? 0, 'estimated days', 0, 3650),
      integer(warrantyMonths ?? existing?.revision.warranty_months ?? 0, 'repair warranty months', 0, 120))
    audit(existing ? 'Quotation revised' : 'Quotation created', quoteNo)
    return quoteId
  }))
  register('quotes:status', staff, ({ id, status }) => tx(() => {
    const quote = quoteDetail(id)
    const allowed = { Draft: ['Sent', 'Approved', 'Rejected'], Sent: ['Approved', 'Rejected'], Approved: ['Rejected'] }
    if (!allowed[quote.status]?.includes(status)) throw new Error('This status change is unavailable')
    quoteStatus(quote.id, status)
    if (quote.repair_id) addRepairEvent(quote.repair_id, findRepair(quote.repair_id).status, 'Quotation ' + status.toLowerCase())
    audit('Quotation ' + status.toLowerCase(), quote.quote_no)
    return true
  }))
  register('quotes:convert', staff, ({ id, target, deviceType, fault }) => tx(() => {
    const quote = quoteDetail(id)
    if (quote.status === 'Converted') return { saleId: quote.sale_id, repairId: quote.converted_repair_id }
    if (quote.status !== 'Approved') throw new Error('Approve the quotation before conversion')
    const revision = quote.revision
    if (target === 'Invoice') {
      if (!sales.includes(getUser().role) || quote.repair_id) throw new Error('Only sales staff can convert a standalone quotation into an invoice')
      const products = revision.lines.filter(line => line.productId)
      const serviceTotal = revision.lines.filter(line => !line.productId).reduce((sum, line) => sum + line.quantity * line.unitMinor, 0)
      const sale = createSale({ checkoutKey: 'quote-' + quote.id, customerId: quote.customer_id,
        discount: revision.discount_minor/100, serviceCharge: serviceTotal/100,
        items: products.map(line => ({ productId: line.productId, quantity: line.quantity, unitPrice: line.unitMinor/100 })),
        payments: [{ method: 'Credit', amount: 0 }] }, true)
      run('UPDATE quotations SET sale_id=? WHERE id=?', sale.id, quote.id)
      quoteStatus(quote.id, 'Converted')
      return { saleId: sale.id }
    }
    if (target !== 'Repair' || !service.includes(getUser().role)) throw new Error('Repair conversion requires service access')
    const labour = revision.lines.filter(line => line.kind === 'Labour').reduce((sum, line) => sum + line.quantity * line.unitMinor, 0)
    let repairId = quote.repair_id
    if (repairId) {
      const repair = findRepair(repairId)
      if (['Delivered', 'Cancelled', 'Unrepairable', 'Ready for Collection'].includes(repair.status)) throw new Error('This repair can no longer accept quotations')
      if (api.repairPaid(repair.id) > revision.total_minor) throw new Error('The revised quotation is below payments already received')
      run('UPDATE repairs SET estimated_cost=?,labour_minor=?,updated_at=? WHERE id=?', revision.total_minor/100, labour, now(), repairId)
    } else {
      repairId = saveRepair({ deviceType, reportedFault: fault, customerId: quote.customer_id,
        estimatedCost: revision.total_minor/100, labour: labour/100, notes: 'Approved quotation ' + quote.quote_no }).id
    }
    run('UPDATE quotations SET converted_repair_id=? WHERE id=?', repairId, quote.id)
    quoteStatus(quote.id, 'Converted')
    addRepairEvent(repairId, findRepair(repairId).status, 'Approved quotation applied · ' + quote.quote_no)
    return { repairId }
  }))

  function saleDetail(id) {
    const sale = one(`SELECT s.*,c.name customer,c.phone,c.whatsapp_number,c.address FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?`,
      integer(id, 'sale ID'))
    if (!sale) throw new Error('Invoice not found')
    const items = rows(`SELECT i.id,i.product_id,i.name,i.quantity,i.unit_price,i.discount,i.serial_numbers,
        i.warranty_months,i.warranty_days,i.warranty_type,p.brand,p.model,p.sku,p.category,
      COALESCE((SELECT SUM(quantity) FROM sale_returns WHERE sale_item_id=i.id),0) returned
      FROM sale_items i JOIN products p ON p.id=i.product_id WHERE i.sale_id=? ORDER BY i.id`, sale.id)
      .map(item => {
        let serials = []
        try { serials = JSON.parse(item.serial_numbers || '[]') } catch { serials = [] }
        return { ...item, serial_numbers: Array.isArray(serials) ? serials : [], serialNumbers: Array.isArray(serials) ? serials : [] }
      })
    const returns = rows(`SELECT r.*,i.name FROM sale_returns r JOIN sale_items i ON i.id=r.sale_item_id WHERE i.sale_id=? ORDER BY r.id`, sale.id)
    const returned = returns.reduce((sum, entry) => sum + entry.amount_minor, 0)
    const refunded = returns.reduce((sum, entry) => sum + entry.refund_minor, 0)
    const warranties = rows(`SELECT w.*,COALESCE(NULLIF(w.brand,''),p.brand) brand,COALESCE(NULLIF(w.model,''),p.model) model,p.name product_name,
      ${warrantyStatusSql('w')} status FROM warranties w LEFT JOIN products p ON p.id=w.product_id
      WHERE w.sale_id=? ORDER BY w.id`, sale.id)
    return { ...sale, items, returns, warranties, netTotal: (minor(sale.total) - returned)/100, netPaid: (minor(sale.paid) - refunded)/100,
      payments: rows('SELECT method,amount,created_at FROM payments WHERE sale_id=? ORDER BY id', sale.id) }
  }
  register('sales:detail', sales, ({ id }) => saleDetail(id))
  register('sales:return', manage, ({ id, lineId, quantity, reason, method, damaged = false }) => tx(() => {
    const sale = saleDetail(id)
    const line = one('SELECT * FROM sale_items WHERE id=? AND sale_id=?', integer(lineId, 'invoice line ID'), sale.id)
    const units = integer(quantity, 'return quantity')
    const already = sale.items.find(item => item.id === line?.id)?.returned ?? 0
    if (!line || already + units > line.quantity) throw new Error('Return quantity exceeds the remaining quantity')
    const lineTotal = minor(line.unit_price) * line.quantity - minor(line.discount)
    const invoiceDiscount = minor(sale.discount)
    const subtotal = minor(sale.subtotal)
    const preceding = sale.items.filter(item => item.id < line.id).reduce((sum, item) => sum + minor(item.unit_price) * item.quantity - minor(item.discount), 0)
    const share = subtotal ? (Math.round(invoiceDiscount * ((preceding + lineTotal)/subtotal)) - Math.round(invoiceDiscount * (preceding/subtotal))) : 0
    const netLine = lineTotal - share
    const amount = Math.round(netLine * (already + units)/line.quantity) - Math.round(netLine * already/line.quantity)
    const refund = Math.max(0, minor(sale.netPaid) - (minor(sale.netTotal) - amount))
    run('INSERT INTO sale_returns(sale_item_id,quantity,amount_minor,refund_minor,method,reason,created_at,restocked) VALUES (?,?,?,?,?,?,?,?)',
      line.id, units, amount, refund, paymentMethod(method), required(reason, 'reason', 250), now(), Number(damaged !== true))
    movement(line.product_id, units, 'Sale return', sale.invoice_no)
    if (damaged === true) movement(line.product_id, -units, 'Damaged sale return', sale.invoice_no)
    audit('Sale return', sale.invoice_no + ' · ' + line.name)
    return { amount: amount/100, refund: refund/100 }
  }))
  register('sales:hold', sales, ({ id, label, payload }) => {
    if (!payload || !Array.isArray(payload.cart) || !payload.cart.length || payload.cart.length > 200) throw new Error('Add products before holding a sale')
    const optionalWhole = (value, label, max) => value === undefined || value === null || value === '' ? undefined : integer(value, label, 0, max)
    const safe = { cart: payload.cart.map(line => {
      const serialSource = line.serialNumbers ?? line.serials ?? []
      if (!Array.isArray(serialSource) || serialSource.length > 1000) throw new Error('Invalid serial numbers on held sale')
      return { id: integer(line.id, 'product ID'), quantity: integer(line.quantity, 'quantity'),
        discount: minor(line.discount || 0)/100,
        serialNumbers: serialSource.map(serial => text(serial ?? '', 'serial number', 80)),
        warrantyMonths: optionalWhole(line.warrantyMonths, 'warranty months', 120),
        warrantyDays: optionalWhole(line.warrantyDays, 'warranty days', 3650),
        warrantyType: line.warrantyType ? text(line.warrantyType, 'warranty type', 80) : undefined,
        warrantyTerms: line.warrantyTerms ? text(line.warrantyTerms, 'warranty terms', 1000) : undefined }
    }), customerId: payload.customerId ? integer(payload.customerId, 'customer ID') : null,
    discount: minor(payload.discount || 0)/100, serviceCharge: minor(payload.serviceCharge || 0)/100 }
    const name = required(label, 'held bill name', 100)
    if (id) {
      const changed = run('UPDATE held_sales SET label=?,payload=? WHERE id=? AND user_id=?', name, JSON.stringify(safe), id, getUser().id)
      if (!changed.changes) throw new Error('Held sale not found')
      return id
    }
    return run('INSERT INTO held_sales(user_id,label,payload,created_at) VALUES (?,?,?,?)', getUser().id, name, JSON.stringify(safe), now()).lastInsertRowid
  })
  register('sales:held', sales, () => rows('SELECT id,label,created_at FROM held_sales WHERE user_id=? ORDER BY id DESC', getUser().id))
  register('sales:resume', sales, ({ id }) => {
    const held = one('SELECT * FROM held_sales WHERE id=? AND user_id=?', integer(id, 'held sale ID'), getUser().id)
    if (!held) throw new Error('Held sale not found')
    const payload = JSON.parse(held.payload)
    const cart = payload.cart.map(item => {
      const product = one(`SELECT id,name,sku,barcode,category,brand,model,selling_price,quantity,warranty_months,warranty_days,warranty_type,location,description,image,min_quantity
        FROM products WHERE id=? AND archived=0`, item.id)
      return { ...item, product: product ? { ...product, quantity: api.availableStock(item.id) } : null }
    })
    if (cart.some(item => !item.product || item.quantity > item.product.quantity)) throw new Error('A held item has insufficient stock')
    return { ...payload, cart }
  })
  register('sales:discardHold', sales, ({ id }) =>
    Boolean(run('DELETE FROM held_sales WHERE id=? AND user_id=?', integer(id, 'held sale ID'), getUser().id).changes))

  const warrantySelect = `SELECT w.*,c.name customer,c.phone,c.whatsapp_number,p.name product,p.sku,
      COALESCE(NULLIF(w.brand,''),p.brand) brand,COALESCE(NULLIF(w.model,''),p.model) model,
      s.invoice_no,r.job_no,${warrantyStatusSql('w')} status
      FROM warranties w LEFT JOIN customers c ON c.id=w.customer_id LEFT JOIN products p ON p.id=w.product_id
      LEFT JOIN sales s ON s.id=w.sale_id LEFT JOIN repairs r ON r.id=w.repair_id`
  function warrantyRows(where, params = [], order = 'w.id DESC', limit = 500) {
    return rows(`${warrantySelect} WHERE ${where} ORDER BY ${order} LIMIT ${integer(limit, 'limit', 1, 1000)}`, ...params)
  }
  function warrantyDetail(id) {
    const warranty = one(`${warrantySelect} WHERE w.id=?`, integer(id, 'warranty ID'))
    if (!warranty) throw new Error('Warranty record not found')
    return { ...warranty, claims: rows(`SELECT cl.*,r.job_no,r.status repair_status FROM warranty_claims cl LEFT JOIN repairs r ON r.id=cl.repair_id
      WHERE cl.warranty_id=? ORDER BY cl.id DESC`, warranty.id),
      auditLogs: rows(`SELECT a.*,u.name user FROM warranty_audit_logs a LEFT JOIN users u ON u.id=a.user_id
        WHERE a.warranty_id=? ORDER BY a.id DESC`, warranty.id) }
  }
  register('warranties:list', staff, ({ search = '', status = '', from = '', to = '' }) => {
    const query = '%' + text(search, 'search', 100) + '%'
    const conditions = [`(w.description LIKE ? OR w.warranty_code LIKE ? OR w.serial_number LIKE ? OR p.name LIKE ? OR p.brand LIKE ?
      OR p.model LIKE ? OR p.sku LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR c.whatsapp_number LIKE ? OR s.invoice_no LIKE ? OR r.job_no LIKE ? OR CAST(w.id AS TEXT)=?)`]
    const params = Array(12).fill(query)
    params.push(text(search, 'search', 100))
    if (from) { conditions.push('w.ends_on>=?'); params.push(checkedDate(from, 'start date')) }
    if (to) { conditions.push('w.starts_on<=?'); params.push(checkedDate(to, 'end date')) }
    const found = warrantyRows(conditions.join(' AND '), params)
    return status ? found.filter(warranty => warranty.status === status) : found
  })
  register('warranties:summary', staff, () => {
    const today = localDay()
    const soon = addDays(today, 30)
    const counts = one(`WITH classified AS (SELECT (${warrantyStatusSql('w')}) status,w.ends_on FROM warranties w)
      SELECT COUNT(*) total,
        SUM(status='Active') active,
        SUM(status='Active' AND ends_on BETWEEN ? AND ?) expiringSoon,
        SUM(status='Expired') expired,
        SUM(status='Under Service') underService,
        SUM(status='Warranty Claim') claims,
        SUM(status='No Warranty') noWarranty FROM classified`, today, soon)
    return { ...counts, total: Number(counts.total || 0), active: Number(counts.active || 0),
      expiringSoon: Number(counts.expiringSoon || 0), expired: Number(counts.expired || 0),
      underService: Number(counts.underService || 0), claims: Number(counts.claims || 0),
      noWarranty: Number(counts.noWarranty || 0),
      expiring: warrantyRows(`w.ends_on BETWEEN ? AND ?`, [today, soon], 'w.ends_on ASC,w.id DESC', 8),
      recentClaims: rows(`SELECT cl.*,w.warranty_code,w.description,c.name customer,r.job_no,r.status repair_status
        FROM warranty_claims cl JOIN warranties w ON w.id=cl.warranty_id LEFT JOIN customers c ON c.id=w.customer_id
        LEFT JOIN repairs r ON r.id=cl.repair_id ORDER BY cl.id DESC LIMIT 8`) }
  })
  register('warranties:detail', staff, ({ id }) => warrantyDetail(id))
  register('warranties:create', manage, ({ kind, source, sku, startsOn, endsOn, description, serialNumber, warrantyType, terms }) => tx(() => {
    if (!['Product','Repair','Spare part'].includes(kind)) throw new Error('Select the type of warranty')
    const id = required(source, 'invoice or repair reference', 100)
    const starts = checkedDate(startsOn, 'start date')
    const ends = checkedDate(endsOn, 'expiry date')
    if (ends < starts) throw new Error('Expiry must be on or after the start date')
    const record = kind === 'Product' ? one('SELECT id,customer_id FROM sales WHERE invoice_no=? COLLATE NOCASE', id)
      : one('SELECT id,customer_id FROM repairs WHERE job_no=? COLLATE NOCASE', id)
    if (!record) throw new Error('Original business record not found')
    let product = null
    if (kind !== 'Repair') {
      const code = required(sku, 'product SKU', 60)
      product = kind === 'Product' ? one(`SELECT p.id,p.name,p.brand,p.model,p.warranty_months,p.warranty_days,p.warranty_type FROM products p JOIN sale_items i ON i.product_id=p.id
        WHERE p.sku=? COLLATE NOCASE AND i.sale_id=?`, code, record.id)
        : one(`SELECT p.id,p.name,p.brand,p.model,p.warranty_months,p.warranty_days,p.warranty_type FROM products p JOIN repair_parts part ON part.product_id=p.id
          WHERE p.sku=? COLLATE NOCASE AND part.repair_id=? AND part.state='Consumed'`, code, record.id)
      if (!product) throw new Error('This SKU is missing from the original invoice or repair')
    }
    const saleId = kind === 'Product' ? record.id : null
    const repairId = kind === 'Product' ? null : record.id
    if (one('SELECT id FROM warranties WHERE kind=? AND sale_id IS ? AND repair_id IS ? AND product_id IS ? AND starts_on=? AND ends_on=?',
      kind, saleId, repairId, product?.id ?? null, starts, ends)) throw new Error('This warranty is already registered')
    const coverage = required(description || product?.name || id + ' workmanship', 'coverage description', 250)
    const serial = text(serialNumber || '', 'serial number', 80)
    if (serial && one('SELECT id FROM warranties WHERE serial_number=? COLLATE NOCASE', serial)) throw new Error('That serial number is already registered under warranty')
    const selectedType = text(warrantyType || '', 'warranty type', 80)
    if (selectedType && !WARRANTY_TYPES.includes(selectedType)) throw new Error('Select a valid warranty type')
    const finalType = selectedType || (kind === 'Repair' ? 'Repair Workmanship' : (product?.warranty_type || 'Shop Warranty'))
    const finalTerms = text(terms || '', 'warranty terms', 1000) || DEFAULT_WARRANTY_TERMS
    const warranty = run(`INSERT INTO warranties(kind,customer_id,product_id,sale_id,repair_id,serial_number,quantity,brand,model,
      starts_on,ends_on,duration_months,duration_days,warranty_type,warranty_status,terms,description,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, kind, record.customer_id, product?.id ?? null, saleId, repairId, serial, 1,
      product?.brand || '', product?.model || '', starts, ends, product?.warranty_months || 0, product?.warranty_days || 0,
      finalType, 'Active', finalTerms, coverage, now(), now())
    const warrantyId = warranty.lastInsertRowid
    const warrantyCode = 'WAR-' + String(warrantyId).padStart(6, '0')
    run('UPDATE warranties SET warranty_code=? WHERE id=?', warrantyCode, warrantyId)
    warrantyAudit(warrantyId, 'Warranty registered', warrantyCode + ' · ' + id + ' · ' + coverage)
    audit('Warranty registered', id + ' · ' + coverage)
    return warrantyId
  }))
  register('warranties:update', manage, ({ id, serialNumber, startsOn, endsOn, warrantyType, terms, status, reason }) => tx(() => {
    const warranty = warrantyDetail(id)
    const starts = checkedDate(startsOn ?? warranty.starts_on, 'start date')
    const ends = checkedDate(endsOn ?? warranty.ends_on, 'expiry date')
    if (ends < starts) throw new Error('Expiry must be on or after the start date')
    const serial = text(serialNumber ?? warranty.serial_number ?? '', 'serial number', 80)
    if (serial && one('SELECT id FROM warranties WHERE id<>? AND serial_number=? COLLATE NOCASE', warranty.id, serial)) {
      throw new Error('That serial number is already registered under another warranty')
    }
    const type = text(warrantyType ?? warranty.warranty_type ?? '', 'warranty type', 80)
    if (type && !WARRANTY_TYPES.includes(type)) throw new Error('Select a valid warranty type')
    const warrantyTerms = text(terms ?? warranty.terms ?? '', 'warranty terms', 1000)
    const storedStatus = text(status ?? warranty.warranty_status ?? 'Active', 'warranty status', 40)
    if (!['Active', 'Expired', 'No Warranty', 'Under Service', 'Warranty Claim'].includes(storedStatus)) throw new Error('Select a valid warranty status')
    run('UPDATE warranties SET serial_number=?,starts_on=?,ends_on=?,warranty_type=?,terms=?,warranty_status=?,updated_at=? WHERE id=?',
      serial, starts, ends, type, warrantyTerms, storedStatus, now(), warranty.id)
    const note = text(reason || '', 'reason', 500)
    warrantyAudit(warranty.id, 'Warranty updated', note || `${warranty.warranty_code || 'WAR-' + warranty.id} updated by ${getUser().name}`)
    audit('Warranty updated', `${warranty.warranty_code || warranty.id} · ${warranty.description}`)
    return warrantyDetail(warranty.id)
  }))
  register('warranties:claim', service, ({ id, notes, replacement, createJob }) => tx(() => {
    const warranty = warrantyDetail(id)
    if (warranty.ends_on < localDay() || warranty.starts_on > localDay()) throw new Error('The warranty is outside its coverage period')
    const reason = required(notes, 'claim details', 1000)
    const replacementNote = text(replacement || '', 'replacement', 250)
    const repair = createJob ? saveRepair({ customerId: warranty.customer_id, deviceType: findWarrantyDevice(warranty),
      reportedFault: reason, notes: 'Warranty claim for ' + warranty.description }) : null
    const result = run('INSERT INTO warranty_claims(warranty_id,repair_id,notes,replacement,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
      warranty.id, repair?.id ?? null, reason, replacementNote, repair ? 'In Service' : 'Open', now(), now())
    warrantyAudit(warranty.id, 'Warranty claim opened', reason)
    audit('Warranty claim recorded', warranty.description)
    return result.lastInsertRowid
  }))
  register('warranties:claimStatus', service, ({ id, status }) => tx(() => {
    const next = text(status, 'claim status', 40)
    if (!['Open', 'In Service', 'Resolved', 'Rejected'].includes(next)) throw new Error('Select a valid claim status')
    const claim = one('SELECT * FROM warranty_claims WHERE id=?', integer(id, 'claim ID'))
    if (!claim) throw new Error('Warranty claim not found')
    run('UPDATE warranty_claims SET status=?,updated_at=? WHERE id=?', next, now(), claim.id)
    warrantyAudit(claim.warranty_id, 'Warranty claim status changed', 'Claim #' + claim.id + ' → ' + next)
    audit('Warranty claim updated', 'Claim #' + claim.id + ' → ' + next)
    return true
  }))
  register('customers:profile', sales, ({ id }) => {
    const customerId = integer(id, 'customer ID')
    const customer = one(`SELECT c.*,COALESCE((SELECT SUM(s.total) FROM sales s WHERE s.customer_id=c.id AND s.status='completed'),0) gross_spending
      FROM customers c WHERE c.id=?`, customerId)
    if (!customer) throw new Error('Customer not found')
    const invoiceRows = rows('SELECT id FROM sales WHERE customer_id=? ORDER BY id DESC LIMIT 100', customerId)
    const invoices = invoiceRows.map(row => saleDetail(row.id))
    const items = rows(`SELECT i.*,s.invoice_no,s.created_at,p.brand,p.model,p.sku,
        COALESCE((SELECT GROUP_CONCAT(w.warranty_code) FROM warranties w WHERE w.sale_item_id=i.id),'') warranty_codes,
        COALESCE((SELECT GROUP_CONCAT(w.serial_number) FROM warranties w WHERE w.sale_item_id=i.id AND w.serial_number<>''),'') warranty_serials
      FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN products p ON p.id=i.product_id
      WHERE s.customer_id=? ORDER BY s.id DESC,i.id`, customerId)
      .map(item => {
        let serials = []
        try { serials = JSON.parse(item.serial_numbers || '[]') } catch { serials = [] }
        return { ...item, serial_numbers: Array.isArray(serials) ? serials : [], serialNumbers: Array.isArray(serials) ? serials : [] }
      })
    const warranties = warrantyRows('w.customer_id=?', [customerId], 'w.id DESC', 500)
    const repairs = rows(`SELECT r.*,COALESCE((SELECT SUM(CASE WHEN p.kind='Refund' THEN -p.amount_minor ELSE p.amount_minor END)
        FROM repair_payments p WHERE p.repair_id=r.id),0)/100.0 paid FROM repairs r WHERE r.customer_id=? ORDER BY r.id DESC`, customerId)
    const payments = rows(`SELECT pay.*,s.invoice_no,'Sale' source FROM payments pay JOIN sales s ON s.id=pay.sale_id
      WHERE s.customer_id=? ORDER BY pay.id DESC LIMIT 200`, customerId)
    const repairPayments = rows(`SELECT p.*,r.job_no,'Repair' source FROM repair_payments p JOIN repairs r ON r.id=p.repair_id
      WHERE r.customer_id=? ORDER BY p.id DESC LIMIT 200`, customerId)
    const spendingMinor = invoices.reduce((sum, invoice) => sum + minor(invoice.netTotal), 0)
    const paidMinor = invoices.reduce((sum, invoice) => sum + minor(invoice.netPaid), 0)
    return { customer: { ...customer, spending: spendingMinor/100 },
      summary: { purchases: invoices.length, totalSpending: spendingMinor/100, totalPaid: paidMinor/100,
        outstanding: Math.max(0, spendingMinor - paidMinor)/100,
        activeWarranties: warranties.filter(item => item.status === 'Active').length,
        expiredWarranties: warranties.filter(item => item.status === 'Expired').length,
        serviceWarranties: warranties.filter(item => item.status === 'Under Service' || item.status === 'Warranty Claim').length,
        repairs: repairs.length },
      invoices, items, warranties, repairs, payments, repairPayments }
  })
  function findWarrantyDevice(warranty) {
    if (warranty.repair_id) return findRepair(warranty.repair_id).device_type
    const category = warranty.product_id && one('SELECT category FROM products WHERE id=?', warranty.product_id)?.category
    return category === 'Mobile' ? 'Mobile' : category === 'Computer' ? 'Desktop' : 'Other'
  }

  return { saleDetail, quoteDetail, warrantyDetail, warrantyRows, warrantyStatusSql }
}

module.exports = { registerCommerce }
