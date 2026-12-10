import { useCallback, useEffect, useState } from 'react'
import { Columns3, Copy, List, MessageCircle, Plus, Search, Wrench } from 'lucide-react'
import { repairStatuses, methods } from './repair-options'
import type { Product, Repair, RepairDetail, Role, Row } from './types'
import { Badge, Empty, Field, Heading, InlineError, Modal, Output, Save, Select, Skeleton, Table, TextArea } from './ui'
import { dateOnly, dateTime, formValues, manager, messageOf, money, str, useWork } from './ui-helpers'

export function RepairBoard({ repairs, search, onSearch, onAdd, onOpen, quality = false }: {
  repairs: Repair[]; search: string; onSearch: (value: string) => void; onAdd: () => void; onOpen: (id: number) => void; quality?: boolean
}) {
  const [view, setView] = useState<'List' | 'Board'>('List')
  const [status, setStatus] = useState('')
  const matching = repairs.filter(job => (!quality || ['Repairing','Quality Checking','Repair Completed','Ready for Collection'].includes(job.status)) && (!status || job.status === status))
  const groups = [
    { title: 'Intake & approval', statuses: repairStatuses.slice(0, 3) },
    { title: 'Parts & repair', statuses: repairStatuses.slice(3, 5) },
    { title: 'Quality & collection', statuses: repairStatuses.slice(5, 8) },
    { title: 'Closed', statuses: repairStatuses.slice(8) }
  ]
  return <>
    <Heading title={quality ? 'Quality Control' : 'Repair Jobs'} description={quality ? 'Review device-specific tests and approve repairs for collection.' : 'Track devices from intake through collection and warranty.'}
      action={!quality && <button className="button primary" onClick={onAdd}><Plus size={17} /> New repair</button>} />
    <div className="page-tools">
      <label className="search-box"><Search size={17} /><input aria-label="Find a repair" placeholder="Job ID, customer or serial number" value={search} onChange={event => onSearch(event.target.value)} /></label>
      {!quality && <Select label="Status" name="filter" options={[{ value: '', label: 'All statuses' }, ...repairStatuses]} value={status} onChange={setStatus} />}
      {!quality && <div className="segmented" aria-label="Repair layout">{(['List','Board'] as const).map(mode => <button aria-pressed={view === mode} key={mode} onClick={() => setView(mode)}>{mode === 'List' ? <List size={16} /> : <Columns3 size={16} />}{mode}</button>)}</div>}
    </div>
    {view === 'Board' && !quality ? <div className="kanban">
      {groups.map(group => {
        const jobs = matching.filter(job => group.statuses.includes(job.status))
        return <section key={group.title} className="kanban-column"><h2>{group.title} <span>{jobs.length}</span></h2>
          {jobs.map(job => <button className="kanban-card" key={job.id} onClick={() => onOpen(job.id)}>
            <small>{job.job_no}</small><strong>{[job.brand,job.model].filter(Boolean).join(' ') || job.device_type}</strong>
            <span>{job.customer || 'Walk-in'} · {job.device_type}</span><Badge status={job.status} />
          </button>)}
          {!jobs.length && <p className="muted">No jobs in this stage</p>}
        </section>
      })}
    </div> : <Table rows={matching} empty={quality ? 'No repairs awaiting quality review' : 'No matching repair jobs'} columns={[
      { label: 'Job ID', cell: job => <button className="text-button" onClick={() => onOpen(job.id)}>{job.job_no}</button> },
      { label: 'Customer', cell: job => job.customer || 'Walk-in' },
      { label: 'Device', cell: job => [job.device_type,job.brand,job.model].filter(Boolean).join(' · ') },
      { label: 'Status', cell: job => <Badge status={job.status} /> },
      { label: 'Technician', cell: job => job.technician || 'Unassigned' },
      { label: 'Expected', cell: job => dateOnly(job.expected_date) },
      { label: 'Balance', cell: job => money(Math.max(0,(job.final_cost || job.estimated_cost)-job.paid)) },
      { label: 'Open', cell: job => <button className="button secondary" onClick={() => onOpen(job.id)}>{quality ? 'Checklist' : 'View job'}</button> }
    ]} />}
  </>
}

const messages = ['Repair received','Quotation approval','Repair progress','Repair completed','Ready for collection','Outstanding payment','Warranty information']

export function RepairWorkspace({ id, role, startTab, onClose, onEdit, onChanged, onQuote }: {
  id: number; role: Role; startTab?: string; onClose: () => void; onEdit: (job: Repair) => void; onChanged: () => void; onQuote: (job: Repair) => void
}) {
  const [job, setJob] = useState<RepairDetail>()
  const [products, setProducts] = useState<Product[]>([])
  const [tab, setTab] = useState(startTab || 'Overview')
  const [messageKind, setMessageKind] = useState(messages[0])
  const [copied, setCopied] = useState(false)
  const [loadError, setLoadError] = useState('')
  const { error, busy, perform } = useWork()
  const load = useCallback(() => window.bishop.request<RepairDetail>('repairs:detail', { id }), [id])
  useEffect(() => {
    let alive = true
    load().then(value => { if (alive) setJob(value) }).catch(reason => { if (alive) setLoadError(messageOf(reason)) })
    return () => { alive = false }
  }, [load])
  useEffect(() => {
    if (tab === 'Parts') void window.bishop.listProducts({ search: '', category: '' }).then(setProducts).catch(reason => setLoadError(messageOf(reason)))
  }, [tab])
  const update = (channel: string, values: Row) => perform(async () => {
    await window.bishop.request(channel, { ...values, id })
    setJob(await load())
    if (tab === 'Parts') setProducts(await window.bishop.listProducts({ search: '', category: '' }))
    onChanged()
  })
  if (!job) return <Modal title="Repair job" onClose={onClose}>{loadError ? <InlineError message={loadError} /> : <Skeleton />}</Modal>
  const closed = ['Delivered','Cancelled','Unrepairable'].includes(job.status)
  const balance = Math.max(0, (job.final_cost || job.estimated_cost) - job.paid)
  const stages = ['Intake','Diagnosis','Quotation','Parts','Repair','Quality','Payment','Collection','Warranty']
  const stageMap = [0,1,2,3,4,5,5,7,8]
  const index = repairStatuses.indexOf(job.status)
  const stage = index < 0 || index > 8 ? -1 : index === 7 && balance > 0 ? 6 : stageMap[index]
  const device = [job.brand,job.model].filter(Boolean).join(' ') || job.device_type
  const statements: Record<string, string> = {
    'Repair received': `we received your ${device}. We will contact you after diagnosis.`,
    'Quotation approval': `your estimated repair cost is ${money(job.estimated_cost)}. Please reply to confirm whether you want us to proceed.`,
    'Repair progress': `the current status of your ${device} is ${job.status.toLowerCase()}.`,
    'Repair completed': `repairs to your ${device} are complete. We will confirm when it is ready for collection.`,
    'Ready for collection': `your ${device} is ready for collection. The remaining balance is ${money(balance)}.`,
    'Outstanding payment': `the outstanding balance for your ${device} repair is ${money(balance)}.`,
    'Warranty information': job.warranties.length ? 'your repair warranty coverage is recorded through ' + dateOnly(job.warranties[0].ends_on) + '.' : 'please contact us with your job reference for warranty information.'
  }
  const message = `Hello ${job.customer || 'there'}, ${statements[messageKind]} Your reference is ${job.job_no}. Thank you, Bishop Technologies.`
  return <Modal title={job.job_no} onClose={onClose} wide>
    <div className="detail-heading"><div><h3>{device}</h3><p>{job.customer || 'Walk-in customer'}{job.phone ? ' · ' + job.phone : ''}</p></div><Badge status={job.status} /></div>
    <div className="segmented tabs">{['Overview','Parts','Quality','Payments','Messages','History'].map(item =>
      <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div>
    <InlineError message={error || loadError} />
    {tab === 'Overview' && <>
      {stage >= 0 && <ol className="repair-progress" aria-label="Repair lifecycle">{stages.map((name, i) =>
        <li key={name} className={i < stage ? 'done' : i === stage ? 'current' : undefined} aria-current={i === stage ? 'step' : undefined}>
          <span />{name}</li>)}</ol>}
      <dl className="details-grid"><div><dt>Reported issue</dt><dd>{job.reported_fault}</dd></div><div><dt>Confirmed diagnosis</dt><dd>{job.diagnosis || 'Awaiting technician findings'}</dd></div>
        <div><dt>Condition</dt><dd>{job.physical_condition || '—'}</dd></div><div><dt>Accessories</dt><dd>{job.accessories || '—'}</dd></div>
        <div><dt>Serial number / IMEI</dt><dd>{job.serial_number || '—'}</dd></div><div><dt>Technician</dt><dd>{job.technician || 'Unassigned'}</dd></div>
        <div><dt>Expected completion</dt><dd>{dateOnly(job.expected_date)}</dd></div><div><dt>Labour charge</dt><dd>{money(job.labour_minor/100)}</dd></div>
        <div><dt>Estimated cost</dt><dd>{money(job.estimated_cost)}</dd></div><div><dt>Final cost</dt><dd>{money(job.final_cost)}</dd></div>
        <div><dt>Warranty</dt><dd>{job.warranties.length ? job.warranties.map(item => str(item.description) + ' through ' + dateOnly(item.ends_on)).join(' · ') : job.warranty_months ? job.warranty_months + ' months after delivery' : '—'}</dd></div>
        <div><dt>Internal notes</dt><dd>{job.notes || '—'}</dd></div></dl>
      {job.photos.length > 0 && <div className="photo-grid">{job.photos.map(photo => <img key={photo.id} src={photo.image} alt="Device inspection photograph" />)}</div>}
      <div className="actions">{!closed && <><button className="button primary" onClick={() => onEdit(job)}>Edit job</button>{job.customer_id && <button className="button secondary" onClick={() => onQuote(job)}>Create quotation</button>}</>}</div>
      <Output kind="repair" id={id} thermal />
    </>}
    {tab === 'Parts' && <>
      {!closed && <form className="inline-form" onSubmit={event => { event.preventDefault(); void update('repairs:part', { ...formValues(event), action: 'Reserve' }) }}>
        <Select label="Spare part" name="productId" required defaultValue="" options={[{ label: 'Select a product', value: '' }, ...products.filter(product => product.quantity > 0).map(product => ({ value: product.id, label: product.name + ' · ' + product.quantity + ' available' }))]} />
        <Field label="Quantity" name="quantity" type="number" min="1" defaultValue="1" required /><Save busy={busy}>Reserve</Save>
      </form>}
      <Table rows={job.parts} empty="No parts allocated" columns={[
        { label: 'Part', cell: row => str(row.name) }, { label: 'Qty', cell: row => str(row.quantity) }, { label: 'Status', cell: row => <Badge status={str(row.state)} /> },
        ...(manager(role) ? [{ label: 'Unit cost', cell: (row: Row) => row.state === 'Consumed' || row.state === 'Returned' ? money(Number(row.cost_minor)/100) : '—' }] : []),
        { label: 'Actions', cell: row => !closed && <div className="actions">{(row.state === 'Reserved' ? ['Consume','Release'] : row.state === 'Consumed' ? ['Return'] : []).map(action =>
          <button key={action} className="button secondary" disabled={busy} onClick={() => {
            if (action === 'Release' || window.confirm(action + ' ' + str(row.quantity) + ' unit(s) of ' + str(row.name) + '?')) void update('repairs:part', { partId: row.id, action })
          }}>{action}</button>)}</div> }
      ]} />
    </>}
    {tab === 'Quality' && <>
      {job.quality[0] && <p className="muted">Latest check by {str(job.quality[0].technician)} · {dateTime(job.quality[0].created_at)} · {job.quality[0].approved ? 'Approved' : 'Approval pending'}</p>}
      {!closed ? <form key={str(job.quality[0]?.id)} className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const values = formValues(event)
        void update('repairs:quality', { results: Object.fromEntries(job.checklist.map(check => [check, values[check]])), notes: values.notes, approved: values.approved === 'on' })
      }}><div className="form-grid">{job.checklist.map(check => <Select label={check} name={check} required key={check}
        defaultValue={job.quality[0]?.results[check] || ''} options={[{ label: 'Select result', value: '' },'Pass','Fail','Not Applicable']} />)}</div>
        <TextArea label="Test notes" name="notes" value={str(job.quality[0]?.notes)} /><label className="checkbox-field"><input type="checkbox" name="approved" /> Approve for collection</label><Save busy={busy}>Save quality check</Save></form>
        : job.quality[0] && <dl className="details-grid">{Object.entries(job.quality[0].results).map(([test, result]) => <div key={test}><dt>{test}</dt><dd>{result}</dd></div>)}</dl>}
      {job.quality.length > 0 && <div className="quality-history">{job.quality.map(check => <details className="details-row" key={str(check.id)}>
        <summary>{dateTime(check.created_at)} · {str(check.technician)} · {check.approved ? 'Approved' : 'Approval pending'}</summary>
        {Boolean(check.notes) && <p>{str(check.notes)}</p>}
        <dl className="details-grid">{Object.entries(check.results).map(([test, result]) => <div key={test}><dt>{test}</dt><dd>{result}</dd></div>)}</dl>
      </details>)}</div>}
    </>}
    {tab === 'Payments' && <>
      <div className="detail-totals"><span>Agreed cost <strong>{money(job.final_cost || job.estimated_cost)}</strong></span><span>Received <strong>{money(job.paid)}</strong></span><span>Balance <strong>{money(balance)}</strong></span></div>
      {!['Cancelled','Unrepairable'].includes(job.status) && <form className="inline-form" onSubmit={event => {
        event.preventDefault(); const form = event.currentTarget; const values = formValues(event)
        if (values.kind === 'Refund' && !window.confirm('Record a refund of ' + money(values.amount) + '?')) return
        void update('repairs:payment', { ...values, requestKey: crypto.randomUUID() }).then(() => form.reset())
      }}><Select label="Payment type" name="kind" options={[...(job.status !== 'Delivered' ? ['Advance'] : []),'Payment',...(manager(role) ? ['Refund'] : [])]} />
        <Select label="Method" name="method" options={methods} /><Field name="amount" label="Amount (Rs.)" type="number" min=".01" step=".01" required /><Save busy={busy}>Record payment</Save></form>}
      {job.payments.map(payment => <details key={str(payment.id)} className="details-row"><summary>{str(payment.kind)} · {money(Number(payment.amount_minor)/100)} · {str(payment.method)} · {dateTime(payment.created_at)}</summary>
        <Output kind="repair-payment" id={Number(payment.id)} thermal /></details>)}
      {!job.payments.length && <Empty title="No payments recorded" />}
    </>}
    {tab === 'Messages' && <div className="feature-form">
      <Select label="Message template" name="template" value={messageKind} onChange={setMessageKind} options={messages} />
      <textarea aria-label="Customer message" readOnly value={message} className="message-preview" />
      <div className="actions"><button className="button secondary" onClick={() => void perform(async () => { await navigator.clipboard.writeText(message); setCopied(true) })}><Copy size={16} />{copied ? 'Copied' : 'Copy message'}</button>
        <button className="button primary" disabled={!job.phone || busy} onClick={() => void perform(() => window.bishop.request('customers:whatsapp', { id, message }))}><MessageCircle size={15} /> Open WhatsApp</button></div>
      <Output kind="repair" id={id} thermal />
    </div>}
    {tab === 'History' && <ol className="timeline">{job.events.map(event => <li key={str(event.id)}><span /><div><strong>{str(event.status)}</strong><p>{str(event.description)}{event.technician ? ' · ' + str(event.technician) : ''}</p><small>{dateTime(event.created_at)}</small></div></li>)}</ol>}
  </Modal>
}

type Diagnostic = { device: string; fault: string; causes: string; questions: string; sequence: string; tests: string; keywords: string; labour: number | null; parts: Row[]; history: Row[] }
export function DiagnosticsPage({ role }: { role: Role }) {
  const [options, setOptions] = useState<{ devices: string[]; faults: string[] }>()
  const [result, setResult] = useState<Diagnostic>()
  const [editing, setEditing] = useState(false)
  const { error, busy, perform } = useWork()
  useEffect(() => { void perform(async () => setOptions(await window.bishop.request('diagnostics:options'))) }, [perform])
  const fields = { causes: 'Possible causes', questions: 'Questions to ask', sequence: 'Troubleshooting sequence', tests: 'Recommended tests', keywords: 'Inventory keywords' }
  return <>
    <Heading title="Smart Diagnostics" description="Use device symptoms to find suggested checks and comparable repairs." />
    <InlineError message={error} />
    {options ? <form className="panel feature-panel inline-form" onSubmit={event => {
      event.preventDefault(); const values = formValues(event)
      void perform(async () => setResult(await window.bishop.request('diagnostics:run', values)))
    }}><Select label="Device" name="device" options={options.devices} /><Select label="Symptom" name="fault" options={options.faults} />
      <button className="button primary" disabled={busy}><Wrench size={16} /> Run diagnostics</button></form> : !error && <Skeleton />}
    {result ? <div className="feature-stack"><section className="panel feature-panel"><div className="panel-heading"><div><h2>{result.device} · {result.fault}</h2><p>Offline rule-based suggestions for technician review</p></div>
      {role === 'owner' && <button className="button secondary" onClick={() => setEditing(true)}>Edit rule</button>}</div>
      <dl className="details-grid">{Object.entries(fields).filter(([key]) => key !== 'keywords').map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{result[key as keyof typeof fields]}</dd></div>)}</dl>
      </section><section className="panel feature-panel"><h2>Potential parts and estimated pricing</h2>
        <p className="muted">{result.labour == null ? 'Set the diagnostic labour rate in Settings to show combined estimates.' : 'Configured labour · ' + money(result.labour)}</p>
        {result.parts.length ? <Table rows={result.parts} columns={[{ label: 'Part', cell: row => str(row.name) },{ label: 'Selling price', cell: row => money(row.selling_price) },
          { label: 'Part + labour', cell: row => result.labour == null ? '—' : money(Number(row.selling_price)+result.labour) }]} /> : <Empty title="No matching inventory parts" />}
      </section><section className="panel feature-panel"><h2>Previous technician findings</h2>
        <Table rows={result.history} empty="No matching prior diagnoses" columns={[{ label: 'Job', cell: row => str(row.job_no) },{ label: 'Reported issue', cell: row => str(row.reported_fault) },{ label: 'Confirmed findings', cell: row => str(row.diagnosis) }]} />
      </section></div> : <Empty title="Choose a device and symptom" detail="Suggested checks will appear here." />}
    {editing && result && <Modal title="Edit diagnostic rule" onClose={() => setEditing(false)}><form data-dirty className="feature-form" onSubmit={event => {
      event.preventDefault(); const values = formValues(event)
      void perform(async () => {
        await window.bishop.request('diagnostics:save', { device: result.device, fault: result.fault, rule: values })
        setResult(await window.bishop.request('diagnostics:run', { device: result.device, fault: result.fault }))
        setEditing(false)
      })
    }}>{Object.entries(fields).map(([key, label]) => <TextArea key={key} name={key} label={label} value={result[key as keyof typeof fields]} />)}
      <InlineError message={error} /><Save busy={busy}>Save rule</Save></form></Modal>}
  </>
}

