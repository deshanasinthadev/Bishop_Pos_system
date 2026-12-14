const { randomUUID } = require('node:crypto')

const STATUSES = new Set(['Quoted', 'Awaiting Approval', 'Approved', 'In Progress', 'On Hold', 'Changes Requested', 'Completed', 'Deployed', 'Maintenance', 'Rejected', 'Cancelled'])
const TASK_STATUSES = new Set(['Todo', 'In Progress', 'Blocked', 'Done'])
const APPROVALS = new Set(['Approved', 'Changes Requested', 'Rejected'])

function registerSoftwareProjects(api) {
  const { register, getDb, getUser, run, tx, required, minor, integer, paymentMethod, reference, now, audit } = api
  const db = () => getDb()
  const enqueue = (entityType, entityId, version, eventType, payload) => {
    run(`INSERT INTO website_outbox(event_id,entity_type,entity_id,entity_version,event_type,payload,created_at,state)
      VALUES(?,?,?,?,?,?,?,'pending')`, randomUUID(), entityType, String(entityId), version, eventType, JSON.stringify(payload), now())
  }
  const projectView = id => {
    const project = db().prepare(`SELECT p.*,c.name client_name,c.email client_email,c.phone client_phone,
      COALESCE((SELECT SUM(amount_minor) FROM software_payments sp WHERE sp.project_id=p.id),0) paid_minor,
      COALESCE((SELECT SUM(total_minor) FROM software_invoices si WHERE si.project_id=p.id),0) invoiced_minor,
      COALESCE((SELECT SUM(total_minor) FROM software_invoices si WHERE si.project_id=p.id),p.quotation_minor) -
        COALESCE((SELECT SUM(amount_minor) FROM software_payments sp WHERE sp.project_id=p.id),0) balance_minor
      FROM software_projects p JOIN software_clients c ON c.id=p.client_id WHERE p.id=?`).get(id)
    if (!project) return null
    project.milestones = db().prepare('SELECT * FROM software_milestones WHERE project_id=? ORDER BY position,id').all(id)
    project.tasks = db().prepare('SELECT * FROM software_tasks WHERE project_id=? ORDER BY CASE status WHEN \'Blocked\' THEN 0 WHEN \'In Progress\' THEN 1 ELSE 2 END,due_on,id').all(id)
    project.payments = db().prepare('SELECT * FROM software_payments WHERE project_id=? ORDER BY id DESC').all(id)
    project.invoices = db().prepare('SELECT i.*,COALESCE((SELECT SUM(amount_minor) FROM software_payments pay WHERE pay.invoice_id=i.id),0) paid_minor FROM software_invoices i WHERE i.project_id=? ORDER BY i.id DESC').all(id)
    project.approvals = db().prepare('SELECT * FROM software_approvals WHERE project_id=? ORDER BY id DESC').all(id)
    return project
  }

  register('software:detail', ['owner','admin'], ({ id }) => projectView(integer(id, 'project ID')))

  register('software:list', ['owner','admin'], () => ({
    clients: db().prepare('SELECT * FROM software_clients ORDER BY name COLLATE NOCASE').all(),
    projects: db().prepare(`SELECT p.id,p.project_no,p.client_id,c.name client_name,p.title,p.status,p.assigned_to,p.due_on,p.progress,p.quotation_minor,p.deposit_minor,p.version,p.updated_at,
      COALESCE((SELECT SUM(amount_minor) FROM software_payments x WHERE x.project_id=p.id),0) paid_minor,
      COALESCE((SELECT SUM(total_minor) FROM software_invoices i WHERE i.project_id=p.id),0) invoiced_minor,
      CASE WHEN EXISTS(SELECT 1 FROM software_invoices i WHERE i.project_id=p.id)
        THEN COALESCE((SELECT SUM(total_minor) FROM software_invoices i WHERE i.project_id=p.id),0)
        ELSE p.quotation_minor END - COALESCE((SELECT SUM(amount_minor) FROM software_payments x WHERE x.project_id=p.id),0) balance_minor
      FROM software_projects p JOIN software_clients c ON c.id=p.client_id ORDER BY p.updated_at DESC,p.id DESC`).all(),
    outbox: db().prepare("SELECT state,COUNT(*) count FROM website_outbox GROUP BY state").all()
  }))

  register('software:clientSave', ['owner','admin'], input => tx(() => {
    const id = input.id ? integer(input.id, 'client ID') : null
    const name = required(input.name, 'client name', 120)
    const email = typeof input.email === 'string' ? input.email.trim().slice(0,160) : ''
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid client email')
    const phone = typeof input.phone === 'string' ? input.phone.trim().slice(0,40) : ''
    const organization = typeof input.organization === 'string' ? input.organization.trim().slice(0,120) : ''
    const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0,1000) : ''
    if (id) {
      run('UPDATE software_clients SET name=?,email=?,phone=?,organization=?,notes=?,updated_at=? WHERE id=?', name,email,phone,organization,notes,now(),id)
      if (!db().prepare('SELECT id FROM software_clients WHERE id=?').get(id)) throw new Error('Client not found')
      audit('Software client updated', String(id))
      return id
    }
    const result = run('INSERT INTO software_clients(name,email,phone,organization,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', name,email,phone,organization,notes,now(),now())
    audit('Software client created', String(result.lastInsertRowid))
    return result.lastInsertRowid
  }))

  register('software:projectSave', ['owner','admin'], input => tx(() => {
    const title = required(input.title, 'project title', 160)
    const clientId = integer(input.clientId, 'client ID')
    if (!db().prepare('SELECT id FROM software_clients WHERE id=?').get(clientId)) throw new Error('Select a valid software client')
    const status = input.status || 'Quoted'
    if (!STATUSES.has(status)) throw new Error('Select a valid project status')
    const quoteMinor = minor(input.quotation || 0, 'quotation')
    const depositMinor = minor(input.deposit || 0, 'deposit')
    if (depositMinor > quoteMinor) throw new Error('Deposit cannot exceed the quotation')
    const requirements = typeof input.requirements === 'string' ? input.requirements.trim().slice(0,8000) : ''
    const assignedTo = typeof input.assignedTo === 'string' ? input.assignedTo.trim().slice(0,120) : ''
    const startOn = typeof input.startOn === 'string' ? input.startOn : ''
    const dueOn = typeof input.dueOn === 'string' ? input.dueOn : ''
    for (const date of [startOn,dueOn]) if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter a valid project date')
    const progress = integer(input.progress ?? 0, 'progress', 0, 100)
    const id = input.id ? integer(input.id, 'project ID') : null
    let projectId, version
    if (id) {
      const old = db().prepare('SELECT version,quotation_minor,deposit_minor FROM software_projects WHERE id=?').get(id)
      if (!old) throw new Error('Project not found')
      if (quoteMinor < old.deposit_minor) throw new Error('Quotation cannot be less than deposits already received')
      version = old.version + 1
      run('UPDATE software_projects SET client_id=?,title=?,requirements=?,status=?,assigned_to=?,start_on=?,due_on=?,quotation_minor=?,deposit_minor=?,progress=?,version=?,updated_at=? WHERE id=?',clientId,title,requirements,status,assignedTo,startOn,dueOn,quoteMinor,depositMinor,progress,version,now(),id)
      projectId = id
    } else {
      const projectNo = reference('SW')
      const result = run('INSERT INTO software_projects(project_no,client_id,title,requirements,status,assigned_to,start_on,due_on,quotation_minor,deposit_minor,progress,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?)',projectNo,clientId,title,requirements,status,assignedTo,startOn,dueOn,quoteMinor,depositMinor,progress,now(),now())
      projectId = result.lastInsertRowid
      version = 1
    }
    const project = projectView(projectId)
    enqueue('software_project', projectId, version, 'software_project.updated', {
      project_no: project.project_no, title: project.title, status: project.status,
      progress: project.progress, due_on: project.due_on,
      milestones: project.milestones.map(({ title: milestone, status: milestoneStatus, completed_at }) => ({ title: milestone, status: milestoneStatus, completed_at }))
    })
    audit(id ? 'Software project updated' : 'Software project created', project.project_no)
    return project
  }))

  register('software:milestoneSave', ['owner','admin'], input => tx(() => {
    const projectId = integer(input.projectId, 'project ID')
    if (!db().prepare('SELECT id FROM software_projects WHERE id=?').get(projectId)) throw new Error('Project not found')
    const title = required(input.title, 'milestone title', 160)
    const status = input.status === 'Done' ? 'Done' : input.status === 'In Progress' ? 'In Progress' : 'Planned'
    const dueOn = typeof input.dueOn === 'string' ? input.dueOn : ''
    if (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) throw new Error('Enter a valid milestone date')
    const id = input.id ? integer(input.id, 'milestone ID') : null
    if (id) run('UPDATE software_milestones SET title=?,description=?,status=?,due_on=?,completed_at=? WHERE id=? AND project_id=?',title,String(input.description||'').slice(0,1000),status,dueOn,status==='Done'?now():null,id,projectId)
    else run('INSERT INTO software_milestones(project_id,title,description,status,due_on,position,created_at) VALUES(?,?,?,?,?,COALESCE((SELECT MAX(position)+1 FROM software_milestones WHERE project_id=?),0),?)',projectId,title,String(input.description||'').slice(0,1000),status,dueOn,projectId,now())
    const project = db().prepare('SELECT version FROM software_projects WHERE id=?').get(projectId)
    run('UPDATE software_projects SET version=version+1,updated_at=? WHERE id=?',now(),projectId)
    const updated = projectView(projectId)
    enqueue('software_project',projectId,project.version+1,'software_project.milestone_updated',{
      project_no:updated.project_no,title:updated.title,status:updated.status,progress:updated.progress,due_on:updated.due_on,
      milestones:updated.milestones.map(({title:milestone,status:milestoneStatus,completed_at})=>({title:milestone,status:milestoneStatus,completed_at}))
    })
    audit('Software milestone updated', `${updated.project_no}: ${title}`)
    return updated
  }))

  register('software:taskSave', ['owner','admin'], input => tx(() => {
    const projectId = integer(input.projectId, 'project ID')
    if (!db().prepare('SELECT id FROM software_projects WHERE id=?').get(projectId)) throw new Error('Project not found')
    const title = required(input.title, 'task title', 180)
    const status = input.status || 'Todo'
    if (!TASK_STATUSES.has(status)) throw new Error('Select a valid task status')
    const priority = ['Low','Normal','High','Urgent'].includes(input.priority) ? input.priority : 'Normal'
    const id = input.id ? integer(input.id, 'task ID') : null
    const assigned = typeof input.assignedTo === 'string' ? input.assignedTo.trim().slice(0,120) : ''
    const due = typeof input.dueOn === 'string' ? input.dueOn : ''
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('Enter a valid task due date')
    if (id) run('UPDATE software_tasks SET title=?,assigned_to=?,status=?,priority=?,due_on=?,updated_at=? WHERE id=? AND project_id=?',title,assigned,status,priority,due,now(),id,projectId)
    else run('INSERT INTO software_tasks(project_id,title,assigned_to,status,priority,due_on,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',projectId,title,assigned,status,priority,due,now(),now())
    audit(id ? 'Software task updated' : 'Software task created', String(projectId))
    return projectView(projectId)
  }))

  register('software:payment', ['owner','admin'], input => tx(() => {
    const projectId = integer(input.projectId, 'project ID')
    const project = projectView(projectId)
    if (!project) throw new Error('Project not found')
    const amountMinor = minor(input.amount, 'payment amount')
    if (!amountMinor) throw new Error('Enter a payment amount')
    if (amountMinor > project.balance_minor) throw new Error('Payment exceeds the outstanding project balance')
    const method = paymentMethod(input.method, false, amountMinor)
    const kind = ['Deposit','Partial','Final'].includes(input.kind) ? input.kind : 'Partial'
    const invoiceId = input.invoiceId ? integer(input.invoiceId, 'invoice ID') : null
    if (invoiceId) {
      const invoice = db().prepare('SELECT total_minor FROM software_invoices WHERE id=? AND project_id=?').get(invoiceId,projectId)
      if (!invoice) throw new Error('Invoice not found for this project')
      const alreadyPaid = db().prepare('SELECT COALESCE(SUM(amount_minor),0) amount FROM software_payments WHERE invoice_id=?').get(invoiceId).amount
      if (alreadyPaid + amountMinor > invoice.total_minor) throw new Error('Payment exceeds the outstanding invoice balance')
    }
    const result = run('INSERT INTO software_payments(project_id,invoice_id,amount_minor,kind,method,reference,created_at) VALUES(?,?,?,?,?,?,?)',projectId,invoiceId,amountMinor,kind,method,String(input.reference||'').slice(0,100),now())
    audit('Software project payment received', `${project.project_no}: ${amountMinor}`)
    return result.lastInsertRowid
  }))

  register('software:invoice', ['owner','admin'], input => tx(() => {
    const projectId = integer(input.projectId, 'project ID')
    const project = projectView(projectId)
    if (!project) throw new Error('Project not found')
    const totalMinor = minor(input.total ?? project.quotation_minor / 100, 'invoice total')
    if (!totalMinor) throw new Error('Invoice total must be greater than zero')
    const invoiceNo = reference('SWI')
    const result = run('INSERT INTO software_invoices(invoice_no,project_id,total_minor,description,created_at) VALUES(?,?,?,?,?)',invoiceNo,projectId,totalMinor,String(input.description||project.title).slice(0,240),now())
    audit('Software project invoice created', invoiceNo)
    return { id: result.lastInsertRowid, invoiceNo, total: totalMinor / 100 }
  }))

  register('software:approval', ['owner','admin'], input => tx(() => {
    const projectId = integer(input.projectId, 'project ID')
    const project = projectView(projectId)
    if (!project) throw new Error('Project not found')
    if (!APPROVALS.has(input.decision)) throw new Error('Select a valid approval decision')
    const note = typeof input.note === 'string' ? input.note.trim().slice(0,1000) : ''
    run('INSERT INTO software_approvals(project_id,decision,note,recorded_by,created_at) VALUES(?,?,?,?,?)',projectId,input.decision,note,getUser()?.id||null,now())
    const status = input.decision
    const updated = db().prepare('SELECT version FROM software_projects WHERE id=?').get(projectId)
    run('UPDATE software_projects SET status=?,version=version+1,updated_at=? WHERE id=?',status,now(),projectId)
    const next = projectView(projectId)
    enqueue('software_project',projectId,updated.version+1,'software_project.approval_recorded',{project_no:next.project_no,title:next.title,status:next.status,progress:next.progress,due_on:next.due_on,milestones:next.milestones.map(m=>({title:m.title,status:m.status,completed_at:m.completed_at}))})
    audit('Software client approval recorded', `${next.project_no}: ${input.decision}`)
    return next
  }))
}

module.exports = { registerSoftwareProjects }
