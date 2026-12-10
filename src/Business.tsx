import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, Check, Copy, FileSpreadsheet, Plus, Search, ShieldCheck, Sparkles, X } from 'lucide-react'
import type { Customer, Product, Quote, QuoteLine, Repair, Restock, Role, Row, SaleDetail, SearchHit } from './types'
import { Badge, Empty, Field, Heading, InlineError, Modal, Output, Save, Select, Skeleton, Table, TextArea } from './ui'
import { dateOnly, dateTime, formValues, manager, messageOf, money, str, today, useWork } from './ui-helpers'
import { devices, methods } from './repair-options'

export function SearchDialog({ onClose, onChoose }: { onClose: () => void; onChoose: (hit: SearchHit, query: string) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (query.trim().length < 2) return
    let active = true
    const timer = window.setTimeout(() => {
      setPending(true)
      setError('')
      window.bishop.request<SearchHit[]>('search:global', { query }).then(hits => { if (active) setResults(hits) })
        .catch(reason => { if (active) setError(messageOf(reason)) }).finally(() => { if (active) setPending(false) })
    }, 130)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query])
  return <Modal title="Search workspace" onClose={onClose}>
    <label className="search-box modal-search"><Search size={18} /><input autoFocus aria-label="Search workspace" placeholder="Customer, phone, invoice, product, barcode or repair ID" value={query} onChange={event => { setResults([]); setQuery(event.target.value) }} /></label>
    <InlineError message={error} />
    {query.trim().length >= 2 && (pending ? <Skeleton /> : results.length > 0 ? <div className="search-results">{results.map(hit =>
      <button key={hit.kind + hit.id} onClick={() => onChoose(hit, query)}><span><strong>{hit.title}</strong><small>{hit.detail}</small></span><Badge status={hit.kind} /><ArrowRight size={16} /></button>)}</div>
      : <Empty title="No matching records" />)}
  </Modal>
}

export function Assistant({ role }: { role: Role }) {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [asked, setAsked] = useState('')
  const { busy, error, perform } = useWork()
  const examples = role === 'technician' ? ['Show completed repairs ready for collection','How many laptop repairs are pending?','What should I check for no power on a laptop?']
    : manager(role) ? ['How much did I earn today?','What is my profit this month?','Create a restock list within Rs. 5,000','Show outstanding payments']
      : ['How much did I earn today?','Which products are selling fastest?']
  const ask = (value: string) => perform(async () => {
    setAsked(value)
    setAnswer(await window.bishop.request<string>('assistant:ask', { question: value }))
  })
  return <div className="assistant">
    {open && <section className="assistant-panel" aria-label="BISHOP AI Assistant" onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>
      <header><span className="metric-icon blue"><Sparkles size={19} /></span><div><strong>BISHOP AI Assistant</strong><p>Offline business queries</p></div>
        <button className="icon-button" aria-label="Close assistant" onClick={() => setOpen(false)}><X size={19} /></button></header>
      <div className="assistant-body" aria-live="polite">
        {!asked && examples.map(value => <button key={value} className="prompt" onClick={() => void ask(value)}>{value}<ArrowRight size={14} /></button>)}
        {asked && <p className="assistant-question">{asked}</p>}{busy ? <Skeleton /> : <p className="assistant-answer">{answer}</p>}
        <InlineError message={error} />
      </div>
      <form onSubmit={event => { event.preventDefault(); if (question.trim()) { void ask(question); setQuestion('') } }}>
        <input aria-label="Ask the assistant" placeholder="Ask a business question…" value={question} onChange={event => setQuestion(event.target.value)} maxLength={350} />
        <button className="button primary" aria-label="Send question" disabled={busy || !question.trim()}><ArrowRight size={18} /></button>
      </form>
    </section>}
    <button type="button" className="assistant-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><Sparkles size={20} /><span>Ask BISHOP</span></button>
  </div>
}

export function InvoiceDialog({ id, role, onClose, onChanged }: { id: number; role: Role; onClose: () => void; onChanged: () => void }) {
  const [sale, setSale] = useState<SaleDetail>()
  const [loadError, setLoadError] = useState('')
  const [returning, setReturning] = useState(false)
  const { error, busy, perform } = useWork()
  useEffect(() => {
    let alive = true
    window.bishop.request<SaleDetail>('sales:detail', { id }).then(value => { if (alive) setSale(value) })
      .catch(reason => { if (alive) setLoadError(messageOf(reason)) })
    return () => { alive = false }
  }, [id])
  return <Modal title={sale?.invoice_no || 'Invoice'} onClose={onClose} wide>
    <InlineError message={loadError || error} />
    {sale ? <>
      <div className="detail-heading"><div><h3>{sale.customer || 'Walk-in customer'}</h3><p>{dateTime(sale.created_at)}</p></div><Badge status={sale.netTotal > sale.netPaid ? 'Outstanding' : 'Paid'} /></div>
      <Table rows={sale.items} empty="Service-only invoice" columns={[{ label: 'Item', cell: row => row.name },{ label: 'Qty', cell: row => row.quantity },
        { label: 'Unit price', cell: row => money(row.unit_price) },{ label: 'Discount', cell: row => money(row.discount) },{ label: 'Returned', cell: row => row.returned }]} />
      <div className="detail-totals"><span>Total <strong>{money(sale.netTotal)}</strong></span><span>Paid <strong>{money(sale.netPaid)}</strong></span><span>Balance <strong>{money(sale.netTotal-sale.netPaid)}</strong></span></div>
      <Output kind="invoice" id={sale.id} thermal />
      {manager(role) && sale.items.some(item => item.quantity > item.returned) && <button className="button secondary" onClick={() => setReturning(!returning)}>{returning ? 'Cancel return' : 'Return an item'}</button>}
      {returning && <form className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const values = formValues(event)
        if (!window.confirm('Record this return and restock the item?')) return
        void perform(async () => {
          await window.bishop.request('sales:return', { ...values, id, damaged: values.damaged === 'on' })
          setSale(await window.bishop.request('sales:detail', { id })); setReturning(false); onChanged()
        })
      }}><div className="form-grid"><Select label="Invoice item" name="lineId" options={sale.items.filter(item => item.quantity > item.returned).map(item => ({ label: item.name + ' · up to ' + (item.quantity-item.returned), value: item.id }))} />
        <Field label="Quantity" name="quantity" type="number" min="1" defaultValue="1" required /><Select label="Refund method" name="method" options={methods} /><Field label="Reason" name="reason" required /></div>
        <label className="checkbox-field"><input type="checkbox" name="damaged" /> Item is damaged and unavailable for resale</label>
        <Save busy={busy}>Record return</Save></form>}
      {sale.returns.length > 0 && <Table rows={sale.returns} columns={[{ label: 'Returned', cell: row => str(row.name) },{ label: 'Quantity', cell: row => str(row.quantity) },
        { label: 'Credit', cell: row => money(Number(row.amount_minor)/100) },{ label: 'Refund paid', cell: row => money(Number(row.refund_minor)/100) }]} />}
    </> : !loadError && <Skeleton />}
  </Modal>
}

const initialLine: QuoteLine = { kind: 'Product', description: '', productId: null, quantity: 1, unitMinor: 0 }
export function QuotesPage({ role, initial, onConsume }: { role: Role; initial: Repair | true | null; onConsume: () => void }) {
  const [list, setList] = useState<Row[]>([])
  const [quote, setQuote] = useState<Quote>()
  const [openEdit, setOpenEdit] = useState(false)
  const [filter, setFilter] = useState('')
  const { busy, error, perform } = useWork()
  const load = useCallback(async () => setList(await window.bishop.request('quotes:list')), [])
  useEffect(() => { void perform(load) }, [load, perform])
  const editing = openEdit || Boolean(initial)
  const dismissEditor = () => { setOpenEdit(false); onConsume() }
  const read = (id: number) => perform(async () => setQuote(await window.bishop.request('quotes:detail', { id })))
  const mutate = (channel: string, values: Row) => perform(async () => {
    await window.bishop.request(channel, { id: quote?.id, ...values })
    if (quote) setQuote(await window.bishop.request('quotes:detail', { id: quote.id }))
    await load()
  })
  return <>
    <Heading title="Quotations" description="Prepare product and repair estimates, track decisions and preserve revisions."
      action={<button className="button primary" onClick={() => { setQuote(undefined); setOpenEdit(true) }}><Plus size={17} /> Create quotation</button>} />
    <div className="page-tools"><Field label="Search quotations" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Quotation ID, customer or status" /></div>
    <InlineError message={error} />
    <Table rows={list.filter(item => [item.quote_no,item.customer,item.status].some(value => str(value).toLowerCase().includes(filter.toLowerCase())))} empty="No quotations found" columns={[
      { label: 'Quotation', cell: row => <button className="text-button" onClick={() => void read(Number(row.id))}>{str(row.quote_no)}</button> },
      { label: 'Customer', cell: row => str(row.customer) },{ label: 'Revision', cell: row => str(row.revision) },
      { label: 'Expires', cell: row => dateOnly(row.expires_on) },{ label: 'Total', cell: row => money(Number(row.total_minor)/100) },
      { label: 'Status', cell: row => <Badge status={str(row.status)} /> }
    ]} />
    {editing && <QuoteEditor quote={initial ? undefined : quote} linked={initial && initial !== true ? initial : undefined} role={role} onClose={dismissEditor} onSaved={id => {
      dismissEditor(); void perform(async () => { setQuote(await window.bishop.request('quotes:detail', { id })); await load() })
    }} />}
    {quote && !editing && <QuoteDialog quote={quote} role={role} busy={busy} error={error} onClose={() => setQuote(undefined)} onRevise={() => setOpenEdit(true)} mutate={mutate} />}
  </>
}

function QuoteEditor({ quote, linked, role, onClose, onSaved }: { quote?: Quote; linked?: Repair; role: Role; onClose: () => void; onSaved: (id: number) => void }) {
  const [lines, setLines] = useState<QuoteLine[]>(quote?.revision.lines || [{ ...initialLine }])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [jobs, setJobs] = useState<Repair[]>([])
  const [customer, setCustomer] = useState(str(quote?.customer_id ?? linked?.customer_id))
  const { busy, error, perform } = useWork()
  useEffect(() => { void perform(async () => {
    const [customerRows, productRows, repairRows] = await Promise.all([
      window.bishop.listCustomers({ search: '' }), window.bishop.listProducts({ search: '', category: '' }),
      role === 'cashier' ? Promise.resolve([]) : window.bishop.listRepairs({ search: '' })
    ])
    setCustomers(customerRows); setProducts(productRows); setJobs(repairRows)
  }) }, [perform, role])
  const change = (index: number, values: Partial<QuoteLine>) => setLines(items => items.map((item, i) => i === index ? { ...item, ...values } : item))
  const [expiry] = useState(() => new Date(Date.parse(today()+'T00:00:00Z')+7*86400000).toISOString().slice(0,10))
  return <Modal title={quote ? 'Revise ' + quote.quote_no : 'Create quotation'} onClose={onClose} wide>
    <form className="feature-form" data-dirty onSubmit={event => {
      event.preventDefault(); const values = formValues(event)
      void perform(async () => onSaved(await window.bishop.request<number>('quotes:save', { ...values, id: quote?.id,
        repairId: values.repairId ?? quote?.repair_id ?? linked?.id, lines: lines.map(line => ({ ...line, unitPrice: line.unitMinor/100 })) })))
    }}>
      <div className="form-grid"><Select label="Customer" name="customerId" required value={customer} onChange={setCustomer}
        options={[{ value: '', label: 'Select a customer' },...customers.map(row => ({ value: row.id, label: row.name + ' · ' + row.phone }))]} />
        <Field label="Expires on" name="expiresOn" type="date" min={today()} required defaultValue={quote?.expires_on || expiry} />
        {role !== 'cashier' && <Select key={customer} label="Related repair" name="repairId" defaultValue={str(quote?.customer_id === Number(customer) ? quote.repair_id : linked?.customer_id === Number(customer) ? linked.id : '')}
          options={[{ value: '', label: 'Standalone quotation' },...jobs.filter(job => job.customer_id === Number(customer)).map(job => ({ value: job.id, label: job.job_no + ' · ' + job.device_type }))]} />}</div>
      {lines.map((line, index) => <div key={index} className="quote-line">
        <Select label="Line type" name={`kind-${index}`} options={['Product','Labour','Spare part','Service']} value={line.kind} onChange={kind => change(index, { kind, productId: null, description: '' })} />
        {['Product','Spare part'].includes(line.kind) ? <Select label="Stock item" name={`item-${index}`} required value={str(line.productId)}
          options={[{ value: '', label: 'Select stock' },...products.map(row => ({ value: row.id, label: row.name }))]} onChange={id => {
            const product = products.find(item => item.id === Number(id))
            change(index, { productId: product?.id || null, description: product?.name || '', unitMinor: Math.round((product?.selling_price || 0)*100) })
          }} /> : <Field label="Description" required value={line.description} onChange={event => change(index, { description: event.target.value })} />}
        <Field label="Qty" type="number" min="1" required value={line.quantity} onChange={event => change(index, { quantity: Number(event.target.value) })} />
        <Field label="Unit price (Rs.)" type="number" min="0" step=".01" required value={line.unitMinor/100} onChange={event => change(index, { unitMinor: Math.round(Number(event.target.value)*100) })} />
        <button type="button" className="icon-button" aria-label={`Remove line ${index+1}`} disabled={lines.length === 1} onClick={() => setLines(rows => rows.filter((_, i) => i !== index))}><X size={17} /></button>
      </div>)}
      <button type="button" className="button secondary" onClick={() => setLines(rows => [...rows,{ ...initialLine }])}><Plus size={15} /> Add line</button>
      <div className="form-grid"><Field label="Discount (Rs.)" name="discount" type="number" min="0" step=".01" defaultValue={(quote?.revision.discount_minor || 0)/100} />
        <div className="current-stock">Subtotal<strong>{money(lines.reduce((sum, line) => sum + line.quantity*line.unitMinor,0)/100)}</strong></div></div>
      <TextArea label="Quotation notes" name="notes" value={quote?.revision.notes} /><InlineError message={error} /><Save busy={busy}>Save quotation</Save>
    </form>
  </Modal>
}

function QuoteDialog({ quote, role, error, busy, onClose, onRevise, mutate }: {
  quote: Quote; role: Role; error: string; busy: boolean; onClose: () => void; onRevise: () => void
  mutate: (channel: string, values: Row) => Promise<void>
}) {
  const [revision, setRevision] = useState<number>()
  const selected = quote.revisions.find(item => item.revision === revision) || quote.revision
  const [convert, setConvert] = useState(false)
  const options: Record<string, string[]> = { Draft: ['Sent','Approved','Rejected'], Sent: ['Approved','Rejected'], Approved: ['Rejected'] }
  return <Modal title={quote.quote_no} onClose={onClose} wide>
    <div className="detail-heading"><div><h3>{quote.customer}</h3><p>Expires {dateOnly(quote.expires_on)}</p></div><Badge status={quote.status} /></div>
    <InlineError message={error} />
    <Select label="Revision history" name="revision" value={String(selected.revision)} onChange={value => setRevision(Number(value))}
      options={quote.revisions.map(item => ({ label: 'Revision ' + item.revision + ' · ' + dateTime(item.created_at), value: item.revision }))} />
    <Table rows={selected.lines} columns={[{ label: 'Line', cell: row => row.description },{ label: 'Type', cell: row => row.kind },{ label: 'Qty', cell: row => row.quantity },
      { label: 'Price', cell: row => money(row.unitMinor/100) },{ label: 'Amount', cell: row => money(row.unitMinor*row.quantity/100) }]} />
    <div className="detail-totals"><span>Discount <strong>{money(selected.discount_minor/100)}</strong></span><span>Total <strong>{money(selected.total_minor/100)}</strong></span></div>
    {selected.notes && <p>{selected.notes}</p>}
    <Output kind="quotation" id={quote.id} extra={{ revision: selected.revision }} />
    <div className="actions">
      {quote.status !== 'Converted' && <button className="button secondary" onClick={onRevise}>Revise quotation</button>}
      {(options[quote.status] || []).map(status => <button key={status} className="button secondary" disabled={busy}
        onClick={() => { if (status === 'Sent' || window.confirm('Record customer decision as ' + status.toLowerCase() + '?')) void mutate('quotes:status', { status }) }}>
        {status === 'Sent' ? 'Mark sent' : status === 'Approved' ? 'Record approval' : 'Record rejection'}</button>)}
      {quote.status === 'Approved' && !quote.repair_id && role !== 'technician' && <button className="button primary" disabled={busy}
        onClick={() => { if (window.confirm('Convert this quotation into a credit invoice?')) void mutate('quotes:convert', { target: 'Invoice' }) }}>Convert to invoice</button>}
      {quote.status === 'Approved' && role !== 'cashier' && <button className="button primary" disabled={busy} onClick={() => {
        if (quote.repair_id) { if (window.confirm('Apply this approved quotation to the linked job?')) void mutate('quotes:convert', { target: 'Repair' }) }
        else setConvert(!convert)
      }}>{quote.repair_id ? 'Apply to repair' : 'Create repair job'}</button>}
    </div>
    {quote.status === 'Approved' && convert && <form className="inline-form" data-dirty onSubmit={event => { event.preventDefault(); void mutate('quotes:convert', { ...formValues(event), target: 'Repair' }) }}>
      <Select label="Device type" name="deviceType" options={devices} /><Field label="Reported fault" name="fault" required /><Save busy={busy}>Create job</Save></form>}
    {quote.status === 'Converted' && <p className="muted">{quote.repair_id ? 'Applied to the original repair job.' : 'Conversion completed. The new record is available in Sales History or Repair Jobs.'}</p>}
    <details className="details-row"><summary>Status history</summary><ul>{quote.events.map(item => <li key={str(item.id)}>{str(item.status)} · {dateTime(item.created_at)}</li>)}</ul></details>
  </Modal>
}

export function WarrantiesPage({ role }: { role: Role }) {
  const [list, setList] = useState<Row[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Row & { claims: Row[] }>()
  const [creating, setCreating] = useState(false)
  const [kind, setKind] = useState('Product')
  const { busy, error, perform } = useWork()
  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      window.bishop.request<Row[]>('warranties:list', { search: query }).then(rows => { if (active) setList(rows) })
        .catch(reason => { if (active) void perform(async () => { throw reason }) })
    }, 140)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query, perform])
  return <>
    <Heading title="Warranty Management" description="Look up device and part coverage, print certificates and record warranty claims."
      action={manager(role) && <button className="button primary" onClick={() => setCreating(true)}><Plus size={17} /> Register warranty</button>} />
    <div className="page-tools"><Field label="Find coverage" value={query} onChange={event => setQuery(event.target.value)} placeholder="Customer, product, invoice or job" /></div>
    <InlineError message={error} />
    <Table rows={list} empty="No matching warranties" columns={[
      { label: 'Coverage', cell: row => <button className="text-button" onClick={() => void perform(async () => setSelected(await window.bishop.request('warranties:detail', { id: row.id })))}>{str(row.description)}</button> },
      { label: 'Type', cell: row => str(row.kind) },{ label: 'Customer', cell: row => str(row.customer || 'Walk-in') },
      { label: 'Source', cell: row => str(row.invoice_no || row.job_no) },{ label: 'Expires', cell: row => dateOnly(row.ends_on) },{ label: 'Status', cell: row => <Badge status={str(row.status)} /> }
    ]} />
    {creating && <Modal title="Register warranty" onClose={() => setCreating(false)}>
      <form className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const values = formValues(event)
        void perform(async () => {
          const id = await window.bishop.request<number>('warranties:create', values)
          setList(await window.bishop.request('warranties:list', { search: query }))
          setSelected(await window.bishop.request('warranties:detail', { id })); setCreating(false)
        })
      }}><Select label="Coverage type" name="kind" options={['Product','Repair','Spare part']} value={kind} onChange={setKind} />
        <Field label={kind === 'Product' ? 'Original invoice ID' : 'Original repair job ID'} name="source" required />
        {kind !== 'Repair' && <Field label="Product SKU" name="sku" required />}
        <div className="form-grid"><Field label="Start date" name="startsOn" type="date" defaultValue={today()} required />
          <Field label="Expiry date" name="endsOn" type="date" required /></div>
        <Field label="Coverage description" name="description" />
        <InlineError message={error} /><Save busy={busy}>Register warranty</Save>
      </form>
    </Modal>}
    {selected && !creating && <Modal title={'Warranty · ' + str(selected.description)} onClose={() => setSelected(undefined)} wide>
      <InlineError message={error} />
      <dl className="details-grid"><div><dt>Customer</dt><dd>{str(selected.customer || 'Walk-in')}</dd></div><div><dt>Linked record</dt><dd>{str(selected.invoice_no || selected.job_no)}</dd></div>
        <div><dt>Starts</dt><dd>{dateOnly(selected.starts_on)}</dd></div><div><dt>Expires</dt><dd>{dateOnly(selected.ends_on)}</dd></div></dl>
      <Output kind="warranty" id={Number(selected.id)} />
      <Table rows={selected.claims} empty="No warranty claims" columns={[{ label: 'Claim', cell: row => str(row.notes) },{ label: 'Replacement', cell: row => str(row.replacement) },
        { label: 'Repair job', cell: row => str(row.job_no) },{ label: 'Date', cell: row => dateTime(row.created_at) }]} />
      {role !== 'cashier' && str(selected.starts_on) <= today() && str(selected.ends_on) >= today() && <form className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const form = event.currentTarget; const values = formValues(event)
        void perform(async () => { await window.bishop.request('warranties:claim', { ...values, id: selected.id, createJob: values.createJob === 'on' })
          setSelected(await window.bishop.request('warranties:detail', { id: selected.id })); form.reset() })
      }}><TextArea label="Claim details" name="notes" required /><Field label="Replacement details" name="replacement" />
        <label className="checkbox-field"><input type="checkbox" name="createJob" /> Open a warranty repair job</label><Save busy={busy}>Record claim</Save></form>}
    </Modal>}
  </>
}

export function RestockPage() {
  const [budget, setBudget] = useState('5000')
  const [result, setResult] = useState<Restock>()
  const [copied, setCopied] = useState(false)
  const { error, busy, perform } = useWork()
  return <>
    <Heading title="Restock Recommendations" description="Plan purchases using available stock, recent sales, minimum levels and buying prices." />
    <form className="panel feature-panel inline-form" onSubmit={event => { event.preventDefault(); void perform(async () => {
      setResult(await window.bishop.request('restock:recommend', { budget })); setCopied(false)
    }) }}><Field label="Purchasing budget (Rs.)" name="budget" type="number" min="0" step=".01" required value={budget} onChange={event => setBudget(event.target.value)} />
      <button className="button primary" disabled={busy}>Calculate recommendations</button></form>
    <InlineError message={error} />
    {result && <>
      <div className="detail-totals"><span>Budget <strong>{money(result.budget)}</strong></span><span>Estimated spend <strong>{money(result.spent)}</strong></span><span>Remaining <strong>{money(result.remaining)}</strong></span></div>
      <Table rows={result.recommendations} empty="No purchases fit this budget" columns={[{ label: 'Product', cell: row => row.name },{ label: 'SKU', cell: row => row.sku },
        { label: 'Available', cell: row => row.quantity },{ label: 'Buy', cell: row => row.recommend },{ label: 'Estimated cost', cell: row => money(row.cost) },
        { label: 'Priority', cell: row => <Badge status={row.priority} /> }]} />
      {result.missing.length > 0 && <p className="inline-error">Buying price missing for {result.missing.join(', ')}.</p>}
      <div className="actions"><button className="button secondary" onClick={() => void perform(() => window.bishop.request('spreadsheet:export', { kind: 'restock', budget: result.budget }))}><FileSpreadsheet size={16} /> Export Excel</button>
        <button className="button secondary" onClick={() => void perform(async () => {
          await navigator.clipboard.writeText(['Bishop Technologies purchasing list', ...result.recommendations.map(row => row.name + ' × ' + row.recommend + ' · ' + money(row.cost)), 'Remaining ' + money(result.remaining)].join('\n'))
          setCopied(true)
        })}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy purchasing list'}</button></div>
      <Output kind="restock" extra={{ budget: result.budget }} />
    </>}
  </>
}

export function CashRegisterPage() {
  const [state, setState] = useState<{ open: Row | null; history: Row[] }>()
  const { error, busy, perform } = useWork()
  useEffect(() => { void perform(async () => setState(await window.bishop.request('cash:state'))) }, [perform])
  return <>
    <Heading title="Cash Register" description="Open a shift, track expected cash and reconcile the drawer at closing." />
    <InlineError message={error} />
    {!state ? !error && <Skeleton /> : <>
      <section className="panel feature-panel"><h2>{state.open ? 'Register open' : 'Register closed'}</h2>
        {state.open && <div className="detail-totals"><span>Opened {dateTime(state.open.opened_at)}</span><span>Opening float <strong>{money(Number(state.open.opening_minor)/100)}</strong></span>
          <span>Expected balance <strong>{money(Number(state.open.expected_minor)/100)}</strong></span></div>}
        <form key={str(state.open?.id)} className="inline-form" onSubmit={event => {
          event.preventDefault(); const values = formValues(event)
          if (!state.open || window.confirm('Close this register with ' + money(values.amount) + ' counted cash?')) {
            void perform(async () => setState(await window.bishop.request(state.open ? 'cash:close' : 'cash:open', values)))
          }
        }}><Field label={state.open ? 'Counted cash (Rs.)' : 'Opening float (Rs.)'} name="amount" type="number" min="0" step=".01" required />
          <Save busy={busy}>{state.open ? 'Close register' : 'Open register'}</Save></form>
      </section>
      <Table rows={state.history} empty="No closed shifts" columns={[{ label: 'Opened', cell: row => dateTime(row.opened_at) },{ label: 'Closed', cell: row => dateTime(row.closed_at) },
        { label: 'Expected cash', cell: row => money(Number(row.expected_minor)/100) },{ label: 'Counted cash', cell: row => money(Number(row.counted_minor)/100) },
        { label: 'Difference', cell: row => money((Number(row.counted_minor)-Number(row.expected_minor))/100) }]} />
    </>}
  </>
}

export function ActivityPage() {
  const [rows, setRows] = useState<Row[]>([])
  const { error, busy, perform } = useWork()
  useEffect(() => { void perform(async () => setRows(await window.bishop.activityLog())) }, [perform])
  return <><Heading title="Activity Logs" description="Review account actions and changes to business records." /><InlineError message={error} />
    {busy ? <Skeleton /> : <Table rows={rows} columns={[{ label: 'Time', cell: row => dateTime(row.created_at) },{ label: 'User', cell: row => str(row.user || 'System') },
      { label: 'Action', cell: row => str(row.action) },{ label: 'Details', cell: row => str(row.details) }]} />}</>
}

export function BackupPage({ onRestored }: { onRestored: () => void }) {
  const [rows, setRows] = useState<Row[]>([])
  const [notice, setNotice] = useState('')
  const { error, busy, perform } = useWork()
  const refresh = useCallback(async () => setRows(await window.bishop.request('backup:list')), [])
  useEffect(() => { void perform(refresh) }, [perform, refresh])
  return <><Heading title="Backup & Restore" description="Protect the local database and recover from a verified backup." />
    <section className="panel feature-panel"><div className="detail-heading"><div><h3><ShieldCheck size={19} /> Database protection</h3><p>Daily snapshots are saved locally while BISHOP POS is running. You can also save a copy to an external drive.</p></div></div>
      <div className="actions"><button className="button primary" disabled={busy} onClick={() => void perform(async () => {
        if (await window.bishop.createBackup()) { setNotice('Verified backup saved'); await refresh() }
      })}>Create backup</button><button className="button secondary" disabled={busy} onClick={() => void perform(async () => {
        if (await window.bishop.request('backup:restore')) onRestored()
      })}>Restore from file</button></div>
      {notice && <p role="status">{notice}</p>}<InlineError message={error} />
    </section><Table rows={rows} empty="No saved backups" columns={[{ label: 'Snapshot', cell: row => str(row.name) },{ label: 'Created', cell: row => dateTime(row.date) },{ label: 'Size', cell: row => Math.ceil(Number(row.bytes)/1024) + ' KB' }]} />
  </>
}
