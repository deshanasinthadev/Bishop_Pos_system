import { useEffect, useState } from 'react'
import { CheckCircle2, CreditCard, ShoppingBag, Wrench, Cpu, Smartphone, Package } from 'lucide-react'
import bishopLogo from './assets/bishop-logo.png'
import type { CustomerDisplayState } from './types'
import { money } from './ui-helpers'

const DEFAULT_STATE: CustomerDisplayState = {
  mode: 'welcome',
  branding: { name: 'Bishop Technologies', tagline: 'Laptop Repairs | Computer Services | Mobile Repairs', phone: '072 748 4211' },
  items: [], subtotal: 0, discount: 0, serviceCharge: 0, total: 0,
  paymentMethod: '', paidAmount: 0, change: 0, invoiceNo: ''
}

const SAMPLE_STATE: CustomerDisplayState = {
  mode: 'checkout',
  branding: DEFAULT_STATE.branding,
  items: [
    { name: 'Laptop Battery — HP Victus', quantity: 1, unitPrice: 18500 },
    { name: 'USB-C Fast Charger 65W', quantity: 2, unitPrice: 3500 }
  ],
  subtotal: 25500, discount: 500, serviceCharge: 0, total: 25000,
  paymentMethod: 'Cash', paidAmount: 0, change: 0, invoiceNo: ''
}

const services = [
  { icon: Wrench, label: 'Laptop & Desktop Repairs' },
  { icon: Smartphone, label: 'Mobile Phone Repairs' },
  { icon: Cpu, label: 'Computer Sales & Upgrades' },
  { icon: Package, label: 'Accessories & Spare Parts' }
]

function useClock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 20000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

export function CustomerDisplay({ preview = false }: { preview?: boolean }) {
  const [state, setState] = useState<CustomerDisplayState>(preview ? SAMPLE_STATE : DEFAULT_STATE)
  const now = useClock()
  useEffect(() => {
    if (preview) return
    let alive = true
    window.bishop?.request<CustomerDisplayState>('customerDisplay:state')
      ?.then(value => { if (alive && value) setState(value) }).catch(() => {})
    const unsubscribe = window.bishop?.onCustomerDisplay?.(value => { if (value) setState(value) })
    return () => { alive = false; unsubscribe?.() }
  }, [preview])
  const { branding } = state
  const itemCount = state.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  return <div className="customer-display" role="status" aria-label="Customer display">
    <header className="cd-header">
      <div className="cd-brand"><span className="cd-logo"><img src={bishopLogo} alt="Bishop Technologies logo" /></span>
        <div><strong>{branding.name || 'Bishop Technologies'}</strong><small>{branding.tagline}</small></div></div>
      <div className="cd-clock"><strong>{now.toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit' })}</strong>
        <small>{now.toLocaleDateString('en-LK', { weekday: 'long', day: 'numeric', month: 'long' })}</small></div>
    </header>
    {state.mode === 'welcome' && <main className="cd-welcome">
      <p className="cd-eyebrow">Welcome</p>
      <h1>Thank you for visiting<br />{branding.name || 'Bishop Technologies'}</h1>
      <p className="cd-sub">Professional repairs, genuine parts and honest prices — since day one.</p>
      <div className="cd-services">{services.map(service => <span key={service.label}><service.icon size={20} />{service.label}</span>)}</div>
      <div className="cd-promo"><strong>Free diagnosis</strong><span>on every repair booked in-store today</span></div>
    </main>}
    {state.mode === 'checkout' && <main className="cd-checkout">
      <p className="cd-eyebrow">Checkout</p>
      <ul className="cd-items">
        {state.items.map((item, index) => <li key={index}>
          <span className="cd-item-name">{item.name}<small>{item.quantity} × {money(item.unitPrice)}</small></span>
          <strong>{money(item.quantity * item.unitPrice)}</strong></li>)}
        {!state.items.length && <li><span className="cd-item-name">Service charge</span><strong>{money(state.serviceCharge)}</strong></li>}
      </ul>
      <dl className="cd-totals">
        <div><dt>Subtotal</dt><dd>{money(state.subtotal)}</dd></div>
        {state.discount > 0 && <div><dt>Discount</dt><dd>− {money(state.discount)}</dd></div>}
        {state.serviceCharge > 0 && <div><dt>Service charge</dt><dd>{money(state.serviceCharge)}</dd></div>}
        <div><dt>Items</dt><dd>{itemCount}</dd></div>
        {state.paymentMethod && <div><dt>Payment</dt><dd>{state.paymentMethod}</dd></div>}
        {state.paidAmount > 0 && <div><dt>Amount tendered</dt><dd>{money(state.paidAmount)}</dd></div>}
      </dl>
      <div className="cd-total"><span>Total amount</span><strong>{money(state.total)}</strong></div>
    </main>}
    {state.mode === 'complete' && <main className="cd-complete">
      <CheckCircle2 size={92} className="cd-success-icon" />
      <h1>Payment Successful</h1>
      <p className="cd-sub">Thank you for shopping with {branding.name || 'Bishop Technologies'}.</p>
      <dl className="cd-totals cd-complete-totals">
        {state.invoiceNo && <div><dt>Invoice</dt><dd>{state.invoiceNo}</dd></div>}
        <div><dt>Total paid</dt><dd>{money(state.paidAmount || state.total)}</dd></div>
        {state.change > 0 && <div className="cd-change"><dt>Your change</dt><dd>{money(state.change)}</dd></div>}
      </dl>
    </main>}
    <footer className="cd-footer">
      <span><ShoppingBag size={16} /> Genuine products · warranty on eligible items</span>
      <span><CreditCard size={16} /> Cash · Card · Bank transfer{branding.phone ? ' · ' + branding.phone : ''}</span>
    </footer>
  </div>
}
