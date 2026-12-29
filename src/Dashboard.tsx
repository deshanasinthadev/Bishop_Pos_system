import { lazy, Suspense } from 'react'
import { ArrowUpRight, Boxes, CircleDollarSign, CreditCard, FileText, PackagePlus, ReceiptText, ShieldCheck, ShoppingCart, TrendingUp, Wallet, Wrench } from 'lucide-react'
import type { Role, Summary } from './types'
import { Badge, Empty, Heading, Skeleton } from './ui'
import { dateTime, manager, money } from './ui-helpers'

const RevenueChart = lazy(() => import('./SalesChart'))

export default function Dashboard({ summary, role, from, to, setFrom, setTo, onAction, onInvoice, onRepair }: {
  summary: Summary | null; role: Role; from: string; to: string; setFrom: (value: string) => void; setTo: (value: string) => void
  onAction: (value: string) => void; onInvoice: (id: number) => void; onRepair: (id: number) => void
}) {
  const actions = [
    { label: 'New Sale', key: 'pos', icon: ShoppingCart, show: role !== 'technician' },
    { label: 'New Repair', key: 'repair', icon: Wrench, show: role !== 'cashier' },
    { label: 'Add Product', key: 'product', icon: PackagePlus, show: manager(role) },
    { label: 'Add Expense', key: 'expense', icon: ReceiptText, show: manager(role) },
    { label: 'Create Quotation', key: 'quote', icon: FileText, show: true }
  ].filter(action => action.show)
  const tiles = summary ? [
    { label: 'Revenue today', value: summary.todayRevenue, icon: CircleDollarSign, monetary: true, tone: 'blue' },
    { label: 'Gross profit today', value: summary.grossProfit, icon: TrendingUp, monetary: true, tone: 'green' },
    { label: 'Expenses today', value: summary.expenses, icon: ReceiptText, monetary: true, tone: 'amber' },
    { label: 'Operating profit today', value: summary.operatingProfit, icon: Wallet, monetary: true, tone: 'green' },
    { label: 'Revenue this month', value: summary.monthlyRevenue, icon: TrendingUp, monetary: true, tone: 'blue' },
    { label: 'Active repair jobs', value: summary.active, icon: Wrench, monetary: false, tone: 'blue' },
    { label: 'Outstanding payments', value: summary.pending, icon: CreditCard, monetary: true, tone: 'amber' },
    { label: 'Low or out of stock', value: summary.low_stock + summary.out_of_stock, icon: Boxes, monetary: false, tone: 'amber' }
  ].filter(tile => tile.value !== null) : []
  const highestDemand = Math.max(1, ...summary?.bestSellers.map(item => item.units) || [])
  const repairCount = summary?.repairStatuses.reduce((sum, item) => sum+item.count,0) || 1
  return <>
    <Heading title="Dashboard" description="Sales, service and inventory at a glance." action={<div className="date-filter">
      <input type="date" aria-label="Chart start date" value={from} onChange={event => { if (event.target.value) setFrom(event.target.value) }} />
      <span>to</span><input type="date" aria-label="Chart end date" min={from} value={to} onChange={event => { if (event.target.value) setTo(event.target.value) }} />
    </div>} />
    <div className="quick-actions" aria-label="Quick actions">{actions.map((action, index) => <button key={action.key}
      onClick={() => onAction(action.key)} className={`button ${index === 0 ? 'primary' : 'secondary'}`}><action.icon size={16} />{action.label}</button>)}</div>
    {!summary ? <Skeleton /> : <>
      <div className="metric-grid">{tiles.map(tile => <article className="metric-card" key={tile.label}><div className={`metric-icon ${tile.tone}`}><tile.icon size={19} /></div>
        <span className="metric-label">{tile.label}</span><strong className="metric-value">{tile.monetary ? money(tile.value) : tile.value}</strong></article>)}</div>
      <div className="dashboard-grid">
        {role !== 'technician' && <section className="panel chart-panel"><header className="panel-heading"><div><h2>Revenue overview</h2><p>{manager(role) ? 'Daily revenue and operating expenses' : 'Daily recognized revenue'}</p></div>
          <div className="chart-legend"><i /> Revenue{manager(role) && <><i className="expense-dot" /> Expenses</>}</div></header>
          <Suspense fallback={<Skeleton />}><RevenueChart data={summary.series} /></Suspense></section>}
        {role !== 'cashier' && <section className="panel stock-panel"><header className="panel-heading"><div><h2>Repair status</h2><p>Jobs by current stage</p></div></header>
          <div className="bar-list">{summary.repairStatuses.map(item => <div key={item.status}><span>{item.status}</span><strong>{item.count}</strong>
            <div className="bar-track"><i style={{ width: (100*item.count/repairCount) + '%' }} /></div></div>)}</div>
          {!summary.repairStatuses.length && <Empty title="No repair jobs yet" />}</section>}
        {role !== 'technician' && <section className="panel stock-panel"><header className="panel-heading"><div><h2>Best-selling products</h2><p>Units sold in the selected period</p></div></header>
          <div className="bar-list">{summary.bestSellers.map(item => <div key={item.id}><span>{item.name}</span><strong>{item.units}</strong>
            <div className="bar-track"><i style={{ width: (100*item.units/highestDemand) + '%' }} /></div></div>)}</div>
          {!summary.bestSellers.length && <Empty title="No product sales in this period" />}</section>}
        <section className="panel stock-panel"><header className="panel-heading"><div><h2>Stock to review</h2><p>Available stock below the configured threshold</p></div></header>
          <div className="dashboard-list">{summary.low.map(item => <div key={item.id}><span><strong>{item.name}</strong><small>{item.category} · minimum {item.min_quantity}</small></span><Badge status={item.quantity ? item.quantity + ' · Low stock' : 'Out of stock'} /></div>)}</div>
          {!summary.low.length && <Empty title="Stock levels look good" />}</section>
      </div>
      <div className="dashboard-grid">
        {role !== 'technician' && <section className="panel stock-panel"><header className="panel-heading"><h2>Recent transactions</h2></header>
          <div className="dashboard-list">{summary.recent.map(sale => <button key={sale.id} onClick={() => onInvoice(sale.id)}><span><strong>{sale.invoice_no}</strong>
            <small>{sale.customer || 'Walk-in'} · {dateTime(sale.created_at)}</small></span><strong>{money(sale.total)}</strong><ArrowUpRight size={15} /></button>)}</div>
          {!summary.recent.length && <Empty title="No sales transactions yet" />}</section>}
        {role !== 'cashier' && <section className="panel stock-panel"><header className="panel-heading"><h2>Recent repairs</h2></header>
          <div className="dashboard-list">{summary.recentRepairs.map(job => <button key={job.id} onClick={() => onRepair(job.id)}><span><strong>{job.job_no}</strong>
            <small>{job.customer || 'Walk-in'} · {job.device_type}</small></span><Badge status={job.status} /></button>)}</div>
          {!summary.recentRepairs.length && <Empty title="No recent repairs" />}</section>}
        {role !== 'cashier' && <section className="panel stock-panel"><header className="panel-heading"><h2>Ready for collection</h2></header>
          <div className="dashboard-list">{summary.ready.map(job => <button key={job.id} onClick={() => onRepair(job.id)}><span><strong>{job.job_no}</strong><small>{job.customer || 'Walk-in'} · {job.phone || job.device_type}</small></span><ArrowUpRight size={16} /></button>)}</div>
          {!summary.ready.length && <Empty title="No devices waiting for collection" />}</section>}
        {manager(role) && <section className="panel stock-panel"><header className="panel-heading"><h2>Pending payments</h2></header>
          <div className="dashboard-list">{summary.owing.map(item => <button key={item.kind+item.id} onClick={() => item.kind === 'Sale' ? onInvoice(item.id) : onRepair(item.id)}>
            <span><strong>{item.customer || 'Walk-in'}</strong><small>{item.invoice_no}</small></span><strong>{money(item.balance)}</strong></button>)}</div>
          {!summary.owing.length && <Empty title="No outstanding payments" />}</section>}
        <section className="panel stock-panel warranty-alert-panel"><header className="panel-heading"><div><h2><ShieldCheck size={16} /> Warranty alerts</h2>
          <p>Coverage needing attention</p></div><button className="text-button" onClick={() => onAction('warranties')}>Open warranties <ArrowUpRight size={14} /></button></header>
          <div className="detail-totals dashboard-warranty-totals">
            <span>Active <strong>{summary.warranties?.active ?? 0}</strong></span><span>Expiring 30d <strong>{summary.warranties?.expiringSoon ?? 0}</strong></span>
            <span>Expired <strong>{summary.warranties?.expired ?? 0}</strong></span><span>Under service <strong>{summary.warranties?.underService ?? 0}</strong></span>
            <span>Claims <strong>{summary.warranties?.claims ?? 0}</strong></span></div>
          <div className="dashboard-list">{(summary.expiringWarranties || []).map(item => <button key={String(item.id)} onClick={() => onAction('warranties')}>
            <span><strong>{String(item.warranty_code || ('WAR-' + String(item.id)))}</strong><small>{[item.customer, item.description || item.product, item.serial_number].filter(Boolean).join(' · ')}</small></span>
            <Badge status={String(item.ends_on || 'Expiring')} /></button>)}</div>
          {!(summary.expiringWarranties || []).length && <Empty title="No warranties expiring in the next 30 days" />}
          {!!summary.recentWarrantyClaims?.length && <><h3>Recent claims</h3><div className="dashboard-list">{summary.recentWarrantyClaims.map(item => <div key={String(item.id)}>
            <span><strong>{String(item.warranty_code || '')} · {String(item.status || 'Open')}</strong><small>{String(item.notes || item.customer || '')}</small></span>
            <Badge status={String(item.repair_status || item.job_no || 'Claim')} /></div>)}</div></>}
        </section>
      </div>
    </>}
  </>
}
