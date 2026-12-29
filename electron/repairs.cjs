const statuses = ['Received', 'Diagnosing', 'Awaiting Quotation Approval', 'Waiting for Spare Parts',
  'Repairing', 'Quality Checking', 'Repair Completed', 'Ready for Collection', 'Delivered', 'Cancelled', 'Unrepairable']
const terminal = ['Delivered', 'Cancelled', 'Unrepairable']
const qualityBase = ['Device powers on', 'Original reported fault resolved']
const qualityTests = {
  Laptop: ['Display works', 'Charging works', 'Battery condition checked', 'Keyboard checked', 'Touchpad checked', 'USB ports checked', 'Audio checked', 'Wi-Fi checked', 'Storage checked', 'Temperature checked', 'Operating system checked'],
  Desktop: ['Display works', 'Keyboard checked', 'USB ports checked', 'Audio checked', 'Wi-Fi checked', 'Storage checked', 'Temperature checked', 'Operating system checked'],
  Mobile: ['Display works', 'Charging works', 'Battery condition checked', 'Touchscreen checked', 'Audio checked', 'Wi-Fi checked', 'Storage checked', 'Operating system checked'],
  Networking: ['Wi-Fi checked', 'Ethernet checked', 'Connection stability checked'],
  Software: ['Storage checked', 'Operating system checked']
}

function registerRepairs(api) {
  const { register, run, one, rows, tx, audit, now, text, required, minor, integer, localDay, checkedDate, warrantyExpiry,
    DEFAULT_WARRANTY_TERMS, reference, availableStock, movement, imageData, canManage, getUser, service } = api
  const findRepair = id => {
    const job = one('SELECT * FROM repairs WHERE id=?', integer(id, 'repair ID'))
    if (!job) throw new Error('Repair job not found')
    return job
  }
  const paid = id => one(`SELECT COALESCE(SUM(CASE WHEN kind='Refund' THEN -amount_minor ELSE amount_minor END),0) amount
    FROM repair_payments WHERE repair_id=?`, id).amount
  const addEvent = (id, status, description) => run(
    'INSERT INTO repair_events(repair_id,status,description,user_id,created_at) VALUES (?,?,?,?,?)',
    id, status, description, getUser().id, now())
  const getChecklist = device => [...qualityBase, ...(qualityTests[device] || ['Physical condition checked'])]

  function repairList(search = '') {
    const needle = '%' + text(search, 'search', 100) + '%'
    return rows(`SELECT r.*,c.name customer,c.phone,c.email,
      COALESCE((SELECT SUM(CASE WHEN kind='Refund' THEN -amount_minor ELSE amount_minor END)
        FROM repair_payments WHERE repair_id=r.id),0)/100.0 paid
      FROM repairs r LEFT JOIN customers c ON c.id=r.customer_id
      WHERE r.job_no LIKE ? OR r.serial_number LIKE ? OR c.phone LIKE ? OR c.name LIKE ? OR r.device_type LIKE ? OR r.status LIKE ?
      ORDER BY r.id DESC LIMIT 500`, needle, needle, needle, needle, needle, needle)
  }
  register('repairs:list', service, ({ search }) => repairList(search))
  register('repairs:detail', service, ({ id }) => {
    const job = findRepair(id)
    const customer = job.customer_id ? one('SELECT id,name,phone,email FROM customers WHERE id=?', job.customer_id) : null
    const parts = rows(`SELECT rp.id,rp.state,rp.product_id,rp.quantity,p.name,
      ${canManage() ? 'rp.cost_minor' : 'NULL'} cost_minor FROM repair_parts rp JOIN products p ON p.id=rp.product_id
      WHERE rp.repair_id=? ORDER BY rp.id DESC`, job.id)
    const checklist = getChecklist(job.device_type)
    const quality = rows('SELECT * FROM repair_quality WHERE repair_id=? ORDER BY id DESC', job.id)
      .map(entry => ({ ...entry, results: JSON.parse(entry.results) }))
    const events = rows(`SELECT e.*,u.name technician FROM repair_events e LEFT JOIN users u ON u.id=e.user_id
      WHERE e.repair_id=? ORDER BY e.id`, job.id)
    return { ...job, customer: customer?.name ?? null, phone: customer?.phone ?? null, paid: paid(job.id)/100, parts, checklist, quality, events,
      payments: rows('SELECT * FROM repair_payments WHERE repair_id=? ORDER BY id DESC', job.id),
      photos: rows('SELECT * FROM repair_photos WHERE repair_id=? ORDER BY id', job.id),
      warranties: rows('SELECT * FROM warranties WHERE repair_id=? ORDER BY id', job.id) }
  })

  function saveRepair(p) {
    const current = p.id ? findRepair(p.id) : null
    const status = p.status || current?.status || 'Received'
    if (!statuses.includes(status)) throw new Error('Select a valid repair status')
    if (!current && status !== 'Received') throw new Error('New repairs begin at Received')
    if (current && terminal.includes(current.status)) throw new Error('This repair job is closed')
    const device = required(p.deviceType, 'device type', 80)
    const finalCost = minor(p.finalCost ?? current?.final_cost ?? 0, 'final cost')
    const estimate = minor(p.estimatedCost ?? current?.estimated_cost ?? 0, 'estimated cost')
    const initiallyPaid = current ? 0 : minor(p.advance ?? 0, 'advance')
    const warranty = integer(p.warrantyMonths ?? current?.warranty_months ?? 0, 'warranty months', 0, 120)
    const labour = minor(p.labour ?? (current?.labour_minor ?? 0)/100, 'labour charge')
    const totalPaid = current ? paid(current.id) : initiallyPaid
    if (finalCost && finalCost < totalPaid) throw new Error('Final cost is below the payments already received')
    if (initiallyPaid > (finalCost || estimate)) throw new Error('The advance cannot exceed the quoted repair cost')
    if (current?.recognized_at && finalCost !== minor(current.final_cost)) throw new Error('The repair total has already been recognized')
    const becomesReady = status === 'Ready for Collection' && current?.status !== status
    const delivering = status === 'Delivered'
    const cancelled = status === 'Cancelled' || status === 'Unrepairable'
    if (becomesReady || delivering) {
      if (estimate > 0 && finalCost === 0) throw new Error('Enter the final repair cost before preparing collection')
      const latest = one('SELECT approved,created_at FROM repair_quality WHERE repair_id=? ORDER BY id DESC LIMIT 1', current.id)
      if (!latest?.approved || device !== current.device_type || p.reportedFault !== current.reported_fault || (p.diagnosis ?? '') !== current.diagnosis) {
        throw new Error('Approve the current quality checklist before marking this repair ready')
      }
      if (one("SELECT id FROM repair_parts WHERE repair_id=? AND state='Reserved'", current.id)) throw new Error('Consume or release reserved parts first')
    }
    if (delivering && current.status !== 'Ready for Collection') throw new Error('Mark the repair ready for collection before delivering it')
    if (delivering && totalPaid < finalCost && (!p.allowCredit || !current.customer_id || !canManage())) {
      throw new Error('Collect the remaining balance or have a manager authorize customer credit')
    }
    if (cancelled && totalPaid) throw new Error('Refund existing payments before closing this repair')
    const customerId = p.customerId ? integer(p.customerId, 'customer ID') : null
    const values = [customerId, device, text(p.brand || '', 'brand', 80), text(p.model || '', 'model', 80),
      text(p.serialNumber || '', 'serial number', 100), required(p.reportedFault, 'reported fault', 1000),
      text(p.diagnosis || '', 'diagnosis', 2000), status, estimate/100, finalCost/100, text(p.technician || '', 'technician', 100),
      p.expectedDate ? checkedDate(p.expectedDate, 'target date') : '', text(p.notes || '', 'notes', 2000),
      text(p.physicalCondition ?? current?.physical_condition ?? '', 'physical condition', 1000),
      text(p.accessories ?? current?.accessories ?? '', 'accessories', 500), labour, warranty, now()]
    const jobNo = current?.job_no || reference(one("SELECT value FROM settings WHERE key='repairPrefix'").value)
    let id = current?.id
    if (current) {
      run(`UPDATE repairs SET customer_id=?,device_type=?,brand=?,model=?,serial_number=?,reported_fault=?,diagnosis=?,status=?,
        estimated_cost=?,final_cost=?,technician=?,expected_date=?,notes=?,physical_condition=?,accessories=?,labour_minor=?,warranty_months=?,updated_at=?
        WHERE id=?`, ...values, id)
      if (current.device_type !== device || current.reported_fault !== values[5] || current.diagnosis !== values[6]) invalidateQuality(current)
    } else {
      id = run(`INSERT INTO repairs(job_no,customer_id,device_type,brand,model,serial_number,reported_fault,diagnosis,status,
        estimated_cost,final_cost,technician,expected_date,notes,physical_condition,accessories,labour_minor,warranty_months,updated_at,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, jobNo, ...values, now()).lastInsertRowid
      if (initiallyPaid) {
        run("INSERT INTO repair_payments(repair_id,amount_minor,method,kind,created_at) VALUES (?,?,?,'Advance',?)",
          id, initiallyPaid, api.paymentMethod(p.advanceMethod || 'Cash'), now())
      }
    }
    if (cancelled) run("UPDATE repair_parts SET state='Released' WHERE repair_id=? AND state='Reserved'", id)
    if (delivering) {
      run('UPDATE repairs SET recognized_at=? WHERE id=? AND recognized_at IS NULL', now(), id)
      const insertWarranty = (kind, productId, quantity, brand, model, starts, ends, months, days, type, description) => {
        const result = run(`INSERT INTO warranties(kind,customer_id,product_id,repair_id,serial_number,quantity,brand,model,
          starts_on,ends_on,duration_months,duration_days,warranty_type,warranty_status,terms,description,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, kind, customerId, productId, id, '', quantity, brand, model,
          starts, ends, months, days, type, 'Active', DEFAULT_WARRANTY_TERMS, description, now(), now())
        const warrantyId = result.lastInsertRowid
        run('UPDATE warranties SET warranty_code=? WHERE id=?', 'WAR-' + String(warrantyId).padStart(6, '0'), warrantyId)
        run('INSERT INTO warranty_audit_logs(warranty_id,user_id,action,details,created_at) VALUES (?,?,?,?,?)',
          warrantyId, getUser().id, 'Warranty registered', jobNo + ' · ' + description, now())
        return warrantyId
      }
      if (warranty) insertWarranty('Repair', null, 1, text(p.brand || current.brand || '', 'brand', 80), text(p.model || current.model || '', 'model', 80),
        localDay(), warrantyExpiry(localDay(), warranty, 0), warranty, 0, 'Repair Workmanship', jobNo + ' repair workmanship')
      const parts = rows(`SELECT rp.product_id,p.name,p.brand,p.model,p.warranty_months,p.warranty_days,p.warranty_type,SUM(rp.quantity) quantity
        FROM repair_parts rp JOIN products p ON p.id=rp.product_id
        WHERE rp.repair_id=? AND rp.state='Consumed' AND (p.warranty_months>0 OR p.warranty_days>0) GROUP BY rp.product_id`, id)
      for (const part of parts) insertWarranty('Spare part', part.product_id, part.quantity, part.brand || '', part.model || '',
        localDay(), warrantyExpiry(localDay(), part.warranty_months, part.warranty_days), part.warranty_months, part.warranty_days,
        part.warranty_type || 'Shop Warranty', part.name)
    }
    if (Array.isArray(p.photos)) {
      const count = one('SELECT COUNT(*) count FROM repair_photos WHERE repair_id=?', id).count
      if (p.photos.length + count > 8) throw new Error('Each repair supports up to eight photos')
      for (const photo of p.photos) run('INSERT INTO repair_photos(repair_id,image,created_at) VALUES (?,?,?)', id, imageData(photo), now())
    }
    addEvent(id, status, current?.status === status ? 'Job details updated' : current ? 'Status changed' : 'Device received')
    audit(current ? 'Repair updated' : 'Repair received', jobNo + ' · ' + status)
    return { id, jobNo }
  }
  register('repairs:save', service, p => tx(() => saveRepair(p).jobNo))

  function invalidateQuality(job) {
    const latest = one('SELECT approved FROM repair_quality WHERE repair_id=? ORDER BY id DESC LIMIT 1', job.id)
    if (latest?.approved) {
      run(`INSERT INTO repair_quality(repair_id,technician,results,notes,approved,created_at) VALUES (?,?,?,'Repair details or parts changed',0,?)`,
        job.id, getUser().name, '{}', now())
      if (job.status === 'Ready for Collection') run("UPDATE repairs SET status='Quality Checking' WHERE id=?", job.id)
    }
  }
  register('repairs:quality', service, ({ id, results, notes, approved }) => tx(() => {
    const job = findRepair(id)
    if (terminal.includes(job.status)) throw new Error('This repair is closed')
    const options = getChecklist(job.device_type)
    const values = Object.fromEntries(options.map(key => {
      const result = results?.[key]
      if (!['Pass', 'Fail', 'Not Applicable'].includes(result)) throw new Error('Complete each quality check')
      return [key, result]
    }))
    if (approved && (qualityBase.some(key => values[key] !== 'Pass') || Object.values(values).includes('Fail'))) {
      throw new Error('Resolve failed checks before approving this repair')
    }
    if (!approved && job.status === 'Ready for Collection') run("UPDATE repairs SET status='Quality Checking' WHERE id=?", job.id)
    run('INSERT INTO repair_quality(repair_id,technician,results,notes,approved,created_at) VALUES (?,?,?,?,?,?)',
      job.id, getUser().name, JSON.stringify(values), text(notes || '', 'quality notes', 1000), Number(Boolean(approved)), now())
    addEvent(job.id, job.status, approved ? 'Quality checklist approved' : 'Quality checklist recorded')
    return true
  }))
  register('repairs:part', service, ({ id, productId, quantity, partId, action }) => tx(() => {
    const job = findRepair(id)
    if (terminal.includes(job.status)) throw new Error('This repair is closed')
    if (action === 'Reserve') {
      const product = one('SELECT id FROM products WHERE id=? AND archived=0', integer(productId, 'product ID'))
      const units = integer(quantity, 'quantity')
      if (!product || availableStock(product.id) < units) throw new Error('Insufficient available stock')
      run("INSERT INTO repair_parts(repair_id,product_id,quantity,state,created_at) VALUES (?,?,?,'Reserved',?)",
        job.id, product.id, units, now())
    } else {
      const item = one(`SELECT rp.*,p.buying_price FROM repair_parts rp JOIN products p ON p.id=rp.product_id
        WHERE rp.id=? AND rp.repair_id=?`, integer(partId, 'part ID'), job.id)
      const transitions = { Consume: ['Reserved', 'Consumed'], Release: ['Reserved', 'Released'], Return: ['Consumed', 'Returned'] }
      const transition = transitions[action]
      if (!item || !transition || item.state !== transition[0]) throw new Error('This part action is no longer available')
      run('UPDATE repair_parts SET state=?,cost_minor=? WHERE id=?', transition[1], action === 'Consume' ? minor(item.buying_price) : item.cost_minor, item.id)
      if (action === 'Consume') movement(item.product_id, -item.quantity, 'Repair part consumed', job.job_no)
      if (action === 'Return') movement(item.product_id, item.quantity, 'Repair part returned', job.job_no)
    }
    invalidateQuality(job)
    addEvent(job.id, job.status, 'Spare parts · ' + action)
    return true
  }))
  register('repairs:payment', service, ({ id, amount, kind, method, requestKey }) => tx(() => {
    const job = findRepair(id)
    if (!['Advance', 'Payment', 'Refund'].includes(kind)) throw new Error('Select a payment type')
    if (kind === 'Refund' && !canManage()) throw new Error('Only a manager can refund a repair payment')
    const key = required(requestKey, 'payment reference', 100)
    const previous = one('SELECT id FROM repair_payments WHERE request_key=? AND repair_id=?', key, job.id)
    if (previous) return previous.id
    const value = minor(amount)
    const alreadyPaid = paid(job.id)
    if (!value) throw new Error('Enter a positive payment amount')
    if (kind !== 'Refund' && (['Cancelled', 'Unrepairable'].includes(job.status) || alreadyPaid + value > minor(job.final_cost || job.estimated_cost))) {
      throw new Error('Payment exceeds the remaining repair balance')
    }
    if (kind === 'Refund' && value > alreadyPaid) throw new Error('Refund exceeds payments received')
    const result = run('INSERT INTO repair_payments(repair_id,amount_minor,method,kind,request_key,created_at) VALUES (?,?,?,?,?,?)',
      job.id, value, api.paymentMethod(method), kind, key, now())
    addEvent(job.id, job.status, kind + ' recorded')
    audit('Repair ' + kind.toLowerCase(), job.job_no + ' · Rs. ' + (value/100).toFixed(2))
    return result.lastInsertRowid
  }))

  return { findRepair, repairList, saveRepair, repairPaid: paid, addRepairEvent: addEvent }
}

module.exports = { registerRepairs }
