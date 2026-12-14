import { useEffect, useState, type FormEvent } from 'react'
import { Badge, Empty, Field, Heading, InlineError, Modal, Save, Table, TextArea } from './ui'
import { money, messageOf } from './ui-helpers'
import type { Row } from './types'
import { ArrowUpRight, Check, CircleDollarSign, Code2, FileText, Plus, RotateCw, Users, X } from 'lucide-react'
import './Software.css'

type Project = Row & { id: number; project_no: string; title: string; status: string; progress: number; quotation_minor: number; paid_minor: number; balance_minor: number; milestones: Row[]; tasks: Row[]; payments: Row[]; invoices: Row[]; approvals: Row[] }
type SoftwareData = { clients: Row[]; projects: Row[]; outbox: Row[] }
const statuses = ['Quoted','Awaiting Approval','Approved','In Progress','On Hold','Changes Requested','Completed','Deployed','Maintenance','Rejected','Cancelled']
const f = (form: HTMLFormElement, key: string) => new FormData(form).get(key)?.toString().trim() || ''
const cash = (minor: unknown) => money(Number(minor || 0) / 100)

export function SoftwareDivision() {
  const [data, setData] = useState<SoftwareData>({ clients: [], projects: [], outbox: [] })
  const [project, setProject] = useState<Project | null>(null)
  const [mode, setMode] = useState<'project'|'client'|'milestone'|'task'|'payment'|'invoice'|'approval'|null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  async function refresh() {
    setError('')
    try {
      const next = await window.bishop.request<SoftwareData>('software:list')
      setData(next)
      if (project) {
        const detail = await window.bishop.request<Project>('software:detail', { id: project.id })
        if (detail) setProject(detail)
      }
    } catch (reason) { setError(messageOf(reason)) }
  }
  useEffect(() => {
    let active = true
    window.bishop.request<SoftwareData>('software:list').then(next => { if (active) setData(next) })
      .catch(reason => { if (active) setError(messageOf(reason)) })
    return () => { active = false }
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true); setError(''); setNotice('')
    try {
      let result: unknown
      if (mode === 'client') {
        result = await window.bishop.request<number>('software:clientSave', { name:f(form,'name'), organization:f(form,'organization'), email:f(form,'email'), phone:f(form,'phone'), notes:f(form,'notes') })
        setNotice('Client record saved')
      } else if (mode === 'project') {
        result = await window.bishop.request<Project>('software:projectSave', { clientId:Number(f(form,'clientId')), title:f(form,'title'), requirements:f(form,'requirements'), status:f(form,'status'), assignedTo:f(form,'assignedTo'), startOn:f(form,'startOn'), dueOn:f(form,'dueOn'), quotation:Number(f(form,'quotation')||0), deposit:Number(f(form,'deposit')||0), progress:Number(f(form,'progress')||0) })
        setProject(result as Project); setNotice('Software project saved')
      } else if (mode === 'milestone' && project) {
        result = await window.bishop.request<Project>('software:milestoneSave', { projectId:project.id, title:f(form,'title'), description:f(form,'description'), dueOn:f(form,'dueOn'), status:f(form,'status') })
        setProject(result as Project); setNotice('Milestone saved')
      } else if (mode === 'task' && project) {
        result = await window.bishop.request<Project>('software:taskSave', { projectId:project.id, title:f(form,'title'), assignedTo:f(form,'assignedTo'), dueOn:f(form,'dueOn'), status:f(form,'status'), priority:f(form,'priority') })
        setProject(result as Project); setNotice('Task saved')
      } else if (mode === 'payment' && project) {
        await window.bishop.request('software:payment', { projectId:project.id, invoiceId:f(form,'invoiceId') ? Number(f(form,'invoiceId')) : null, amount:Number(f(form,'amount')), kind:f(form,'kind'), method:f(form,'method'), reference:f(form,'reference') })
        setProject(await window.bishop.request<Project>('software:detail',{id:project.id})); setNotice('Payment recorded')
      } else if (mode === 'invoice' && project) {
        const invoice = await window.bishop.request<{invoiceNo:string}>('software:invoice', { projectId:project.id, total:f(form,'total') ? Number(f(form,'total')) : undefined, description:f(form,'description') })
        setNotice(`Invoice ${invoice.invoiceNo} created`)
      } else if (mode === 'approval' && project) {
        result = await window.bishop.request<Project>('software:approval', { projectId:project.id, decision:f(form,'decision'), note:f(form,'note') })
        setProject(result as Project); setNotice('Client approval decision recorded')
      }
      setMode(null)
      await refresh()
    } catch (reason) { setError(messageOf(reason)) }
    finally { setBusy(false) }
  }
  async function advanceMilestone(milestone: Row) {
    if (!project) return
    const sequence = ['Planned','In Progress','Done']
    const status = sequence[(sequence.indexOf(String(milestone.status)) + 1) % sequence.length]
    try {
      const next = await window.bishop.request<Project>('software:milestoneSave', { projectId:project.id, id:milestone.id, title:milestone.title, description:milestone.description, status, dueOn:milestone.due_on })
      setProject(next)
    } catch (reason) { setError(messageOf(reason)) }
  }
  async function advanceTask(task: Row) {
    if (!project) return
    const sequence = ['Todo','In Progress','Blocked','Done']
    const status = sequence[(sequence.indexOf(String(task.status)) + 1) % sequence.length]
    try {
      const next = await window.bishop.request<Project>('software:taskSave', { projectId:project.id, id:task.id, title:task.title, assignedTo:task.assigned_to, status, priority:task.priority, dueOn:task.due_on })
      setProject(next)
    } catch (reason) { setError(messageOf(reason)) }
  }
  const active = data.projects.filter(p => !['Completed','Deployed','Cancelled','Rejected'].includes(String(p.status))).length
  const billed = data.projects.reduce((sum,p) => sum+Number(p.quotation_minor||0),0)
  const outstanding = data.projects.reduce((sum,p) => sum+Math.max(0,Number(p.balance_minor ?? (Number(p.quotation_minor||0)-Number(p.paid_minor||0)))),0)
  const filtered = data.projects.filter(p => !statusFilter || p.status === statusFilter)

  return <div className="software-page">
    <Heading title="Software Division" description="Client delivery, milestones, approvals and project finances — kept separate from repair jobs."
      action={<div className="actions"><button className="button secondary" onClick={()=>setMode('client')}><Users size={16}/> New client</button><button className="button primary" onClick={()=>setMode('project')}><Plus size={16}/> New project</button></div>} />
    <InlineError message={error}/>{notice && <div className="success-banner"><Check size={16}/>{notice}<button className="icon-button" onClick={()=>setNotice('')} aria-label="Dismiss"><X size={15}/></button></div>}
    <div className="metric-grid">
      <article className="metric-card"><span className="metric-icon blue"><Code2 size={18}/></span><div><small>Active projects</small><strong>{active}</strong></div></article>
      <article className="metric-card"><span className="metric-icon violet"><Users size={18}/></span><div><small>Clients</small><strong>{data.clients.length}</strong></div></article>
      <article className="metric-card"><span className="metric-icon green"><CircleDollarSign size={18}/></span><div><small>Quoted value</small><strong>{money(billed/100)}</strong></div></article>
      <article className="metric-card"><span className="metric-icon amber"><FileText size={18}/></span><div><small>Outstanding project balance</small><strong>{money(outstanding/100)}</strong></div></article>
    </div>
    <section className="panel software-sync-note"><span className="metric-icon amber"><RotateCw size={18}/></span><div><strong>Website synchronization is safely paused</strong><p>POS-side changes are retained in the durable local outbox. The website repository does not currently publish the requested integration API contract, so no request format or endpoint is being guessed.</p><small>{data.outbox.reduce((n,row)=>n+Number(row.count||0),0)} queued event(s) · nothing has been transmitted</small></div><button className="button secondary" onClick={()=>void refresh()}><RotateCw size={15}/> Refresh</button></section>

    <div className="section-heading"><div><h2>Projects</h2><p>Software engagements are independent records and do not appear in the repair lifecycle.</p></div><label className="field filter-field"><span>Status</span><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</select></label></div>
    <Table<Row> rows={filtered} empty="No software projects yet" columns={[
      {label:'Project',cell:r=><button className="text-link" onClick={()=>void window.bishop.request<Project>('software:detail',{id:r.id}).then(setProject).catch(reason=>setError(messageOf(reason)))}><strong>{String(r.title)}</strong><small>{String(r.project_no)}</small></button>},
      {label:'Client',cell:r=><span>{String(r.client_name)}</span>}, {label:'Status',cell:r=><Badge status={String(r.status)}/>},
      {label:'Progress',cell:r=><span className="progress-cell"><span className="progress-track"><i style={{width:`${Number(r.progress)}%`}}/></span>{Number(r.progress)}%</span>},
      {label:'Quote',cell:r=>cash(r.quotation_minor)}, {label:'Paid',cell:r=>cash(r.paid_minor)},
      {label:'Due',cell:r=>String(r.due_on||'—')}, {label:'Assigned to',cell:r=>String(r.assigned_to||'Unassigned')}
    ]}/>
    {project && <Modal title={`${project.project_no} · ${project.title}`} wide onClose={()=>setProject(null)}>
      <div className="software-project-detail">
        <div className="software-project-summary"><div><Badge status={project.status}/><p>{String(project.client_name)} · {String(project.assigned_to||'Unassigned')}</p><div className="progress-track"><i style={{width:`${Number(project.progress)}%`}}/></div><small>{Number(project.progress)}% complete · due {String(project.due_on||'not set')}</small></div><div className="project-money"><small>Quoted {cash(project.quotation_minor)}</small><strong>Balance {cash(project.balance_minor)}</strong></div></div>
        <p className="project-requirements">{String(project.requirements||'No requirements recorded.')}</p>
        <div className="actions wrap-actions"><button className="button secondary" onClick={()=>setMode('milestone')}><Plus size={15}/> Milestone</button><button className="button secondary" onClick={()=>setMode('task')}><Plus size={15}/> Task</button><button className="button secondary" onClick={()=>setMode('invoice')}><FileText size={15}/> Invoice</button><button className="button secondary" onClick={()=>setMode('payment')}><CircleDollarSign size={15}/> Payment</button><button className="button secondary" onClick={()=>setMode('approval')}><Check size={15}/> Approval</button><button className="button secondary" onClick={()=>setMode('project')}><ArrowUpRight size={15}/> Edit project</button></div>
        <div className="software-detail-grid">
          <section><h3>Milestones</h3>{project.milestones.length ? project.milestones.map(m=><div className="software-line" key={String(m.id)}><div><strong>{String(m.title)}</strong><small>{String(m.due_on||'No due date')}</small></div><div className="software-line-actions"><Badge status={String(m.status)}/><button className="button secondary" onClick={()=>void advanceMilestone(m)}>Next</button></div></div>):<Empty title="No milestones" detail="Break delivery into client-visible stages."/>}</section>
          <section><h3>Tasks</h3>{project.tasks.length ? project.tasks.map(t=><div className="software-line" key={String(t.id)}><div><strong>{String(t.title)}</strong><small>{String(t.assigned_to||'Unassigned')} · {String(t.priority)} · {String(t.due_on||'No due date')}</small></div><div className="software-line-actions"><Badge status={String(t.status)}/><button className="button secondary" onClick={()=>void advanceTask(t)}>Next</button></div></div>):<Empty title="No tasks" detail="Add work items for the assigned team."/>}</section>
          <section><h3>Invoices & payments</h3>{project.invoices.map(i=><div className="software-line" key={String(i.id)}><div><strong>{String(i.invoice_no)}</strong><small>{String(i.description)}</small></div><span>{cash(i.total_minor)} · paid {cash(i.paid_minor)}</span></div>)}{project.payments.map(p=><div className="software-line" key={`p${String(p.id)}`}><div><strong>{String(p.kind)} · {cash(p.amount_minor)}</strong><small>{String(p.method)} · {String(p.created_at)}</small></div><Badge status="Payment"/></div>)}{!project.invoices.length&&!project.payments.length&&<Empty title="No financial records"/>}</section>
          <section><h3>Client approvals</h3>{project.approvals.length?project.approvals.map(a=><div className="software-line" key={String(a.id)}><div><strong>{String(a.decision)}</strong><small>{String(a.note||'No note')} · {String(a.created_at)}</small></div><Badge status={String(a.decision)}/></div>):<Empty title="No approvals recorded"/>}</section>
        </div>
      </div>
    </Modal>}
    {mode && <Modal title={{project:'Software project',client:'New software client',milestone:'Project milestone',task:'Project task',payment:'Record project payment',invoice:'Create project invoice',approval:'Client approval'}[mode]} onClose={()=>setMode(null)}>
      <form className="record-form" onSubmit={event=>void submit(event)}>
        {mode==='client' && <><Field label="Client name" name="name" required maxLength={120}/><Field label="Organization" name="organization" maxLength={120}/><Field label="Email" name="email" type="email"/><Field label="Phone" name="phone"/><TextArea label="Notes" name="notes"/></>}
        {mode==='project' && <><label className="field"><span>Client *</span><select name="clientId" required defaultValue={project?.client_id ? String(project.client_id):''}><option value="" disabled>Select client</option>{data.clients.map(c=><option key={String(c.id)} value={String(c.id)}>{String(c.name)}{c.organization?` · ${String(c.organization)}`:''}</option>)}</select></label><Field label="Project title" name="title" required defaultValue={project?.title as string|undefined}/><TextArea label="Requirements" name="requirements" value={project?.requirements as string|undefined}/><label className="field"><span>Status</span><select name="status" defaultValue={String(project?.status||'Quoted')}>{statuses.map(s=><option key={s}>{s}</option>)}</select></label><Field label="Developer / assignee" name="assignedTo" defaultValue={String(project?.assigned_to||'')}/><div className="form-grid"><Field label="Start date" name="startOn" type="date" defaultValue={String(project?.start_on||'')}/><Field label="Due date" name="dueOn" type="date" defaultValue={String(project?.due_on||'')}/></div><div className="form-grid"><Field label="Quotation (LKR)" name="quotation" type="number" min="0" step="0.01" defaultValue={project?Number(project.quotation_minor)/100:0}/><Field label="Deposit target (LKR)" name="deposit" type="number" min="0" step="0.01" defaultValue={project?Number(project.deposit_minor)/100:0}/></div><Field label="Progress %" name="progress" type="number" min="0" max="100" step="1" defaultValue={project?.progress as number|undefined}/></>}
        {mode==='milestone' && <><Field label="Milestone" name="title" required/><TextArea label="Description" name="description"/><Field label="Due date" name="dueOn" type="date"/><label className="field"><span>Status</span><select name="status"><option>Planned</option><option>In Progress</option><option>Done</option></select></label></>}
        {mode==='task' && <><Field label="Task" name="title" required/><Field label="Assigned to" name="assignedTo"/><Field label="Due date" name="dueOn" type="date"/><label className="field"><span>Status</span><select name="status"><option>Todo</option><option>In Progress</option><option>Blocked</option><option>Done</option></select></label><label className="field"><span>Priority</span><select name="priority"><option>Normal</option><option>Low</option><option>High</option><option>Urgent</option></select></label></>}
        {mode==='payment' && <><label className="field"><span>Payment type</span><select name="kind"><option>Deposit</option><option>Partial</option><option>Final</option></select></label><Field label="Amount (LKR)" name="amount" type="number" min="0.01" step="0.01" required/><label className="field"><span>Payment method</span><select name="method"><option>Cash</option><option>Card</option><option>Bank transfer</option></select></label><label className="field"><span>Apply to invoice (optional)</span><select name="invoiceId"><option value="">Project balance</option>{project?.invoices.map(i=><option key={String(i.id)} value={String(i.id)}>{String(i.invoice_no)}</option>)}</select></label><Field label="Reference" name="reference"/></>}
        {mode==='invoice' && <><Field label="Invoice total (LKR)" name="total" type="number" min="0.01" step="0.01" defaultValue={project?Number(project.quotation_minor)/100:0}/><Field label="Description" name="description" defaultValue={project?.title as string|undefined}/></>}
        {mode==='approval' && <><label className="field"><span>Decision</span><select name="decision"><option>Approved</option><option>Changes Requested</option><option>Rejected</option></select></label><TextArea label="Client feedback / approval note" name="note"/></>}
        <InlineError message={error}/><div className="modal-actions"><button className="button secondary" type="button" onClick={()=>setMode(null)}>Cancel</button><Save busy={busy}/></div>
      </form>
    </Modal>}
  </div>
}
