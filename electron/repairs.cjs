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
  const { register, run, one, rows, tx, audit, now, text, required, minor, integer, localDay, checkedDate, warrantyExpiry, phoneInternational,
    PHOTO_CATEGORIES, ASSIGNMENT_STATUSES, REPAIR_PRIORITIES,
    DEFAULT_WARRANTY_TERMS, reference, availableStock, movement, imageData, canManage, getUser, manage, safeStorage, service } = api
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
  const safeRepair = job => {
    if (!job) return job
    const { device_password_enc: encrypted, ...rest } = job
    return { ...rest, has_device_password: Boolean(encrypted) }
  }
  const flagValue = (value, current = 0) => {
    if (value === undefined || value === null || value === '') return Number(current || 0)
    return value === true || value === 1 || value === '1' || value === 'on' || value === 'Yes' || value === 'yes' ? 1 : 0
  }
  const encryptDevicePassword = value => {
    const password = String(value || '')
    if (!password) return ''
    if (!safeStorage?.isEncryptionAvailable?.()) throw new Error('Encrypted device password storage is unavailable on this device')
    return 'safe:' + safeStorage.encryptString(password).toString('base64')
  }
  const decryptDevicePassword = value => {
    if (!value) return ''
    if (!String(value).startsWith('safe:')) return ''
    if (!safeStorage?.isEncryptionAvailable?.()) throw new Error('Encrypted device password storage is unavailable on this device')
    return safeStorage.decryptString(Buffer.from(String(value).slice(5), 'base64'))
  }
  const photoCategory = (value, fallback = 'Received Condition') => {
    const category = text(value || fallback, 'photo category', 80)
    if (!PHOTO_CATEGORIES.includes(category)) throw new Error('Select a valid photo category')
    return category
  }
  const normalizePhoto = photo => {
    if (typeof photo === 'string') return { image: photo, category: 'Received Condition', description: '' }
    if (!photo || typeof photo !== 'object') throw new Error('Invalid repair photo')
    return { image: photo.image, category: photoCategory(photo.category), description: text(photo.description || '', 'photo description', 250) }
  }
  const addAssignmentEvent = (assignmentId, status, details = '') => run(
    'INSERT INTO repair_assignment_events(assignment_id,status,details,user_id,created_at) VALUES (?,?,?,?,?)',
    assignmentId, status, text(details || status, 'assignment details', 1000), getUser().id, now())
  function assignmentDetail(id) {
    const assignment = one(`SELECT a.*,r.job_no,r.device_type,r.brand,r.model,r.serial_number,r.reported_fault,r.status repair_status
      FROM repair_assignments a JOIN repairs r ON r.id=a.repair_id WHERE a.id=?`, integer(id, 'assignment ID'))
    if (!assignment) throw new Error('Technician assignment not found')
    return { ...assignment, agreed_cost: (assignment.agreed_cost_minor || 0)/100,
      final_cost: assignment.final_cost_minor == null ? null : assignment.final_cost_minor/100,
      events: rows('SELECT e.*,u.name user FROM repair_assignment_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.assignment_id=? ORDER BY e.id', assignment.id) }
  }

  function repairList(search = '') {
    const needle = '%' + text(search, 'search', 100) + '%'
    return rows(`SELECT r.*,c.name customer,c.phone,c.whatsapp_number,c.email,
      COALESCE((SELECT SUM(CASE WHEN kind='Refund' THEN -amount_minor ELSE amount_minor END)
        FROM repair_payments WHERE repair_id=r.id),0)/100.0 paid,
      (SELECT COUNT(*) FROM repair_photos WHERE repair_id=r.id) photo_count,
      (SELECT status FROM repair_assignments WHERE repair_id=r.id ORDER BY id DESC LIMIT 1) assignment_status
      FROM repairs r LEFT JOIN customers c ON c.id=r.customer_id
      WHERE r.job_no LIKE ? OR r.serial_number LIKE ? OR c.phone LIKE ? OR c.whatsapp_number LIKE ? OR c.name LIKE ?
        OR r.device_type LIKE ? OR r.brand LIKE ? OR r.model LIKE ? OR r.status LIKE ? OR r.technician LIKE ?
        OR r.repair_category LIKE ? OR r.priority LIKE ? OR r.reported_fault LIKE ? OR r.reported_issues LIKE ?
      ORDER BY r.id DESC LIMIT 500`, ...Array(13).fill(needle)).map(safeRepair)
  }
  register('repairs:list', service, ({ search }) => repairList(search))
  register('repairs:detail', service, ({ id }) => {
    const job = findRepair(id)
    const customer = job.customer_id ? one('SELECT id,name,phone,whatsapp_number,address,email FROM customers WHERE id=?', job.customer_id) : null
    const parts = rows(`SELECT rp.id,rp.state,rp.product_id,rp.quantity,p.name,
      ${canManage() ? 'rp.cost_minor' : 'NULL'} cost_minor FROM repair_parts rp JOIN products p ON p.id=rp.product_id
      WHERE rp.repair_id=? ORDER BY rp.id DESC`, job.id)
    const checklist = getChecklist(job.device_type)
    const quality = rows('SELECT * FROM repair_quality WHERE repair_id=? ORDER BY id DESC', job.id)
      .map(entry => ({ ...entry, results: JSON.parse(entry.results) }))
    const events = rows(`SELECT e.*,u.name technician FROM repair_events e LEFT JOIN users u ON u.id=e.user_id
      WHERE e.repair_id=? ORDER BY e.id`, job.id)
    return { ...safeRepair(job), customer: customer?.name ?? null, phone: customer?.phone ?? null,
      whatsapp_number: customer?.whatsapp_number ?? null, address: customer?.address ?? null, paid: paid(job.id)/100, parts, checklist, quality, events,
      payments: rows('SELECT * FROM repair_payments WHERE repair_id=? ORDER BY id DESC', job.id),
      photos: rows('SELECT * FROM repair_photos WHERE repair_id=? ORDER BY id', job.id),
      assignments: rows('SELECT * FROM repair_assignments WHERE repair_id=? ORDER BY id DESC', job.id).map(assignment => assignmentDetail(assignment.id)),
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
    if (current?.status === 'Awaiting Quotation Approval' &&
      ['Waiting for Spare Parts', 'Repairing', 'Quality Checking', 'Repair Completed'].includes(status) &&
      !one("SELECT id FROM quotations WHERE repair_id=? AND status='Approved'", current.id)) {
      throw new Error('Record customer approval of the repair quotation before starting chargeable work')
    }
    const priority = p.priority ?? current?.priority ?? 'Normal'
    if (!REPAIR_PRIORITIES.includes(priority)) throw new Error('Select a valid repair priority')
    const devicePassword = p.clearDevicePassword ? '' :
      (typeof p.devicePassword === 'string' && p.devicePassword ? encryptDevicePassword(p.devicePassword) : current?.device_password_enc || '')
    const customerId = p.customerId ? integer(p.customerId, 'customer ID') : null
    const values = [customerId, device, text(p.brand || '', 'brand', 80), text(p.model || '', 'model', 80),
      text(p.serialNumber || '', 'serial number', 100), required(p.reportedFault, 'reported fault', 1000),
      text(p.diagnosis || '', 'diagnosis', 2000), status, estimate/100, finalCost/100, text(p.technician || '', 'technician', 100),
      p.expectedDate ? checkedDate(p.expectedDate, 'target date') : '', text(p.notes || '', 'notes', 2000),
      text(p.physicalCondition ?? current?.physical_condition ?? '', 'physical condition', 1000),
      text(p.accessories ?? current?.accessories ?? '', 'accessories', 500), labour, warranty, now(),
      text(p.reportedIssues ?? current?.reported_issues ?? '', 'reported issues', 2000),
      flagValue(p.physicalDamage, current?.physical_damage), flagValue(p.liquidDamage, current?.liquid_damage),
      text(p.repairCategory ?? current?.repair_category ?? '', 'repair category', 100), priority, devicePassword]
    const jobNo = current?.job_no || reference(one("SELECT value FROM settings WHERE key='repairPrefix'").value)
    let id = current?.id
    if (current) {
      run(`UPDATE repairs SET customer_id=?,device_type=?,brand=?,model=?,serial_number=?,reported_fault=?,diagnosis=?,status=?,
        estimated_cost=?,final_cost=?,technician=?,expected_date=?,notes=?,physical_condition=?,accessories=?,labour_minor=?,warranty_months=?,updated_at=?,
        reported_issues=?,physical_damage=?,liquid_damage=?,repair_category=?,priority=?,device_password_enc=?
        WHERE id=?`, ...values, id)
      if (current.device_type !== device || current.reported_fault !== values[5] || current.diagnosis !== values[6]) invalidateQuality(current)
    } else {
      id = run(`INSERT INTO repairs(job_no,customer_id,device_type,brand,model,serial_number,reported_fault,diagnosis,status,
        estimated_cost,final_cost,technician,expected_date,notes,physical_condition,accessories,labour_minor,warranty_months,updated_at,
        reported_issues,physical_damage,liquid_damage,repair_category,priority,device_password_enc,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, jobNo, ...values, now()).lastInsertRowid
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
      if (p.photos.length + count > 30) throw new Error('Each repair supports up to thirty categorized photos')
      for (const photo of p.photos) {
        const normalized = normalizePhoto(photo)
        run('INSERT INTO repair_photos(repair_id,image,category,description,created_at,updated_at) VALUES (?,?,?,?,?,?)',
          id, imageData(normalized.image), normalized.category, normalized.description, now(), now())
      }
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

  register('repairs:photoAdd', service, ({ repairId, photos }) => tx(() => {
    const job = findRepair(repairId)
    if (!Array.isArray(photos) || !photos.length) throw new Error('Select at least one photo')
    const count = one('SELECT COUNT(*) count FROM repair_photos WHERE repair_id=?', job.id).count
    if (count + photos.length > 30) throw new Error('Each repair supports up to thirty categorized photos')
    for (const photo of photos) {
      const normalized = normalizePhoto(photo)
      run('INSERT INTO repair_photos(repair_id,image,category,description,created_at,updated_at) VALUES (?,?,?,?,?,?)',
        job.id, imageData(normalized.image), normalized.category, normalized.description, now(), now())
    }
    addEvent(job.id, job.status, 'Repair photos added')
    audit('Repair photos added', job.job_no)
    return true
  }))
  register('repairs:photoUpdate', service, ({ id, image, category, description }) => tx(() => {
    const photo = one('SELECT * FROM repair_photos WHERE id=?', integer(id, 'photo ID'))
    if (!photo) throw new Error('Repair photo not found')
    run('UPDATE repair_photos SET image=?,category=?,description=?,updated_at=? WHERE id=?',
      image ? imageData(image) : photo.image, category ? photoCategory(category) : photo.category,
      description !== undefined ? text(description, 'photo description', 250) : photo.description, now(), photo.id)
    addEvent(photo.repair_id, findRepair(photo.repair_id).status, 'Repair photo updated')
    return true
  }))
  register('repairs:photoDelete', service, ({ id }) => tx(() => {
    const photo = one('SELECT * FROM repair_photos WHERE id=?', integer(id, 'photo ID'))
    if (!photo) throw new Error('Repair photo not found')
    const job = findRepair(photo.repair_id)
    run('DELETE FROM repair_photos WHERE id=?', photo.id)
    addEvent(job.id, job.status, 'Repair photo removed')
    audit('Repair photo deleted', job.job_no + ' · ' + (photo.category || 'Photo'))
    return true
  }))
  register('repairs:devicePassword', manage, ({ id }) => {
    const job = findRepair(id)
    try { return decryptDevicePassword(job.device_password_enc) } catch { return '' }
  })

  register('repairs:assignmentSave', service, p => tx(() => {
    const job = findRepair(p.repairId)
    if (terminal.includes(job.status)) throw new Error('This repair job is closed')
    const timestamp = now()
    const fields = {
      technician_name: required(p.technicianName, 'technician name', 120),
      center_name: text(p.centerName || '', 'repair center', 150),
      phone: text(p.phone || '', 'technician phone', 40),
      whatsapp_number: text(p.whatsappNumber || p.phone || '', 'technician WhatsApp', 40),
      description: text(p.description || '', 'assignment description', 2000),
      expected_date: p.expectedDate ? checkedDate(p.expectedDate, 'expected date') : '',
      agreed_cost_minor: minor(p.agreedCost || 0, 'agreed technician cost'),
      include_customer_contact: flagValue(p.includeCustomerContact),
      diagnosis: text(p.diagnosis || '', 'external diagnosis', 2000),
      quotation_notes: text(p.quotationNotes || '', 'external quotation', 2000),
      required_parts: text(p.requiredParts || '', 'required parts', 1000),
      repair_notes: text(p.repairNotes || '', 'external repair notes', 2000),
      completed_work: text(p.completedWork || '', 'completed work', 2000),
      final_cost_minor: p.finalCost === undefined || p.finalCost === null || p.finalCost === '' ? null : minor(p.finalCost, 'external final cost')
    }
    let assignmentId = p.id ? integer(p.id, 'assignment ID') : null
    const existing = assignmentId ? one('SELECT * FROM repair_assignments WHERE id=? AND repair_id=?', assignmentId, job.id) : null
    if (p.id && !existing) throw new Error('Technician assignment not found')
    if (existing) {
      run(`UPDATE repair_assignments SET technician_name=?,center_name=?,phone=?,whatsapp_number=?,description=?,expected_date=?,
        agreed_cost_minor=?,include_customer_contact=?,diagnosis=?,quotation_notes=?,required_parts=?,repair_notes=?,completed_work=?,
        final_cost_minor=?,updated_at=? WHERE id=?`,
        fields.technician_name, fields.center_name, fields.phone, fields.whatsapp_number, fields.description, fields.expected_date,
        fields.agreed_cost_minor, fields.include_customer_contact, fields.diagnosis, fields.quotation_notes, fields.required_parts,
        fields.repair_notes, fields.completed_work, fields.final_cost_minor, timestamp, existing.id)
    } else {
      assignmentId = run(`INSERT INTO repair_assignments(repair_id,technician_name,center_name,phone,whatsapp_number,status,description,
        expected_date,agreed_cost_minor,include_customer_contact,diagnosis,quotation_notes,required_parts,repair_notes,completed_work,
        final_cost_minor,assigned_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        job.id, fields.technician_name, fields.center_name, fields.phone, fields.whatsapp_number, 'Assigned', fields.description,
        fields.expected_date, fields.agreed_cost_minor, fields.include_customer_contact, fields.diagnosis, fields.quotation_notes,
        fields.required_parts, fields.repair_notes, fields.completed_work, fields.final_cost_minor, getUser().id, timestamp, timestamp).lastInsertRowid
      addAssignmentEvent(assignmentId, 'Assigned', 'Job assigned to ' + fields.technician_name)
    }
    addEvent(job.id, job.status, 'External technician assignment ' + (existing ? 'updated' : 'created') + ' · ' + fields.technician_name)
    audit(existing ? 'Technician assignment updated' : 'Technician assignment created', job.job_no + ' · ' + fields.technician_name)
    return assignmentDetail(assignmentId)
  }))
  register('repairs:assignmentDetail', service, ({ id }) => assignmentDetail(id))
  register('repairs:assignmentStatus', service, p => tx(() => {
    const assignment = one('SELECT * FROM repair_assignments WHERE id=?', integer(p.id, 'assignment ID'))
    if (!assignment) throw new Error('Technician assignment not found')
    const status = p.status
    if (!ASSIGNMENT_STATUSES.includes(status)) throw new Error('Select a valid assignment status')
    const stamp = status === 'Sent to Technician' ? { sent_at: now() } : status === 'Accepted' ? { accepted_at: now() } :
      status === 'Completed' ? { completed_at: now() } : {}
    const merged = {
      diagnosis: p.diagnosis !== undefined ? text(p.diagnosis, 'external diagnosis', 2000) : assignment.diagnosis,
      quotation_notes: p.quotationNotes !== undefined ? text(p.quotationNotes, 'external quotation', 2000) : assignment.quotation_notes,
      required_parts: p.requiredParts !== undefined ? text(p.requiredParts, 'required parts', 1000) : assignment.required_parts,
      repair_notes: p.repairNotes !== undefined ? text(p.repairNotes, 'external repair notes', 2000) : assignment.repair_notes,
      completed_work: p.completedWork !== undefined ? text(p.completedWork, 'completed work', 2000) : assignment.completed_work,
      final_cost_minor: p.finalCost === undefined || p.finalCost === null || p.finalCost === '' ? assignment.final_cost_minor : minor(p.finalCost, 'external final cost')
    }
    run(`UPDATE repair_assignments SET status=?,diagnosis=?,quotation_notes=?,required_parts=?,repair_notes=?,completed_work=?,
      final_cost_minor=?,sent_at=COALESCE(?,sent_at),accepted_at=COALESCE(?,accepted_at),completed_at=COALESCE(?,completed_at),updated_at=?
      WHERE id=?`, status, merged.diagnosis, merged.quotation_notes, merged.required_parts, merged.repair_notes, merged.completed_work,
      merged.final_cost_minor, stamp.sent_at || null, stamp.accepted_at || null, stamp.completed_at || null, now(), assignment.id)
    addAssignmentEvent(assignment.id, status, p.details || status)
    const job = findRepair(assignment.repair_id)
    addEvent(job.id, job.status, 'External technician · ' + status)
    audit('Technician assignment status', job.job_no + ' · ' + status)
    return assignmentDetail(assignment.id)
  }))

  return { findRepair, repairList, saveRepair, repairPaid: paid, addRepairEvent: addEvent,
    decryptDevicePassword: value => { try { return decryptDevicePassword(value) } catch { return '' } } }
}

module.exports = { registerRepairs }
