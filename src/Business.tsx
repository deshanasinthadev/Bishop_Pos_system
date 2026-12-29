import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, CalendarClock, Check, Copy, FileDown, FileSpreadsheet, FolderOpen, MessageCircle, MonitorSmartphone, Plus, Printer, ScanBarcode, Search, ShieldCheck, Sparkles, X } from 'lucide-react'
import type { Customer, CustomerProfile, DisplayInfo, HardwareSettings, PriceBatch, PricePreviewRow, PrinterInfo, Product, Quote, QuoteLine, Repair, RepairService, Restock, Role, Row, SaleDetail, SearchHit } from './types'
import { CustomerDisplay } from './CustomerDisplay'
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
  const [whatsAppNotice, setWhatsAppNotice] = useState('')
  const [fileNotice, setFileNotice] = useState('')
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
      <div className="invoice-file-box">
        <div><strong>Invoice PDF file</strong><span>Downloads straight to your <strong>Downloads</strong> folder as “invoice number – phone number.pdf” — attach it in WhatsApp from there. A copy is also kept in Documents → Bishop Technologies → Invoices (sync that folder with Google Drive to back up automatically), with one row per sale in sales-register.csv (opens in Excel).</span></div>
        <div className="actions">
          <button className="button primary" disabled={busy} onClick={() => void perform(async () => {
            const saved = await window.bishop.request<{ pdfPath: string; registerPath: string }>('sales:saveInvoiceFile', { id: sale.id })
            setFileNotice(`Saved: ${saved.pdfPath}`)
          })}><FileDown size={16} /> Save PDF file</button>
          <button className="button secondary" disabled={busy} onClick={() => void perform(async () => {
            const shown = await window.bishop.request<string>('sales:showInvoiceFile', { id: sale.id })
            setFileNotice(`Selected in folder: ${shown}`)
          })}><FileSpreadsheet size={16} /> Show PDF in folder</button>
          <button className="button secondary" disabled={busy} onClick={() => void perform(async () => {
            const folder = await window.bishop.request<string>('sales:openInvoicesFolder')
            setFileNotice(`Opened folder: ${folder}`)
          })}><FolderOpen size={16} /> Open invoices folder</button>
        </div>
        {fileNotice && <p role="status" className="success-note">{fileNotice}</p>}
      </div>
      <div className="actions invoice-actions">
        <button className="button secondary" disabled={busy || !(sale.whatsapp_number || sale.phone)} onClick={() => void perform(async () => {
          const result = await window.bishop.request<{ pdfPath: string }>('sales:whatsapp', { id: sale.id })
          setWhatsAppNotice(`Invoice PDF saved to ${result.pdfPath}. WhatsApp is open — attach that PDF file to the chat.`)
        })}><MessageCircle size={16} /> Share via WhatsApp</button>
        <span className="muted">{(sale.whatsapp_number || sale.phone) ? 'Generates the PDF, then opens WhatsApp with a ready message.' : 'Add a customer phone number to use WhatsApp sharing.'}</span>
      </div>
      {whatsAppNotice && <p role="status" className="success-note">{whatsAppNotice}</p>}
      {!!sale.warranties?.length && <><h3>Warranty records from this invoice</h3>
        <Table rows={sale.warranties} columns={[{ label: 'Warranty ID', cell: row => str(row.warranty_code || 'WAR-' + str(row.id)) },
          { label: 'Product', cell: row => [row.description || row.product_name || row.product, row.brand, row.model].filter(Boolean).join(' — ') },
          { label: 'Serial', cell: row => str(row.serial_number || '—') },{ label: 'Qty', cell: row => str(row.quantity || 1) },
          { label: 'Expires', cell: row => dateOnly(row.ends_on) },{ label: 'Status', cell: row => <Badge status={str(row.status || row.warranty_status || 'Active')} /> }]} /></>}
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

export function CustomerProfileDialog({ customer, onClose, onInvoice }: { customer: Customer; role: Role; onClose: () => void; onInvoice: (id: number) => void }) {
  const [profile, setProfile] = useState<CustomerProfile>()
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    let active = true
    window.bishop.request<CustomerProfile>('customers:profile', { id: customer.id })
      .then(value => { if (active) setProfile(value) }).catch(reason => { if (active) setLoadError(messageOf(reason)) })
    return () => { active = false }
  }, [customer.id])
  const duration = (row: Row) => {
    const parts = [Number(row.duration_months || 0) ? `${row.duration_months} mo.` : '', Number(row.duration_days || 0) ? `${row.duration_days} days` : '']
    return parts.filter(Boolean).join(' + ') || '—'
  }
  const paymentRows = ((profile?.payments || []).concat(profile?.repairPayments || [])) as Row[]
  return <Modal title={'Customer profile · ' + customer.name} onClose={onClose} wide>
    <InlineError message={loadError} />
    {!profile ? !loadError && <Skeleton /> : <>
      <div className="detail-heading"><div><h3>{profile.customer.name}</h3><p>{profile.customer.phone || 'No phone'} · {profile.customer.whatsapp_number || profile.customer.phone || 'No WhatsApp'} · {profile.customer.address || 'No address'}</p></div>
        <Badge status={profile.summary.outstanding > 0 ? 'Outstanding' : 'Paid'} /></div>
      <div className="detail-totals profile-totals">
        <span>Total purchases <strong>{profile.summary.purchases}</strong></span><span>Total spent <strong>{money(profile.summary.totalSpending)}</strong></span>
        <span>Paid <strong>{money(profile.summary.totalPaid)}</strong></span><span>Outstanding <strong>{money(profile.summary.outstanding)}</strong></span>
        <span>Active warranties <strong>{profile.summary.activeWarranties}</strong></span><span>Expired warranties <strong>{profile.summary.expiredWarranties}</strong></span>
        <span>Under service / claims <strong>{profile.summary.serviceWarranties}</strong></span><span>Repairs <strong>{profile.summary.repairs}</strong></span>
      </div>
      <h3>Invoices</h3>
      <Table rows={profile.invoices} empty="No purchases yet" columns={[{ label: 'Invoice', cell: row => <button className="text-button" onClick={() => onInvoice(Number(row.id))}>{str(row.invoice_no)}</button> },
        { label: 'Date', cell: row => dateTime(row.created_at) },{ label: 'Total', cell: row => money(row.netTotal) },{ label: 'Paid', cell: row => money(row.netPaid) },
        { label: 'Balance', cell: row => money(Number(row.netTotal) - Number(row.netPaid)) }]} />
      <h3>Purchased products</h3>
      <Table rows={profile.items} empty="No purchased products" columns={[{ label: 'Product', cell: row => [row.name, row.brand, row.model].filter(Boolean).join(' — ') },
        { label: 'Invoice', cell: row => str(row.invoice_no) },{ label: 'Qty', cell: row => str(row.quantity) },
        { label: 'Serials', cell: row => (Array.isArray(row.serialNumbers) ? row.serialNumbers.join(', ') : '') || str(row.warranty_serials || '—') },
        { label: 'Warranty IDs', cell: row => str(row.warranty_codes || '—') },{ label: 'Amount', cell: row => money(Number(row.unit_price) * Number(row.quantity) - Number(row.discount)) }]} />
      <h3>Warranties</h3>
      <Table rows={profile.warranties} empty="No warranties" columns={[{ label: 'Warranty ID', cell: row => str(row.warranty_code || 'WAR-' + str(row.id)) },
        { label: 'Product', cell: row => [row.description || row.product, row.brand, row.model].filter(Boolean).join(' — ') },
        { label: 'Serial', cell: row => str(row.serial_number || '—') },{ label: 'Period', cell: row => duration(row) },
        { label: 'Expires', cell: row => dateOnly(row.ends_on) },{ label: 'Status', cell: row => <Badge status={str(row.status || 'Active')} /> }]} />
      <h3>Repair history</h3>
      <Table rows={profile.repairs} empty="No repairs" columns={[{ label: 'Job', cell: row => str(row.job_no) },
        { label: 'Device', cell: row => [row.device_type, row.brand, row.model, row.serial_number].filter(Boolean).join(' · ') },
        { label: 'Status', cell: row => <Badge status={str(row.status)} /> },{ label: 'Total', cell: row => money(row.final_cost || row.estimated_cost) },
        { label: 'Paid', cell: row => money(row.paid) },{ label: 'Date', cell: row => dateOnly(row.created_at) }]} />
      <h3>Payments</h3>
      <Table rows={paymentRows}
        empty="No payments recorded" columns={[{ label: 'Source', cell: row => str(row.invoice_no || row.job_no) },
          { label: 'Method', cell: row => str(row.method) },{ label: 'Amount', cell: row => money(Number(row.amount_minor ?? Math.round(Number(row.amount || 0) * 100)) / 100) },
          { label: 'Date', cell: row => dateTime(row.created_at) }]} />
    </>}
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
        <Field label="Estimated completion (days)" name="estimatedDays" type="number" min="0" max="3650" defaultValue={quote?.revision.estimated_days || 0} />
        <Field label="Repair warranty (months)" name="warrantyMonths" type="number" min="0" max="120" defaultValue={quote?.revision.warranty_months || 0} />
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
  const [editing, setEditing] = useState(false)
  const [kind, setKind] = useState('Product')
  const [statusFilter, setStatusFilter] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [summary, setSummary] = useState<Row>()
  const { busy, error, perform } = useWork()
  const loadSummary = useCallback(async () => setSummary(await window.bishop.request<Row>('warranties:summary')), [])
  useEffect(() => { void perform(loadSummary) }, [loadSummary, perform])
  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      window.bishop.request<Row[]>('warranties:list', { search: query, status: statusFilter, from, to }).then(rows => { if (active) setList(rows) })
        .catch(reason => { if (active) void perform(async () => { throw reason }) })
    }, 140)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query, statusFilter, from, to, perform])
  const refreshSelected = async (id: number) => {
    setSelected(await window.bishop.request('warranties:detail', { id }))
    setList(await window.bishop.request('warranties:list', { search: query, status: statusFilter, from, to }))
    await loadSummary()
  }
  const duration = (row: Row) => [Number(row.duration_months || 0) ? `${row.duration_months} mo.` : '', Number(row.duration_days || 0) ? `${row.duration_days} days` : ''].filter(Boolean).join(' + ') || '—'
  return <>
    <Heading title="Warranty Management" description="Look up device and part coverage, print certificates and record warranty claims."
      action={manager(role) && <button className="button primary" onClick={() => setCreating(true)}><Plus size={17} /> Register warranty</button>} />
    {summary && <div className="detail-totals warranty-summary">
      <span><CalendarClock size={15} /> Active <strong>{str(summary.active)}</strong></span><span>Expiring in 30 days <strong>{str(summary.expiringSoon)}</strong></span>
      <span>Expired <strong>{str(summary.expired)}</strong></span><span>Under service <strong>{str(summary.underService)}</strong></span>
      <span>Claims open <strong>{str(summary.claims)}</strong></span><span>Total <strong>{str(summary.total)}</strong></span></div>}
    <div className="page-tools">
      <Field label="Find coverage" value={query} onChange={event => setQuery(event.target.value)} placeholder="Phone, name, serial, warranty ID, invoice or job" />
      <Select label="Status" name="status" value={statusFilter} onChange={setStatusFilter} options={[{ value: '', label: 'All statuses' }, 'Active', 'Expired', 'No Warranty', 'Under Service', 'Warranty Claim']} />
      <Field label="Expires from" type="date" value={from} onChange={event => setFrom(event.target.value)} />
      <Field label="Expires to" type="date" value={to} min={from} onChange={event => setTo(event.target.value)} /></div>
    <InlineError message={error} />
    <Table rows={list} empty="No matching warranties" columns={[
      { label: 'Warranty ID', cell: row => <button className="text-button" onClick={() => void perform(async () => { setSelected(await window.bishop.request('warranties:detail', { id: row.id })); setEditing(false) })}>{str(row.warranty_code || 'WAR-' + str(row.id))}</button> },
      { label: 'Product / coverage', cell: row => <strong>{[row.description || row.product, row.brand, row.model].filter(Boolean).join(' — ')}</strong> },
      { label: 'Serial', cell: row => str(row.serial_number || '—') },{ label: 'Type', cell: row => str(row.kind) },
      { label: 'Customer', cell: row => str(row.customer || 'Walk-in') },{ label: 'Phone', cell: row => str(row.whatsapp_number || row.phone || '—') },
      { label: 'Source', cell: row => str(row.invoice_no || row.job_no) },{ label: 'Period', cell: row => duration(row) },
      { label: 'Expires', cell: row => dateOnly(row.ends_on) },{ label: 'Status', cell: row => <Badge status={str(row.status)} /> }
    ]} />
    {!!summary?.expiring && Array.isArray(summary.expiring) && (summary.expiring as Row[]).length > 0 && <><h3>Expiring soon</h3>
      <Table rows={summary.expiring as Row[]} empty="No warranties expiring soon" columns={[{ label: 'Warranty ID', cell: row => str(row.warranty_code || 'WAR-' + str(row.id)) },
        { label: 'Customer', cell: row => str(row.customer || 'Walk-in') },{ label: 'Product', cell: row => str(row.description || row.product) },
        { label: 'Serial', cell: row => str(row.serial_number || '—') },{ label: 'Expires', cell: row => dateOnly(row.ends_on) }]} /></>}
    {creating && <Modal title="Register warranty" onClose={() => setCreating(false)}>
      <form className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const values = formValues(event)
        void perform(async () => {
          const id = await window.bishop.request<number>('warranties:create', values)
          setList(await window.bishop.request('warranties:list', { search: query, status: statusFilter, from, to }))
          await loadSummary()
          setSelected(await window.bishop.request('warranties:detail', { id })); setCreating(false)
        })
      }}><Select label="Coverage type" name="kind" options={['Product','Repair','Spare part']} value={kind} onChange={setKind} />
        <Field label={kind === 'Product' ? 'Original invoice ID' : 'Original repair job ID'} name="source" required />
        {kind !== 'Repair' && <Field label="Product SKU" name="sku" required />}
        <div className="form-grid"><Field label="Start date" name="startsOn" type="date" defaultValue={today()} required />
          <Field label="Expiry date" name="endsOn" type="date" required /></div>
        <Field label="Coverage description" name="description" />
        <Field label="Serial number (optional)" name="serialNumber" />
        <Select label="Warranty type" name="warrantyType" defaultValue="Shop Warranty" options={['Parts & Labour', 'Parts Only', 'Labour Only', 'Manufacturer Warranty', 'Shop Warranty', 'Repair Workmanship']} />
        <TextArea label="Warranty terms" name="terms" />
        <InlineError message={error} /><Save busy={busy}>Register warranty</Save>
      </form>
    </Modal>}
    {selected && !creating && <Modal title={'Warranty · ' + str(selected.description)} onClose={() => setSelected(undefined)} wide>
      <InlineError message={error} />
      <dl className="details-grid"><div><dt>Warranty ID</dt><dd>{str(selected.warranty_code || 'WAR-' + str(selected.id))}</dd></div>
        <div><dt>Customer</dt><dd>{str(selected.customer || 'Walk-in')} · {str(selected.whatsapp_number || selected.phone || '—')}</dd></div>
        <div><dt>Linked record</dt><dd>{str(selected.invoice_no || selected.job_no)}</dd></div>
        <div><dt>Product</dt><dd>{[selected.product || selected.description, selected.brand, selected.model].filter(Boolean).join(' — ')}</dd></div>
        <div><dt>Serial</dt><dd>{str(selected.serial_number || '—')}</dd></div><div><dt>Quantity</dt><dd>{str(selected.quantity || 1)}</dd></div>
        <div><dt>Type</dt><dd>{str(selected.warranty_type || 'Shop Warranty')} · {duration(selected)}</dd></div>
        <div><dt>Status</dt><dd><Badge status={str(selected.status || selected.warranty_status || 'Active')} /></dd></div>
        <div><dt>Starts</dt><dd>{dateOnly(selected.starts_on)}</dd></div><div><dt>Expires</dt><dd>{dateOnly(selected.ends_on)}</dd></div></dl>
      {!!selected.terms && <div className="terms-box"><strong>Warranty terms</strong><p>{str(selected.terms)}</p></div>}
      <Output kind="warranty" id={Number(selected.id)} />
      {manager(role) && <button className="button secondary" onClick={() => setEditing(!editing)}>{editing ? 'Cancel warranty edit' : 'Edit warranty details'}</button>}
      {manager(role) && editing && <form className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const values = formValues(event)
        void perform(async () => { await window.bishop.request('warranties:update', { ...values, id: selected.id }); setEditing(false); await refreshSelected(Number(selected.id)) })
      }}><div className="form-grid">
        <Field label="Serial number" name="serialNumber" defaultValue={str(selected.serial_number)} />
        <Select label="Stored status" name="status" defaultValue={str(selected.warranty_status || 'Active')} options={['Active', 'Expired', 'No Warranty', 'Under Service', 'Warranty Claim']} />
        <Field label="Start date" name="startsOn" type="date" defaultValue={str(selected.starts_on)} required />
        <Field label="Expiry date" name="endsOn" type="date" defaultValue={str(selected.ends_on)} required />
        <Select label="Warranty type" name="warrantyType" defaultValue={str(selected.warranty_type || 'Shop Warranty')} options={['Parts & Labour', 'Parts Only', 'Labour Only', 'Manufacturer Warranty', 'Shop Warranty', 'Repair Workmanship', 'No Warranty']} />
        <Field label="Reason for change" name="reason" /></div>
        <TextArea label="Warranty terms" name="terms" value={str(selected.terms)} />
        <Save busy={busy}>Save warranty changes</Save></form>}
      <Table rows={selected.claims} empty="No warranty claims" columns={[{ label: 'Claim', cell: row => str(row.notes) },{ label: 'Replacement', cell: row => str(row.replacement) },
        { label: 'Repair job', cell: row => str(row.job_no) },{ label: 'Repair status', cell: row => str(row.repair_status || '—') },
        { label: 'Claim status', cell: row => role === 'cashier' ? <Badge status={str(row.status || 'Open')} /> : <form className="claim-status-form" onSubmit={event => {
          event.preventDefault(); const values = formValues(event)
          void perform(async () => { await window.bishop.request('warranties:claimStatus', { id: row.id, status: values.status }); await refreshSelected(Number(selected.id)) })
        }}><select name="status" aria-label="Claim status" defaultValue={str(row.status || 'Open')}><option>Open</option><option>In Service</option><option>Resolved</option><option>Rejected</option></select><button className="button secondary" disabled={busy}>Update</button></form> },
        { label: 'Date', cell: row => dateTime(row.created_at) }]} />
      {Array.isArray(selected.auditLogs) && (selected.auditLogs as Row[]).length > 0 && <><h3>Warranty audit history</h3>
        <Table rows={selected.auditLogs as Row[]} columns={[{ label: 'Date', cell: row => dateTime(row.created_at) },{ label: 'Action', cell: row => str(row.action) },
          { label: 'Details', cell: row => str(row.details) },{ label: 'User', cell: row => str(row.user || 'System') }]} /></>}
      {role !== 'cashier' && str(selected.starts_on) <= today() && str(selected.ends_on) >= today() && <form className="feature-form" data-dirty onSubmit={event => {
        event.preventDefault(); const form = event.currentTarget; const values = formValues(event)
        void perform(async () => { await window.bishop.request('warranties:claim', { ...values, id: selected.id, createJob: values.createJob === 'on' })
          form.reset(); await refreshSelected(Number(selected.id)) })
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

const priceKinds = [
  { id: 'products', label: 'Product Prices' },
  { id: 'spareParts', label: 'Spare Part Prices' },
  { id: 'services', label: 'Repair Service Prices' }
] as const
type PriceKind = typeof priceKinds[number]['id']
const priceChangeText = (row: PricePreviewRow) => {
  const format = (values: Row) => Object.entries(values)
    .filter(([key]) => key.endsWith('_minor'))
    .map(([key, value]) => `${key.replace('_minor', '').replace(/^\w/, letter => letter.toUpperCase())}: ${money(Number(value) / 100)}`)
    .join(' · ') || '—'
  return <>{format(row.old)}<br /><strong>{format(row.next)}</strong></>
}

export function PricesPage({ role }: { role: Role }) {
  const [kind, setKind] = useState<PriceKind>('products')
  const [products, setProducts] = useState<Product[]>([])
  const [services, setServices] = useState<RepairService[]>([])
  const [batches, setBatches] = useState<PriceBatch[]>([])
  const [history, setHistory] = useState<Row[]>([])
  const [preview, setPreview] = useState<(PriceBatch & { rows: PricePreviewRow[] }) | null>(null)
  const [notice, setNotice] = useState('')
  const [editingService, setEditingService] = useState<RepairService | 'new' | null>(null)
  const { error, busy, perform } = useWork()
  const refresh = useCallback(async () => {
    const [productRows, serviceRows, batchRows, historyRows] = await Promise.all([
      window.bishop.listProducts({ search: '', category: '' }),
      window.bishop.request<RepairService[]>('prices:services'),
      window.bishop.request<PriceBatch[]>('prices:importBatches'),
      window.bishop.request<Row[]>('prices:history', {})
    ])
    setProducts(productRows); setServices(serviceRows); setBatches(batchRows); setHistory(historyRows)
  }, [])
  useEffect(() => { if (manager(role)) void perform(refresh) }, [perform, refresh, role])
  if (!manager(role)) return <><Heading title="Price Management" description="Product, spare-part and repair service prices." />
    <Empty title="Manager access required" detail="Only owners and admins can view or change price lists." /></>
  const visibleProducts = kind === 'spareParts'
    ? products.filter(product => ['Computer', 'Mobile'].includes(product.category))
    : products
  const doExport = (template: boolean) => void perform(async () => {
    const done = await window.bishop.request<boolean>('prices:export', { kind, template })
    setNotice(done ? (template ? 'Template saved' : 'Price list exported') : 'Export cancelled')
  })
  const doPreview = () => void perform(async () => {
    setNotice('')
    const result = await window.bishop.request<{ batchId: number; kind: PriceKind; summary: Row; rows: PricePreviewRow[] }>('prices:importPreview', { kind })
    if (!result) return
    setPreview({ id: result.batchId, kind: result.kind, source_name: str(result.summary.fileName), status: 'Preview', created_at: '', summary: result.summary, rows: result.rows })
    await refresh()
  })
  const doApply = () => void perform(async () => {
    if (!preview) return
    if (!window.confirm('Apply the validated price changes in this preview? Current prices will be replaced for the ready rows.')) return
    const result = await window.bishop.request<{ updated: number; created: number; failed: number; failures: string[] }>('prices:importApply', { id: preview.id })
    setNotice(`Import applied — ${result.updated} updated, ${result.created} created, ${result.failed} failed` +
      (result.failures.length ? '. ' + result.failures.join(' · ') : ''))
    setPreview(null)
    await refresh()
  })
  const openBatch = (id: number) => void perform(async () => {
    const batch = await window.bishop.request<PriceBatch>('prices:importBatch', { id })
    setPreview({ ...batch, rows: batch.rows || [] })
  })
  return <><Heading title="Price Management" description="Export, validate and safely update product, spare-part and repair service prices." />
    <InlineError message={error} />{notice && <p role="status">{notice}</p>}
    <div className="page-tools"><div className="segmented" aria-label="Price list">{priceKinds.map(item =>
      <button key={item.id} aria-pressed={kind === item.id} onClick={() => { setKind(item.id); setPreview(null) }}>{item.label}</button>)}</div></div>
    <section className="panel feature-panel">
      <div className="panel-heading"><div><h2>{priceKinds.find(item => item.id === kind)?.label}</h2>
        <p>Imports always show a preview with old vs new prices before anything changes.</p></div>
        <div className="actions">
          <button className="button secondary" disabled={busy} onClick={() => doExport(false)}><FileSpreadsheet size={15} /> Export XLSX</button>
          <button className="button secondary" disabled={busy} onClick={() => doExport(true)}>Download template</button>
          <button className="button primary" disabled={busy} onClick={doPreview}><FileSpreadsheet size={15} /> Import spreadsheet</button>
        </div></div>
      {kind === 'services' ? <><div className="actions"><button className="button primary" disabled={busy} onClick={() => setEditingService('new')}><Plus size={15} /> Add repair service</button></div>
        <Table rows={services} empty="No repair services yet — add your first service or import a spreadsheet" columns={[
          { label: 'Code', cell: service => str(service.code) }, { label: 'Service', cell: service => str(service.name) },
          { label: 'Category', cell: service => str(service.category) },
          { label: 'Standard price', cell: service => money(Number(service.standard_price_minor) / 100) },
          { label: 'Min – Max', cell: service => money(Number(service.min_price_minor) / 100) + ' – ' + (Number(service.max_price_minor) ? money(Number(service.max_price_minor) / 100) : '—') },
          { label: 'Duration', cell: service => Number(service.duration_minutes) ? service.duration_minutes + ' min' : '—' },
          { label: 'Active', cell: service => <Badge status={service.active ? 'Active' : 'Inactive'} /> },
          { label: 'Edit', cell: service => <button className="button secondary" onClick={() => setEditingService(service as RepairService)}>Edit</button> }]} /></>
      : <Table rows={visibleProducts} empty="No products in this price list" columns={[
          { label: 'Product ID', cell: product => str(product.id) }, { label: 'SKU', cell: product => str(product.sku) },
          { label: 'Name', cell: product => str(product.name) },
          ...(kind === 'products' ? [{ label: 'Buying price', cell: (product: Product) => money(Number(product.buying_price || 0)) }] : []),
          { label: 'Selling price', cell: product => money(Number(product.selling_price)) },
          ...(kind === 'products' ? [{ label: 'Wholesale price', cell: (product: Product) => product.wholesale_price ? money(Number(product.wholesale_price)) : '—' }] : [])]} />}
    </section>
    {preview && <section className="panel feature-panel">
      <div className="panel-heading"><div><h2>Import preview — batch #{preview.id}</h2>
        <p>{str(preview.source_name)} · {Number(preview.summary.ready || 0)} ready · {Number(preview.summary.errors || 0)} errors · {Number(preview.summary.unchanged || 0)} unchanged · {Number(preview.summary.creates || 0)} to create</p></div>
        {preview.status !== 'Applied' && <div className="actions">
          <button className="button secondary" onClick={() => setPreview(null)}>Discard preview</button>
          <button className="button primary" disabled={busy || !Number(preview.summary.ready || 0)} onClick={doApply}>Confirm & apply prices</button></div>}</div>
      <Table rows={preview.rows || []} empty="No rows in this import" columns={[
        { label: 'Row', cell: row => str(row.rowNo ?? row.row_no) }, { label: 'Key', cell: row => str(row.entityKey ?? row.entity_key) },
        { label: 'Item', cell: row => str(row.label) }, { label: 'Action', cell: row => <Badge status={str(row.action)} /> },
        { label: 'Status', cell: row => <Badge status={str(row.status)} /> },
        { label: 'Old → New price', cell: row => priceChangeText(row as PricePreviewRow) },
        { label: 'Errors', cell: row => Array.isArray(row.errors) && row.errors.length ? (row.errors as string[]).join(' · ') : '—' }]} />
    </section>}
    <section className="feature-stack">
      <div className="panel feature-panel"><h2>Import history</h2>
        <Table rows={batches} empty="No imports yet" columns={[
          { label: 'Batch', cell: batch => '#' + str(batch.id) }, { label: 'List', cell: batch => str(batch.kind) },
          { label: 'File', cell: batch => str(batch.source_name) }, { label: 'Status', cell: batch => <Badge status={str(batch.status)} /> },
          { label: 'By', cell: batch => str(batch.user) }, { label: 'Created', cell: batch => dateTime(batch.created_at) },
          { label: 'Result', cell: batch => { const result = batch.summary?.result as Row | undefined
            return result ? `${result.updated} updated · ${result.created} created · ${result.failed} failed` : 'Preview only' } },
          { label: 'View', cell: batch => <button className="button secondary" onClick={() => openBatch(Number(batch.id))}>Details</button> }]} />
      </div>
      <div className="panel feature-panel"><h2>Price change history</h2>
        <Table rows={history} empty="No price changes recorded yet" columns={[
          { label: 'Time', cell: row => dateTime(row.created_at) }, { label: 'Item', cell: row => str(row.entity_type) + ' · ' + str(row.entity_label) },
          { label: 'Field', cell: row => str(row.field) },
          { label: 'Old price', cell: row => row.old_minor == null ? '—' : money(Number(row.old_minor) / 100) },
          { label: 'New price', cell: row => row.new_minor == null ? '—' : money(Number(row.new_minor) / 100) },
          { label: 'Source', cell: row => str(row.details) }, { label: 'By', cell: row => str(row.user) }]} />
      </div>
    </section>
    {editingService && <ServiceEditor service={editingService === 'new' ? undefined : editingService} onClose={() => setEditingService(null)}
      onSaved={() => { setEditingService(null); void perform(refresh) }} />}
  </>
}
function strictNumber(value: unknown) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0 }

function ServiceEditor({ service, onClose, onSaved }: { service?: RepairService; onClose: () => void; onSaved: () => void }) {
  const { busy, error, perform } = useWork()
  return <Modal title={service ? 'Edit repair service' : 'Add repair service'} onClose={onClose}>
    <form className="feature-form" data-dirty onSubmit={event => {
      event.preventDefault(); const values = formValues(event)
      void perform(async () => { await window.bishop.request('prices:serviceSave',
        { ...values, id: service?.id, standardPrice: strictNumber(values.standardPrice), minPrice: strictNumber(values.minPrice),
          maxPrice: strictNumber(values.maxPrice), durationMinutes: strictNumber(values.durationMinutes), active: values.active === 'on' }); onSaved() })
    }}>
      <div className="form-grid">
        <Field label="Service code" name="code" required defaultValue={service?.code} />
        <Field label="Service name" name="name" required defaultValue={service?.name} />
        <Field label="Category" name="category" defaultValue={service?.category || 'General'} />
        <Field label="Standard price (Rs.)" name="standardPrice" type="number" min="0" step=".01" required defaultValue={service ? service.standard_price_minor / 100 : 0} />
        <Field label="Minimum price (Rs.)" name="minPrice" type="number" min="0" step=".01" defaultValue={service ? service.min_price_minor / 100 : 0} />
        <Field label="Maximum price (Rs.)" name="maxPrice" type="number" min="0" step=".01" defaultValue={service ? service.max_price_minor / 100 : 0} />
        <Field label="Duration (minutes)" name="durationMinutes" type="number" min="0" defaultValue={service?.duration_minutes || 0} />
        <label className="checkbox-field"><input type="checkbox" name="active" defaultChecked={service ? Boolean(service.active) : true} /> Active</label>
        <TextArea label="Notes" name="notes" value={service?.notes} />
      </div>
      <InlineError message={error} /><Save busy={busy}>Save service</Save>
    </form>
  </Modal>
}

export function HardwarePage({ role }: { role: Role }) {
  const [values, setValues] = useState<HardwareSettings>({})
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  const [displayStatus, setDisplayStatus] = useState<{ open: boolean; mode: string; lastUpdatedAt: string | null } | null>(null)
  const [notice, setNotice] = useState('')
  const { error, busy, perform } = useWork()
  const refresh = useCallback(async () => {
    const [hardwareRows, printerRows, displayRows, status] = await Promise.all([
      window.bishop.request<HardwareSettings>('hardware:get'),
      window.bishop.request<PrinterInfo[]>('printers:list'),
      window.bishop.request<DisplayInfo[]>('displays:list'),
      window.bishop.request<{ open: boolean; mode: string; lastUpdatedAt: string | null }>('customerDisplay:status')
    ])
    setValues(hardwareRows); setPrinters(printerRows); setDisplays(displayRows); setDisplayStatus(status)
  }, [])
  useEffect(() => { void perform(refresh) }, [perform, refresh])
  if (!manager(role)) return <><Heading title="Hardware Settings" description="Barcode scanner, thermal printer and customer display." />
    <Empty title="Manager access required" detail="Only owners and admins can change hardware settings." /></>
  const setValue = (key: keyof HardwareSettings, value: string) => setValues(current => ({ ...current, [key]: value }))
  const save = () => void perform(async () => {
    const saved = await window.bishop.request<HardwareSettings>('hardware:set', { values })
    setValues(saved); setNotice('Hardware settings saved')
    setDisplayStatus(await window.bishop.request('customerDisplay:status'))
  })
  const testPrint = () => void perform(async () => {
    const printed = await window.bishop.request('documents:output', { kind: 'test-receipt', mode: 'thermal', silentPrint: true })
    if (!printed) throw new Error('The test receipt did not print — check the thermal printer is switched on, connected and selected in Hardware Settings, then try again')
    setNotice('Test receipt sent to the printer')
  })
  const toggleDisplayWindow = (open: boolean) => void perform(async () => {
    await window.bishop.request(open ? 'customerDisplay:open' : 'customerDisplay:close')
    setDisplayStatus(await window.bishop.request('customerDisplay:status'))
    setNotice(open ? 'Customer display opened' : 'Customer display closed')
  })
  const selectedPrinterFound = !values.thermalPrinter || printers.some(printer => printer.name === values.thermalPrinter)
  const toggle = (label: string, key: keyof HardwareSettings, defaultOn = false) =>
    <label className="checkbox-field"><input type="checkbox" checked={values[key] ? values[key] === '1' : defaultOn}
      onChange={event => setValue(key, event.target.checked ? '1' : '0')} /> {label}</label>
  return <><Heading title="Hardware Settings" description="Barcode scanner, thermal receipt printer and the customer-facing second monitor." />
    <InlineError message={error} />{notice && <p role="status">{notice}</p>}
    <section className="feature-stack">
      <div className="panel feature-panel"><div className="panel-heading"><div><h2><ScanBarcode size={18} /> Barcode scanner</h2>
        <p>USB keyboard-wedge (HID) scanners are detected automatically on the POS screen — rapid scan bursts ending with Enter add the product and increase quantity on repeat scans. No need to click the search box first.</p></div>
        <Badge status={values.scannerEnabled === '0' ? 'Disabled' : 'Ready'} /></div>
        {toggle('Scanner auto-scan enabled', 'scannerEnabled', true)}
        <p className="muted">Unknown barcodes show a notice on the POS with a one-tap “Register this product” option. Last scan is processed on the POS screen only.</p></div>
      <div className="panel feature-panel"><div className="panel-heading"><div><h2><Printer size={18} /> Thermal receipt printer</h2>
        <p>Windows printer driver printing (ESC/POS compatible). Choose the receipt printer once — silent auto-print sends receipts straight to it.</p></div>
        <Badge status={selectedPrinterFound ? (values.thermalPrinter ? 'Connected' : 'System default') : 'Not found'} /></div>
        <div className="form-grid">
          <Select label="Receipt printer" name="thermalPrinter" value={values.thermalPrinter || ''}
            onChange={value => setValue('thermalPrinter', value)}
            options={[{ value: '', label: printers.length ? 'System default printer' : 'No printers detected' },
              ...printers.map(printer => ({ value: printer.name, label: printer.displayName + (printer.isDefault ? ' (default)' : '') }))]} />
          <Select label="Paper width" name="receiptSize" value={values.receiptSize === '58mm' ? '58mm' : '80mm'}
            onChange={value => setValue('receiptSize', value)} options={['58mm', '80mm']} />
        </div>
        {toggle('Print receipt automatically after each completed sale', 'autoPrintReceipt')}
        <div className="actions" style={{ marginTop: 10 }}><button className="button secondary" disabled={busy} onClick={testPrint}><Printer size={15} /> Test print</button></div>
        <p className="muted">A disconnected printer never fails a saved sale — the receipt can be reprinted from the invoice at any time.</p></div>
      <div className="panel feature-panel"><div className="panel-heading"><div><h2><MonitorSmartphone size={18} /> Customer display (second monitor)</h2>
        <p>Welcome screen when idle, live checkout while scanning, and a payment-success screen after each sale. Only customer-safe totals are shown — never costs, stock or profit.</p></div>
        <Badge status={displayStatus?.open ? 'Open' : 'Closed'} /></div>
        <div className="form-grid">
          <Select label="Customer display monitor" name="customerDisplayId" value={values.customerDisplayId || ''}
            onChange={value => setValue('customerDisplayId', value)}
            options={[{ value: '', label: displays.length > 1 ? 'Automatic (second monitor)' : 'Primary monitor (only one detected)' },
              ...displays.map(display => ({ value: display.id, label: `${display.label} — ${display.width}×${display.height}${display.isPrimary ? ' (cashier)' : ''}` }))]} />
        </div>
        {toggle('Enable customer display', 'customerDisplayEnabled')}
        {toggle('Fullscreen on the customer monitor', 'customerDisplayFullscreen')}
        <div className="actions" style={{ marginTop: 10 }}>
          <button className="button primary" disabled={busy} onClick={() => toggleDisplayWindow(true)}>Open customer display</button>
          <button className="button secondary" disabled={busy || !displayStatus?.open} onClick={() => toggleDisplayWindow(false)}>Close</button>
        </div>
        <h3 style={{ marginTop: 18 }}>Display preview (sample checkout)</h3>
        <div className="hardware-preview"><CustomerDisplay preview /></div></div>
      <div className="panel feature-panel"><h2>Hardware diagnostics</h2>
        <dl className="details-grid">
          <div><dt>Barcode scanner</dt><dd>{values.scannerEnabled === '0' ? 'Auto-scan disabled in settings' : 'Keyboard-wedge listening on POS screen'}</dd></div>
          <div><dt>Printers detected</dt><dd>{printers.length ? printers.map(printer => printer.displayName).join(', ') : 'None detected — check USB/network connection'}</dd></div>
          <div><dt>Selected receipt printer</dt><dd>{values.thermalPrinter ? (selectedPrinterFound ? values.thermalPrinter : values.thermalPrinter + ' (not found — reconnect it)') : 'System default'}</dd></div>
          <div><dt>Paper width</dt><dd>{values.receiptSize === '58mm' ? '58mm' : '80mm'}</dd></div>
          <div><dt>Monitors detected</dt><dd>{displays.length || 'Unknown in this environment'}</dd></div>
          <div><dt>Customer display window</dt><dd>{displayStatus?.open ? 'Open' : 'Closed'} · Mode: {displayStatus?.mode || 'welcome'}{displayStatus?.lastUpdatedAt ? ' · Last sync ' + dateTime(displayStatus.lastUpdatedAt) : ''}</dd></div>
        </dl>
        <div className="actions"><button className="button secondary" disabled={busy} onClick={() => void perform(refresh)}>Refresh diagnostics</button>
          <button className="button primary" disabled={busy} onClick={save}><Check size={15} /> Save hardware settings</button></div>
      </div>
    </section>
  </>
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
