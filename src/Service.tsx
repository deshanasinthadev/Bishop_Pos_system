import { useCallback, useEffect, useState } from 'react'
import { Camera, Columns3, Copy, List, MessageCircle, Plus, RefreshCw, Search, Send, Trash2, Wrench } from 'lucide-react'
import { assignmentStatuses, methods, photoCategories, priorities, repairStatuses } from './repair-options'
import type { AssignmentRecord, Product, Repair, RepairDetail, Role, Row } from './types'
import { Badge, Empty, Field, Heading, InlineError, Modal, Output, Save, Select, Skeleton, Table, TextArea } from './ui'
import { dateOnly, dateTime, formValues, manager, messageOf, money, readPhoto, str, today, useWork } from './ui-helpers'

const statusBuckets = [
  { label: 'Total Jobs', value: '', match: (_job: Repair) => true },
  { label: 'New', value: 'Received', match: (job: Repair) => job.status === 'Received' },
  { label: 'Waiting Diagnosis', value: 'Diagnosing', match: (job: Repair) => job.status === 'Diagnosing' },
  { label: 'Waiting Approval', value: 'Awaiting Quotation Approval', match: (job: Repair) => job.status === 'Awaiting Quotation Approval' },
  { label: 'Repairing', value: '__repairing', match: (job: Repair) => ['Repairing', 'Waiting for Spare Parts'].includes(job.status) },
  { label: 'Quality Checking', value: 'Quality Checking', match: (job: Repair) => job.status === 'Quality Checking' },
  { label: 'Ready for Collection', value: 'Ready for Collection', match: (job: Repair) => job.status === 'Ready for Collection' },
  { label: 'Completed', value: '__completed', match: (job: Repair) => ['Repair Completed', 'Delivered'].includes(job.status) }
]

export function RepairBoard({ repairs, search, onSearch, onAdd, onOpen, quality = false }: {
  repairs: Repair[]; search: string; onSearch: (value: string) => void; onAdd: () => void; onOpen: (id: number) => void; quality?: boolean
}) {
  const [view, setView] = useState<'List' | 'Board'>('List')
  const [status, setStatus] = useState('')
  const [technician, setTechnician] = useState('')
  const [priority, setPriority] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState(today())
  const bucketFor = (value: string) => statusBuckets.find(bucket => bucket.value === value)
  const matching = repairs.filter(job => {
    if (quality && !['Repairing','Quality Checking','Repair Completed','Ready for Collection'].includes(job.status)) return false
    const bucket = bucketFor(status)
    if (bucket ? !bucket.match(job) : status && job.status !== status) return false
    if (technician && job.technician !== technician) return false
    if (priority && (job.priority || 'Normal') !== priority) return false
    const created = String(job.created_at || '').slice(0, 10)
    if (from && created < from) return false
    if (to && created > to) return false
    return true
  })
  const technicians = [...new Set(repairs.map(job => job.technician).filter(Boolean))]
  const groups = [
    { title: 'Intake & approval', statuses: repairStatuses.slice(0, 3) },
    { title: 'Parts & repair', statuses: repairStatuses.slice(3, 5) },
    { title: 'Quality & collection', statuses: repairStatuses.slice(5, 8) },
    { title: 'Closed', statuses: repairStatuses.slice(8) }
  ]
  return <>
    <Heading title={quality ? 'Quality Control' : 'Repair Jobs'} description={quality ? 'Review device-specific tests and approve repairs for collection.' : 'Track devices from intake through collection and warranty.'}
      action={!quality && <button className="button primary" onClick={onAdd}><Plus size={17} /> New repair</button>} />
    {!quality && <div className="repair-stats" aria-label="Repair job counts">{statusBuckets.map(bucket =>
      <button key={bucket.label} className={status === bucket.value ? 'repair-stat active' : 'repair-stat'} aria-pressed={status === bucket.value}
        onClick={() => setStatus(status === bucket.value ? '' : bucket.value)}>
        <strong>{repairs.filter(bucket.match).length}</strong><span>{bucket.label}</span></button>)}</div>}
    <div className="page-tools">
      <label className="search-box"><Search size={17} /><input aria-label="Find a repair" placeholder="Job ID, customer, device or serial number" value={search} onChange={event => onSearch(event.target.value)} /></label>
      {!quality && <Select label="Status" name="filter" options={[{ value: '', label: 'All statuses' }, ...repairStatuses]} value={status.startsWith('__') ? '' : status} onChange={setStatus} />}
      {!quality && technicians.length > 0 && <Select label="Technician" name="technicianFilter" options={[{ value: '', label: 'All technicians' }, ...technicians]} value={technician} onChange={setTechnician} />}
      {!quality && <Select label="Priority" name="priorityFilter" options={[{ value: '', label: 'All priorities' }, ...priorities]} value={priority} onChange={setPriority} />}
      {!quality && <label className="field"><span>From</span><input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>}
      {!quality && <label className="field"><span>To</span><input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>}
      {!quality && <div className="segmented" aria-label="Repair layout">{(['List','Board'] as const).map(mode => <button aria-pressed={view === mode} key={mode} onClick={() => setView(mode)}>{mode === 'List' ? <List size={16} /> : <Columns3 size={16} />}{mode}</button>)}</div>}
    </div>
    {view === 'Board' && !quality ? <div className="kanban">
      {groups.map(group => {
        const jobs = matching.filter(job => group.statuses.includes(job.status))
        return <section key={group.title} className="kanban-column"><h2>{group.title} <span>{jobs.length}</span></h2>
          {jobs.map(job => <button className="kanban-card" key={job.id} onClick={() => onOpen(job.id)}>
            <small>{job.job_no}{job.priority && job.priority !== 'Normal' ? ' · ' + job.priority : ''}</small><strong>{[job.brand,job.model].filter(Boolean).join(' ') || job.device_type}</strong>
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

const whatsappTemplates = ['Job Received','Diagnosis Update','Quotation Ready','Approval Request','Ready for Collection','Repair Completed','Status Update']
const photoGroups = ['Received Condition','Device Front','Device Back','Screen Condition','Damage','Serial Number','Internal Components','Diagnosis','Repair Process','Before Repair','After Repair','Final Testing','Other']

export function RepairWorkspace({ id, role, startTab, onClose, onEdit, onChanged, onQuote }: {
  id: number; role: Role; startTab?: string; onClose: () => void; onEdit: (job: Repair) => void; onChanged: () => void; onQuote: (job: Repair) => void
}) {
  const [job, setJob] = useState<RepairDetail>()
  const [products, setProducts] = useState<Product[]>([])
  const [tab, setTab] = useState(startTab || 'Overview')
  const [messageKind, setMessageKind] = useState(whatsappTemplates[0])
  const [customMessage, setCustomMessage] = useState('')
  const [copied, setCopied] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [selectedPhotos, setSelectedPhotos] = useState<number[]>([])
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null)
  const [shareNotice, setShareNotice] = useState('')
  const [shareHistory, setShareHistory] = useState<Row[]>([])
  const [newPhotoCategory, setNewPhotoCategory] = useState('Received Condition')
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
  const photoAction = (channel: string, values: Row) => perform(async () => {
    await window.bishop.request(channel, values)
    setJob(await load())
    onChanged()
  })
  const loadShares = useCallback(async () => {
    try { setShareHistory(await window.bishop.request<Row[]>('repairs:shareHistory', { repairId: id })) } catch { /* history is optional context */ }
  }, [id])
  useEffect(() => { if (tab === 'Sharing') void loadShares() }, [tab, loadShares])
  if (!job) return <Modal title="Repair job" onClose={onClose}>{loadError ? <InlineError message={loadError} /> : <Skeleton />}</Modal>
  const closed = ['Delivered','Cancelled','Unrepairable'].includes(job.status)
  const balance = Math.max(0, (job.final_cost || job.estimated_cost) - job.paid)
  const stages = ['Intake','Diagnosis','Quotation','Parts','Repair','Quality','Payment','Collection','Warranty']
  const stageMap = [0,1,2,3,4,5,5,7,8]
  const index = repairStatuses.indexOf(job.status)
  const stage = index < 0 || index > 8 ? -1 : index === 7 && balance > 0 ? 6 : stageMap[index]
  const device = [job.brand,job.model].filter(Boolean).join(' ') || job.device_type
  const statements: Record<string, string> = {
    'Job Received': `Hello ${job.customer || 'Customer'}, Bishop Technologies received your ${device} for repair. Job ID: ${job.job_no}. We will update you after inspection.`,
    'Diagnosis Update': `Hello ${job.customer || 'Customer'}, update on job ${job.job_no}: ${job.diagnosis || 'diagnosis is in progress'}.`,
    'Quotation Ready': `Hello ${job.customer || 'Customer'}, your repair quotation for job ${job.job_no} is ready (estimated ${money(job.estimated_cost)}). Please review and approve so we can start.`,
    'Approval Request': `Hello ${job.customer || 'Customer'}, we need your approval to proceed with repair job ${job.job_no} (estimated ${money(job.estimated_cost)}). Please reply YES to approve.`,
    'Ready for Collection': `Good news ${job.customer || 'Customer'} — your ${device} (job ${job.job_no}) is ready for collection.${balance ? ` Balance: ${money(balance)}.` : ''}`,
    'Repair Completed': `Hello ${job.customer || 'Customer'}, repair job ${job.job_no} for your ${device} is completed. Thank you for choosing Bishop Technologies.`,
    'Status Update': `Hello ${job.customer || 'Customer'}, the current status of your ${device} (job ${job.job_no}) is ${job.status.toLowerCase()}.${balance ? ` Balance: ${money(balance)}.` : ''}`
  }
  const message = customMessage || statements[messageKind]
  return <Modal title={job.job_no} onClose={onClose} wide>
    <div className="detail-heading"><div><h3>{device}</h3><p>{job.customer || 'Walk-in customer'}{job.phone ? ' · ' + job.phone : ''}</p></div><Badge status={job.status} /></div>
    <div className="segmented tabs">{['Overview','Photos','Parts','Quality','Payments','Sharing','History'].map(item =>
      <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div>
    <InlineError message={error || loadError} />
    {tab === 'Overview' && <>
      {stage >= 0 && <ol className="repair-progress" aria-label="Repair lifecycle">{stages.map((name, i) =>
        <li key={name} className={i < stage ? 'done' : i === stage ? 'current' : undefined} aria-current={i === stage ? 'step' : undefined}>
          <span />{name}</li>)}</ol>}
      <dl className="details-grid"><div><dt>Reported issue</dt><dd>{job.reported_fault}</dd></div><div><dt>Reported symptoms</dt><dd>{job.reported_issues || '—'}</dd></div>
        <div><dt>Diagnosis</dt><dd>{job.diagnosis || 'Awaiting technician findings'}</dd></div>
        <div><dt>Category / Priority</dt><dd>{job.repair_category || 'General'} · {job.priority || 'Normal'}</dd></div>
        <div><dt>Condition</dt><dd>{job.physical_condition || '—'}</dd></div><div><dt>Accessories</dt><dd>{job.accessories || '—'}</dd></div>
        <div><dt>Damage</dt><dd>{[Number(job.physical_damage) ? 'Physical damage' : '', Number(job.liquid_damage) ? 'Liquid damage' : ''].filter(Boolean).join(' · ') || 'None recorded'}</dd></div>
        <div><dt>Serial number / IMEI</dt><dd>{job.serial_number || '—'}</dd></div><div><dt>Technician</dt><dd>{job.technician || 'Unassigned'}</dd></div>
        {job.assignments?.[0] && <div><dt>External technician</dt><dd>{job.assignments[0].technician_name} · <Badge status={job.assignments[0].status} /></dd></div>}
        <div><dt>Expected completion</dt><dd>{dateOnly(job.expected_date)}</dd></div><div><dt>Labour charge</dt><dd>{money(job.labour_minor/100)}</dd></div>
        <div><dt>Estimated cost</dt><dd>{money(job.estimated_cost)}</dd></div><div><dt>Final cost</dt><dd>{money(job.final_cost)}</dd></div>
        <div><dt>Warranty</dt><dd>{job.warranties.length ? job.warranties.map(item => str(item.description) + ' through ' + dateOnly(item.ends_on)).join(' · ') : job.warranty_months ? job.warranty_months + ' months after delivery' : '—'}</dd></div>
        <div><dt>Internal notes</dt><dd>{job.notes || '—'}</dd></div>
        {manager(role) && <div><dt>Device password (encrypted)</dt><dd>{job.has_device_password
          ? revealedPassword !== null ? <><code>{revealedPassword || '—'}</code> <button className="text-button" onClick={() => setRevealedPassword(null)}>Hide</button></>
            : <button className="button secondary" onClick={() => void perform(async () => setRevealedPassword(await window.bishop.request<string>('repairs:devicePassword', { id })))}>Reveal (manager)</button>
          : 'Not provided'}</dd></div>}</dl>
      {job.photos.length > 0 && <div className="photo-grid">{job.photos.slice(0, 8).map(photo =>
        <button key={photo.id} className="photo-thumb" onClick={() => setTab('Photos')} aria-label={'Open photo: ' + (photo.category || 'Device photo')}>
          <img src={photo.image} alt={photo.category || 'Device inspection photograph'} />{photo.category && <small>{photo.category}</small>}</button>)}</div>}
      <div className="actions">{!closed && <><button className="button primary" onClick={() => onEdit(job)}>Edit job</button>{job.customer_id && <button className="button secondary" onClick={() => onQuote(job)}>Create quotation</button>}<button className="button secondary" onClick={() => setTab('Sharing')}><Send size={15} /> Share / assign</button></>}</div>
      <Output kind="repair" id={id} thermal extra={{ photoIds: selectedPhotos }} />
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
    {tab === 'Photos' && <div className="feature-stack">
      <form className="panel feature-panel inline-form" onSubmit={event => {
        event.preventDefault(); const form = event.currentTarget; const values = formValues(event)
        void perform(async () => {
          const files = [...(form.querySelector<HTMLInputElement>('input[type=file]')?.files || [])]
          if (!files.length) throw new Error('Choose at least one photo')
          const photos = await Promise.all(files.map(async file => ({ image: await readPhoto(file, 1280), category: newPhotoCategory, description: String(values.description || '') })))
          await window.bishop.request('repairs:photoAdd', { repairId: id, photos })
          form.reset(); setJob(await load()); onChanged()
        })
      }}>
        <Select label="Photo category" name="photoCategory" value={newPhotoCategory} onChange={setNewPhotoCategory} options={photoCategories} />
        <Field label="Description (optional)" name="description" />
        <Field label="Photos" type="file" accept="image/jpeg,image/png,image/webp" multiple required />
        <button className="button primary" disabled={busy}><Camera size={15} /> Add photos</button>
      </form>
      <div className="actions"><span className="muted">{selectedPhotos.length} selected for PDF / WhatsApp sharing</span>
        <button className="button secondary" onClick={() => setSelectedPhotos(job.photos.map(photo => photo.id))}>Select all</button>
        <button className="button secondary" onClick={() => setSelectedPhotos([])}>Clear selection</button></div>
      {job.photos.length === 0 ? <Empty title="No photos yet" detail="Add received-condition photos during intake or from this gallery." /> :
        [...photoGroups, ...[...new Set(job.photos.map(photo => photo.category || 'Other'))].filter(category => !photoGroups.includes(category))]
          .filter(category => job.photos.some(photo => (photo.category || 'Received Condition') === category))
          .map(category => <section key={category} className="panel feature-panel"><h2>{category}</h2>
            <div className="photo-gallery">{job.photos.filter(photo => (photo.category || 'Received Condition') === category).map(photo =>
              <figure key={photo.id} className="photo-card"><img src={photo.image} alt={photo.category || 'Repair photo'} />
                <figcaption><small>{dateTime(photo.created_at)}</small></figcaption>
                <Select label="Category" name={'cat-' + photo.id} value={photo.category || 'Received Condition'} options={photoCategories}
                  onChange={value => void photoAction('repairs:photoUpdate', { id: photo.id, category: value })} />
                <form className="inline-form" onSubmit={event => { event.preventDefault(); void photoAction('repairs:photoUpdate', { id: photo.id, description: String(formValues(event).description || '') }) }}>
                  <Field label="Description" name="description" defaultValue={photo.description || ''} />
                  <button className="button secondary" disabled={busy}>Save</button></form>
                <label className="checkbox-field"><input type="checkbox" checked={selectedPhotos.includes(photo.id)}
                  onChange={event => setSelectedPhotos(rows => event.target.checked ? [...rows, photo.id] : rows.filter(row => row !== photo.id))} /> Include in PDF / WhatsApp</label>
                <div className="actions">
                  <label className="button secondary"><RefreshCw size={14} /> Replace<input type="file" hidden accept="image/jpeg,image/png,image/webp"
                    onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void perform(async () => {
                      await window.bishop.request('repairs:photoUpdate', { id: photo.id, image: await readPhoto(file, 1280) }); setJob(await load()); onChanged() }) }} /></label>
                  <button className="button secondary" disabled={busy || closed} onClick={() => { if (window.confirm('Delete this repair photo permanently?')) void photoAction('repairs:photoDelete', { id: photo.id }) }}><Trash2 size={14} /> Delete</button>
                </div></figure>)}</div></section>)}
    </div>}
    {tab === 'Sharing' && <div className="feature-stack">
      <section className="panel feature-panel"><div className="detail-heading"><div><h3><MessageCircle size={17} /> Customer WhatsApp</h3>
        <p>Generates the branded job-card PDF first, then opens WhatsApp. Attach the PDF in the chat — WhatsApp links cannot attach files automatically. Attempts are logged in the sharing history below.</p></div></div>
        <div className="feature-form">
          <Select label="Message template" name="template" value={messageKind} onChange={value => { setMessageKind(value); setCustomMessage('') }} options={whatsappTemplates} />
          <textarea aria-label="Customer message" value={message} onChange={event => setCustomMessage(event.target.value)} className="message-preview" />
          <p className="muted">{selectedPhotos.length} photo(s) selected in the Photos tab will be included in the PDF.</p>
          <div className="actions">
            <button className="button secondary" onClick={() => void perform(async () => { await navigator.clipboard.writeText(message); setCopied(true) })}><Copy size={16} />{copied ? 'Copied' : 'Copy message'}</button>
            <button className="button primary" disabled={!job.phone || busy} onClick={() => void perform(async () => {
              const result = await window.bishop.request<{ pdfPath: string }>('repairs:whatsappShare', { repairId: id, template: messageKind, customMessage: message === statements[messageKind] ? '' : message, photoIds: selectedPhotos })
              setShareNotice('Job-card PDF saved to: ' + result.pdfPath + ' — attach it in the WhatsApp chat that just opened.')
              await loadShares()
            })}><MessageCircle size={15} /> Generate PDF & open WhatsApp</button>
          </div>
          {shareNotice && <p role="status">{shareNotice}</p>}
        </div></section>
      <section className="panel feature-panel"><div className="detail-heading"><div><h3><Send size={17} /> External technician assignment</h3>
        <p>Send this job to another technician or repair center. Customer phone and address are hidden from the job card unless you tick “Customer contact may be shared”. The original Bishop POS job and history are never overwritten.</p></div></div>
        {!closed && <form className="feature-form" data-dirty onSubmit={event => {
          event.preventDefault(); const values = formValues(event)
          void perform(async () => {
            await window.bishop.request('repairs:assignmentSave', { ...values, repairId: id, includeCustomerContact: values.includeCustomerContact === 'on' })
            setJob(await load()); onChanged()
          })
        }}><div className="form-grid">
          <Field label="Technician name" name="technicianName" required />
          <Field label="Repair center (optional)" name="centerName" />
          <Field label="Technician phone" name="phone" type="tel" />
          <Field label="Technician WhatsApp" name="whatsappNumber" type="tel" />
          <Field label="Expected date" name="expectedDate" type="date" />
          <Field label="Agreed technician cost (Rs.)" name="agreedCost" type="number" min="0" step=".01" defaultValue={0} />
          <TextArea label="Work description for technician" name="description" />
          <label className="checkbox-field"><input name="includeCustomerContact" type="checkbox" /> Customer contact may be shared with this technician</label>
        </div><Save busy={busy}>Assign technician</Save></form>}
        {!job.assignments?.length && <Empty title="No external assignments" detail="Assign a technician here or from the job intake." />}
        {job.assignments?.map((assignment: AssignmentRecord) =>
          <div key={assignment.id} className="assignment-card">
            <div className="detail-heading"><div><strong>{assignment.technician_name}</strong>{assignment.center_name ? ' · ' + assignment.center_name : ''}
              <p>{assignment.whatsapp_number || assignment.phone || 'No phone recorded'}{assignment.expected_date ? ' · Expected ' + dateOnly(assignment.expected_date) : ''} · Agreed {money(assignment.agreed_cost)}</p></div>
              <Badge status={assignment.status} /></div>
            <form key={assignment.id + '-' + assignment.updated_at} className="feature-form" onSubmit={event => {
              event.preventDefault(); const values = formValues(event)
              void perform(async () => {
                await window.bishop.request('repairs:assignmentStatus', { ...values, id: assignment.id })
                setJob(await load()); onChanged()
              })
            }}><div className="form-grid">
              <Select label="Assignment status" name="status" defaultValue={assignment.status} options={assignmentStatuses} />
              <Field label="Final technician cost (Rs.)" name="finalCost" type="number" min="0" step=".01" defaultValue={assignment.final_cost ?? ''} />
              <TextArea label="External diagnosis" name="diagnosis" value={assignment.diagnosis} />
              <TextArea label="Quotation received" name="quotationNotes" value={assignment.quotation_notes} />
              <TextArea label="Required spare parts" name="requiredParts" value={assignment.required_parts} />
              <TextArea label="Repair notes" name="repairNotes" value={assignment.repair_notes} />
              <TextArea label="Completed work" name="completedWork" value={assignment.completed_work} />
              <TextArea label="Status note" name="details" />
            </div><Save busy={busy}>Record technician update</Save></form>
            <div className="actions">
              <button className="button primary" disabled={busy || !(assignment.whatsapp_number || assignment.phone)} onClick={() => void perform(async () => {
                const result = await window.bishop.request<{ pdfPath: string; includesCustomerContact: boolean }>('repairs:assignmentShare', { assignmentId: assignment.id, photoIds: selectedPhotos })
                setShareNotice('Assignment job card saved to: ' + result.pdfPath + (result.includesCustomerContact ? ' (customer contact included)' : ' (customer contact hidden)') + ' — attach it in the WhatsApp chat that just opened.')
                setJob(await load()); await loadShares()
              })}><Send size={15} /> Send job card via WhatsApp</button>
              <Output kind="repair-assignment" id={assignment.id} extra={{ photoIds: selectedPhotos }} />
            </div>
            {assignment.events?.length > 0 && <details className="details-row"><summary>Assignment history ({assignment.events.length})</summary>
              <ol className="timeline">{assignment.events.map(item => <li key={Number(item.id)}><span /><div><strong>{item.status}</strong><p>{item.details}</p>
                <small>{dateTime(item.created_at)}{item.user ? ' · ' + item.user : ''}</small></div></li>)}</ol></details>}
          </div>)}
      </section>
      <section className="panel feature-panel"><h2>Sharing history</h2>
        <p className="muted">Records that a message/PDF was prepared and WhatsApp was opened. This does not confirm delivery.</p>
        <Table rows={shareHistory} empty="No WhatsApp shares recorded for this job yet" columns={[
          { label: 'Time', cell: row => dateTime(row.created_at) }, { label: 'To', cell: row => str(row.recipient_name || '—') },
          { label: 'Template', cell: row => str(row.template) }, { label: 'Status', cell: row => <Badge status={str(row.status)} /> },
          { label: 'PDF', cell: row => str(row.pdf_path || '—') }, { label: 'By', cell: row => str(row.user || '—') }]} />
      </section>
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


