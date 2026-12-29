import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import {
  Activity, Archive, ArrowDownToLine, ArrowLeftRight, BarChart3, Boxes,
  Barcode, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDollarSign, ClipboardCheck, ClipboardList,
  CreditCard, Database, FileClock, FileSpreadsheet, FileText, HardDrive, LayoutDashboard, LockKeyhole, LogOut,
  Menu, Monitor, MonitorSmartphone, Package, Plus, Search, Settings, ShieldCheck, ShoppingBag, BriefcaseBusiness,
  ShoppingCart, Smartphone, Tags, Truck, Users, Wrench, X, Zap
} from 'lucide-react'
import type { AccountSecurity, AuthStatus, Customer, CustomerDisplayState, CustomerProfile, FeaturePage, HardwareSettings, Product, Repair, Role, Sale, SearchHit, SignInChallenge, Summary, User } from './types'
import { AuthScreen } from './Auth'
import { AccountSettings, VerifyPassword, type AccountMode } from './AccountSecurity'
import { ActivityPage, Assistant, BackupPage, CashRegisterPage, CustomerProfileDialog, HardwarePage, InvoiceDialog, PricesPage, QuotesPage, RestockPage, SearchDialog, WarrantiesPage } from './Business'
import { DiagnosticsPage, RepairBoard, RepairWorkspace } from './Service'
import { devices, methods, photoCategories, priorities, repairCategories, repairStatuses } from './repair-options'
import { Badge, Field, InlineError, Modal, Output, Save, Select, Table } from './ui'
import { dateTime, formValues, manager, messageOf, money, readPhoto, today, useWork } from './ui-helpers'
import Dashboard from './Dashboard'
import bishopLogo from './assets/bishop-logo.png'

type PageId = 'dashboard' | 'pos' | 'sales' | 'computer' | 'mobile' | 'other' | 'purchases' | 'repairs' | 'customers' | 'suppliers' | 'credits' | 'expenses' | 'reports' | 'staff' | 'settings' | 'backup' | FeaturePage
type RecordValue = Record<string, unknown>
type CartLine = { product: Product; quantity: number; discount: number; unitPrice?: number; serialNumbers?: string[];
  warrantyMonths?: number; warrantyDays?: number; warrantyType?: string; warrantyTerms?: string }
type NavItem = { id: PageId; label: string; icon: typeof LayoutDashboard; roles?: Role[] }

const navigation: { heading: string; items: NavItem[] }[] = [
  { heading: 'Overview', items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }] },
  { heading: 'Sales', items: [{ id: 'pos', label: 'Point of Sale', icon: ShoppingCart, roles: ['owner','admin','cashier'] }, { id: 'sales', label: 'Sales History', icon: ClipboardList, roles: ['owner','admin','cashier'] }, { id: 'quotes', label: 'Quotations', icon: FileText }, { id: 'customers', label: 'Customers', icon: Users }] },
  { heading: 'Inventory', items: [{ id: 'computer', label: 'Computer Stock', icon: Monitor }, { id: 'mobile', label: 'Mobile Stock', icon: Smartphone }, { id: 'other', label: 'Other Stock', icon: Boxes }, { id: 'purchases', label: 'Purchases', icon: Truck, roles: ['owner','admin'] }, { id: 'suppliers', label: 'Suppliers', icon: BriefcaseBusiness, roles: ['owner','admin'] }, { id: 'restock', label: 'Restock Recommendations', icon: Zap, roles: ['owner','admin'] }] },
  { heading: 'Service Center', items: [{ id: 'repairs', label: 'Repair Jobs', icon: Wrench, roles: ['owner','admin','technician'] }, { id: 'diagnostics', label: 'Smart Diagnostics', icon: Activity, roles: ['owner','admin','technician'] }, { id: 'quality', label: 'Quality Control', icon: ClipboardCheck, roles: ['owner','admin','technician'] }, { id: 'warranties', label: 'Warranty Management', icon: ShieldCheck }] },
  { heading: 'Finance', items: [{ id: 'cash', label: 'Cash Register', icon: Database, roles: ['owner','admin','cashier'] }, { id: 'expenses', label: 'Expenses', icon: CircleDollarSign, roles: ['owner','admin'] }, { id: 'credits', label: 'Credit Payments', icon: CreditCard, roles: ['owner','admin'] }, { id: 'reports', label: 'Financial Reports', icon: BarChart3, roles: ['owner','admin'] }] },
  { heading: 'Management', items: [{ id: 'prices', label: 'Price Management', icon: Tags, roles: ['owner', 'admin'] }, { id: 'hardware', label: 'Hardware Settings', icon: MonitorSmartphone, roles: ['owner', 'admin'] }, { id: 'staff', label: 'Staff Management', icon: Users, roles: ['owner'] }, { id: 'activity', label: 'Activity Logs', icon: FileClock, roles: ['owner'] }, { id: 'backup', label: 'Backup & Restore', icon: HardDrive, roles: ['owner'] }, { id: 'settings', label: 'Settings', icon: Settings, roles: ['owner'] }] }
]

const asString = (value: unknown) => typeof value === 'string' ? value : ''
const input = (form: HTMLFormElement, name: string) => new FormData(form).get(name)?.toString() || ''

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authConfig, setAuthConfig] = useState<Pick<AuthStatus, 'needsSetup' | 'version' | 'schemaVersion' | 'dbColumnsAdded' | 'rememberAvailable' | 'emailAvailable' | 'pinLoginAvailable'>>({
    needsSetup: false, version: '', schemaVersion: 0, dbColumnsAdded: 0, rememberAvailable: false, emailAvailable: false, pinLoginAvailable: false
  })
  const [challenge, setChallenge] = useState<SignInChallenge | null>(null)
  const [booting, setBooting] = useState(true)
  const [page, setPage] = useState<PageId>('dashboard')
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('bishop-sidebar-collapsed') === 'true')
  const [closedGroups, setClosedGroups] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('bishop-sidebar-groups') || '[]') } catch { return [] }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<{ kind: string; item?: RecordValue } | null>(null)
  const pendingScanCode = useRef<string | null>(null)
  const [globalOpen, setGlobalOpen] = useState(false)
  const [invoiceId, setInvoiceId] = useState<number | null>(null)
  const [profileCustomer, setProfileCustomer] = useState<Customer | null>(null)
  const [repairId, setRepairId] = useState<number | null>(null)
  const [quoteStart, setQuoteStart] = useState<Repair | true | null>(null)
  const [accountMode, setAccountMode] = useState<AccountMode | null>(null)
  const [verifyPassword, setVerifyPassword] = useState(false)
  const [passwordVerification, setPasswordVerification] = useState(0)
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const requestInFlight = useRef(false)
  const authGeneration = useRef(0)
  const checkoutKey = useRef('')
  const noticeTimer = useRef<number>(0)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  const [repairs, setRepairs] = useState<Repair[]>([])
  const [suppliers, setSuppliers] = useState<RecordValue[]>([])
  const [purchases, setPurchases] = useState<RecordValue[]>([])
  const [credits, setCredits] = useState<RecordValue[]>([])
  const [staff, setStaff] = useState<RecordValue[]>([])
  const [expenses, setExpenses] = useState<RecordValue[]>([])
  const [report, setReport] = useState<Record<string, number>>({})
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [hardware, setHardware] = useState<HardwareSettings>({})
  const displayWelcomeTimer = useRef<number | undefined>(undefined)
  const displayHoldUntil = useRef(0)
  const cartBusyRef = useRef(false)
  const [dateFrom, setDateFrom] = useState(today())
  const [dateTo, setDateTo] = useState(today())
  const [cart, setCart] = useState<CartLine[]>([])
  const [customerId, setCustomerId] = useState('')
  const [invoiceDiscount, setInvoiceDiscount] = useState(0)
  const [serviceCharge, setServiceCharge] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [heldId, setHeldId] = useState<number | null>(null)

  const notify = (message: string) => {
    window.clearTimeout(noticeTimer.current)
    setNotice(message)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 4200)
  }
  const fail = (reason: unknown) => setError(messageOf(reason))

  useEffect(() => {
    window.bishop.authStatus().then(result => {
      setAuthConfig(result)
      setUser(result.user)
      setChallenge(result.challenge)
    }).catch(fail).finally(() => setBooting(false))
  }, [])

  const endSession = useCallback(() => {
    authGeneration.current++
    setUser(null); setPage('dashboard'); setSearch(''); setSummary(null); setCart([]); setCustomerId('')
    setChallenge(null); setError(''); setNotice(''); setVerifyPassword(false)
    setPaymentAmount(''); setInvoiceDiscount(0); setServiceCharge(0); setHeldId(null); setPaymentMethod('Cash')
    setDialog(null); setRepairId(null); setInvoiceId(null); setProfileCustomer(null); setGlobalOpen(false); setAccountMode(null); setQuoteStart(null)
    setProducts([]); setCustomers([]); setSales([]); setRepairs([]); setSuppliers([]); setPurchases([]); setCredits([])
    setStaff([]); setExpenses([]); setReport({}); setSettings({}); setSettingsDirty(false); checkoutKey.current = ''
  }, [])

  const showLock = useCallback((locked: SignInChallenge | null) => {
    if (!locked) { endSession(); return }
    authGeneration.current++
    setChallenge(locked)
    setAccountMode(null)
    setVerifyPassword(false)
  }, [endSession])

  useEffect(() => window.bishop.onLock(showLock), [showLock])
  useEffect(() => window.bishop.onPasswordRequired(() => setVerifyPassword(true)), [])

  useEffect(() => {
    if (!user || challenge) return
    let timestamp = 0
    const activity = () => {
      if (Date.now() - timestamp < 3_000) return
      timestamp = Date.now()
      void window.bishop.request<boolean>('auth:activity').catch(fail)
    }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const
    events.forEach(name => window.addEventListener(name, activity, { passive: true }))
    return () => events.forEach(name => window.removeEventListener(name, activity))
  }, [user, challenge])
  useEffect(() => { localStorage.setItem('bishop-sidebar-collapsed', String(collapsed)) }, [collapsed])
  useEffect(() => { localStorage.setItem('bishop-sidebar-groups', JSON.stringify(closedGroups)) }, [closedGroups])
  useEffect(() => {
    const beforeClose = (event: BeforeUnloadEvent) => {
      if (cart.length || serviceCharge > 0 || settingsDirty || document.querySelector('dialog[open][data-unsaved]')) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeClose)
    return () => window.removeEventListener('beforeunload', beforeClose)
  }, [cart.length, serviceCharge, settingsDirty])

  const refresh = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError('')
    try {
      if (page === 'dashboard') setSummary(await window.bishop.dashboard({ from: dateFrom, to: dateTo }))
      if (['computer', 'mobile', 'other', 'pos'].includes(page)) {
        const category = page === 'computer' ? 'Computer' : page === 'mobile' ? 'Mobile' : page === 'other' ? 'Other' : ''
        setProducts(await window.bishop.listProducts({ search, category }))
        if (page === 'pos') setCustomers(await window.bishop.listCustomers({ search: '' }))
      }
      if (page === 'customers') setCustomers(await window.bishop.listCustomers({ search }))
      if (page === 'sales') setSales(await window.bishop.listSales({ search, from: dateFrom, to: dateTo }))
      if (page === 'repairs' || page === 'quality') setRepairs(await window.bishop.listRepairs({ search }))
      if (page === 'suppliers') setSuppliers(await window.bishop.listSuppliers())
      if (page === 'purchases') {
        const [purchaseRows, supplierRows, productRows] = await Promise.all([
          window.bishop.listPurchases(), window.bishop.listSuppliers(), window.bishop.listProducts({ search: '', category: '' })
        ])
        setPurchases(purchaseRows)
        setSuppliers(supplierRows)
        setProducts(productRows)
      }
      if (page === 'credits') setCredits(await window.bishop.listCredits())
      if (page === 'staff') setStaff(await window.bishop.listUsers())
      if (page === 'expenses') setExpenses(await window.bishop.listExpenses())
      if (page === 'settings') setSettings(await window.bishop.getSettings())
      try { setHardware(await window.bishop.request<HardwareSettings>('hardware:get')) } catch { /* hardware settings are optional context */ }
      if (page === 'reports') setReport(await window.bishop.reportSummary({ from: dateFrom, to: dateTo }))
    } catch (reason) { fail(reason) }
    finally { setLoading(false) }
  }, [dateFrom, dateTo, page, search, user])

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh() }, search ? 140 : 0)
    return () => window.clearTimeout(timer)
  }, [refresh, search])

  const accessibleNavigation = useMemo(() => navigation.map(group => ({
    ...group, items: group.items.filter(item => !item.roles || item.roles.includes(user?.role || 'cashier'))
  })).filter(group => group.items.length), [user])

  const navigate = useCallback((next: PageId) => {
    if (!accessibleNavigation.some(group => group.items.some(item => item.id === next))) return
    if (page === 'settings' && settingsDirty && next !== page && !window.confirm('Discard unsaved settings?')) return
    if (next !== 'settings') setSettingsDirty(false)
    setPage(next); setSearch(''); setMobileOpen(false)
    if (next === 'sales') { setDateFrom(today().slice(0,7) + '-01'); setDateTo(today()) }
    if (next === 'dashboard') { setDateFrom(today()); setDateTo(today()) }
    window.scrollTo(0, 0)
  }, [accessibleNavigation, page, settingsDirty])

  const openRepairForm = useCallback(async (item?: Repair) => {
    try {
      setCustomers(await window.bishop.listCustomers({ search: '' }))
      setDialog({ kind: 'repair', item: item as unknown as RecordValue })
    } catch (reason) { fail(reason) }
  }, [])

  useEffect(() => {
    const handleKeys = (event: KeyboardEvent) => {
      if (!user || challenge || event.repeat || document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && key === 'k') { event.preventDefault(); setGlobalOpen(true) }
      if (event.key === 'F2' && user.role !== 'technician') { event.preventDefault(); navigate('pos') }
      if (event.key === 'F3') {
        event.preventDefault()
        if (page === 'pos') document.querySelector<HTMLInputElement>('.pos-search input')?.focus()
        else setGlobalOpen(true)
      }
      if (event.key === 'F4' && user.role !== 'cashier') { event.preventDefault(); navigate('repairs'); void openRepairForm() }
      if (event.key === 'F6' && manager(user.role)) {
        event.preventDefault()
        if (!['computer','mobile','other'].includes(page)) navigate('computer')
        setDialog({ kind: 'product' })
      }
    }
    window.addEventListener('keydown', handleKeys)
    return () => window.removeEventListener('keydown', handleKeys)
  }, [user, challenge, page, navigate, openRepairForm])

  function signedIn(signedUser: User, resetPin: boolean, passwordLogin: boolean) {
    const generation = ++authGeneration.current
    setUser(previous => previous?.id === signedUser.id && previous.role === signedUser.role ? previous : signedUser)
    setChallenge(null)
    setAuthConfig(current => ({ ...current, needsSetup: false }))
    setError('')
    if (resetPin) setAccountMode('recoverPin')
    else if (passwordLogin && !user && authConfig.rememberAvailable) {
      void window.bishop.request<AccountSecurity>('auth:settings').then(settings => {
        if (authGeneration.current === generation && !settings.pinLength) setAccountMode('enroll')
      }).catch(fail)
    }
  }

  function confirmSignOut() {
    const hasUnsavedWork = challenge?.workspaceLocked || cart.length > 0 || serviceCharge > 0 || settingsDirty || document.querySelector('dialog[open][data-unsaved]')
    return !hasUnsavedWork || window.confirm('Sign out and discard any unsaved work?')
  }

  async function signOut() {
    if (!confirmSignOut()) return
    try { await window.bishop.logout(); endSession() } catch (reason) { fail(reason) }
  }

  async function action(work: () => Promise<unknown>, message: string) {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setSubmitting(true)
    try {
      const result = await work()
      if (result === false) return false
      setDialog(null)
      setError('')
      if (message) notify(message)
      await refresh()
      return true
    } catch (reason) { fail(reason); return false }
    finally { requestInFlight.current = false; setSubmitting(false) }
  }

  function addToCart(product: Product) {
    if (product.quantity < 1) return
    setCart(current => {
      const match = current.find(line => line.product.id === product.id)
      if (match) return current.map(line => {
        if (line.product.id !== product.id) return line
        const quantity = Math.min(product.quantity, line.quantity + 1)
        return { ...line, quantity, serialNumbers: Array.from({ length: quantity }, (_, index) => line.serialNumbers?.[index] || '') }
      })
      return [...current, { product, quantity: 1, discount: 0, unitPrice: product.selling_price, serialNumbers: [''],
        warrantyMonths: product.warranty_months || 0, warrantyDays: product.warranty_days || 0, warrantyType: product.warranty_type || '' }]
    })
  }

  const linePrice = (line: CartLine) => line.unitPrice ?? line.product.selling_price
  const cartTotal = cart.reduce((total, line) => total + Math.round(linePrice(line)*100) * line.quantity - Math.round(line.discount*100), 0)/100
  const grandTotal = Math.max(0, Math.round(cartTotal*100) - Math.round(invoiceDiscount*100) + Math.round(serviceCharge*100))/100

  function clearCart() {
    setCart([]); setCustomerId(''); setInvoiceDiscount(0); setServiceCharge(0); setPaymentAmount(''); setHeldId(null)
    checkoutKey.current = ''
  }

  const displayBranding = () => ({
    name: settings.businessName || 'Bishop Technologies',
    tagline: settings.businessTagline || 'Laptop Repairs | Computer Services | Mobile Repairs',
    phone: settings.phone || '072 748 4211'
  })
  function sendCustomerDisplay(state: CustomerDisplayState) {
    if (state.mode === 'welcome' && Date.now() < displayHoldUntil.current) return
    if (state.mode !== 'welcome') displayHoldUntil.current = 0
    if (window.clearTimeout) window.clearTimeout(displayWelcomeTimer.current)
    void window.bishop.request('customerDisplay:update', { ...state, branding: state.branding?.name ? state.branding : displayBranding() } as unknown as Record<string, unknown>).catch(() => {})
  }
  function scheduleWelcomeDisplay() {
    displayHoldUntil.current = Date.now() + 12000
    window.clearTimeout(displayWelcomeTimer.current)
    displayWelcomeTimer.current = window.setTimeout(() => {
      if (!cartBusyRef.current) sendCustomerDisplay({ mode: 'welcome', branding: displayBranding(), items: [], subtotal: 0, discount: 0, serviceCharge: 0, total: 0, paymentMethod: '', paidAmount: 0, change: 0, invoiceNo: '' })
    }, 12000)
  }

  async function completeSale(selectedPayments: { method: string; amount: number }[]) {
    if (!cart.length && !serviceCharge) { setError('Add a product or service charge'); return }
    return action(async () => {
      checkoutKey.current ||= crypto.randomUUID()
      const result = await window.bishop.createSale({
        customerId: customerId ? Number(customerId) : null,
        checkoutKey: checkoutKey.current, heldId,
        discount: Number(invoiceDiscount), serviceCharge: Number(serviceCharge),
        items: cart.map(line => ({ productId: line.product.id, quantity: line.quantity, discount: line.discount, unitPrice: linePrice(line),
          serialNumbers: (line.serialNumbers || []).map(serial => serial.trim()),
          warrantyMonths: line.warrantyMonths ?? line.product.warranty_months ?? 0,
          warrantyDays: line.warrantyDays ?? line.product.warranty_days ?? 0,
          warrantyType: line.warrantyType ?? line.product.warranty_type ?? '', warrantyTerms: line.warrantyTerms || '' })),
        payments: selectedPayments
      })
      const paidTotal = selectedPayments.reduce((sum, payment) => sum + Math.round(Number(payment.amount || 0) * 100), 0) / 100
      const saleTotal = grandTotal
      const saleItems = cart.map(line => ({ name: line.product.name, quantity: line.quantity, unitPrice: linePrice(line) }))
      const saleSubtotal = cartTotal; const saleDiscount = invoiceDiscount; const saleServiceCharge = serviceCharge
      clearCart()
      setInvoiceId(result.id)
      sendCustomerDisplay({ mode: 'complete', branding: displayBranding(), items: saleItems, subtotal: saleSubtotal,
        discount: saleDiscount, serviceCharge: saleServiceCharge, total: saleTotal,
        paymentMethod: selectedPayments.map(payment => payment.method).filter(Boolean).join(' + '),
        paidAmount: paidTotal, change: Math.max(0, Math.round((paidTotal - saleTotal) * 100) / 100), invoiceNo: result.invoiceNo })
      scheduleWelcomeDisplay()
      let fileNote = ''
      try {
        const saved = await window.bishop.request<{ fileName: string }>('sales:saveInvoiceFile', { id: result.id })
        fileNote = ` · PDF saved (${saved.fileName})`
      } catch { fileNote = ' · PDF not saved — use “Save PDF file” on the invoice' }
      let printNote = ''
      if (hardware.autoPrintReceipt === '1') {
        try {
          const printed = await window.bishop.request('documents:output', { kind: 'invoice', id: result.id, mode: 'thermal', silentPrint: true })
          printNote = printed ? ' · receipt printed' : ' · receipt did not print — reprint from the invoice any time'
        } catch (printError) {
          printNote = ' · receipt did not print (' + messageOf(printError) + ') — reprint from the invoice any time'
        }
      }
      notify(`Sale ${result.invoiceNo} saved · balance ${money(result.balance)}${result.warrantiesCreated ? ` · ${result.warrantiesCreated} warranty record${result.warrantiesCreated === 1 ? '' : 's'} created` : ''}${printNote}${fileNote}`)
    }, '')
  }

  function chooseSearch(hit: SearchHit, query: string) {
    setGlobalOpen(false)
    if (hit.kind === 'Invoice') { navigate('sales'); setInvoiceId(hit.id) }
    if (hit.kind === 'Repair') { navigate('repairs'); setRepairId(hit.id) }
    if (hit.kind === 'Customer') { navigate('customers'); setSearch(hit.title) }
    if (hit.kind === 'Product') {
      navigate(hit.category === 'Computer' ? 'computer' : hit.category === 'Mobile' ? 'mobile' : 'other')
      setSearch(query)
    }
  }

  if (booting) return <div className="splash"><img className="brand-logo-img splash-logo" src={bishopLogo} alt="Bishop Technologies" /><span>Opening your workspace…</span></div>
  const authScreen = <AuthScreen config={authConfig} challenge={challenge} onSignedIn={signedIn} onSignOut={signOut} />
  if (!user) return authScreen

  const activeTitle = navigation.flatMap(group => group.items).find(item => item.id === page)?.label || 'BISHOP POS'

  return <>
    <div inert={Boolean(challenge)} className={`app-shell ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''} ${challenge ? 'workspace-locked' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo-img" src={bishopLogo} alt="Bishop Technologies logo" />
          {!collapsed && <div><strong>BISHOP <span>POS</span></strong><small>Bishop Technologies</small></div>}
        </div>
        <div className="nav-scroll">
          {accessibleNavigation.map(group => <section className="nav-group" key={group.heading}>
            {!collapsed && <button className="nav-heading" aria-expanded={!closedGroups.includes(group.heading)} onClick={() => setClosedGroups(groups => groups.includes(group.heading) ? groups.filter(value => value !== group.heading) : [...groups, group.heading])}>{group.heading}<ChevronDown size={13} /></button>}
            {(collapsed || !closedGroups.includes(group.heading)) && group.items.map(item => <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`}
              onClick={() => navigate(item.id)} aria-current={page === item.id ? 'page' : undefined} title={item.label}>
              <item.icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
            </button>)}
          </section>)}
        </div>
        <div className="sidebar-bottom">
          <div className="offline-indicator"><span className="online-dot" />{!collapsed && 'Local database ready'}</div>
          {!collapsed && Boolean(authConfig.schemaVersion) && <div className="build-stamp">App v{authConfig.version || '…'} · Database schema v{authConfig.schemaVersion}{Boolean(authConfig.dbColumnsAdded) && ` · database repaired (+${authConfig.dbColumnsAdded} columns)`}</div>}
          <button className="user-card" title="Account settings" onClick={() => setAccountMode('settings')}>
            <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
            {!collapsed && <div className="user-meta"><strong>{user.name}</strong><small>{user.role}</small></div>}
          </button>
          <button className="nav-item logout-button" title="Sign out" onClick={() => void signOut()}><LogOut size={17} /><span>Sign out</span></button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-title"><button className="mobile-menu icon-button" onClick={() => setMobileOpen(!mobileOpen)} aria-label="Toggle menu"><Menu size={19} /></button>
            <button className="desktop-menu icon-button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title="Toggle sidebar">{collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}</button><span>{activeTitle}</span></div>
          <div className="topbar-actions">
            <button type="button" className="search-box global-trigger" onClick={() => setGlobalOpen(true)}><Search size={17} /><span>Search workspace</span><kbd>Ctrl K</kbd></button>
            <button className="button secondary screen-lock-button" title="Lock Screen" aria-label="Lock Screen" onClick={() => {
              void window.bishop.request<SignInChallenge>('auth:lock').then(showLock).catch(fail)
            }}><LockKeyhole size={16} /><span>Lock Screen</span></button>
            <button className="top-user" title="Account settings" aria-label="Account settings" onClick={() => setAccountMode('settings')}><span>{user.name.slice(0, 1).toUpperCase()}</span></button>
          </div>
        </header>
        <div className="workspace">
          {error && <div className="error-banner"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></button></div>}
          {loading && <div className="loading-bar" />}
          {page === 'dashboard' && <Dashboard summary={summary} role={user.role} from={dateFrom} to={dateTo} setFrom={setDateFrom} setTo={setDateTo} onAction={name => {
            if (name === 'pos') navigate('pos')
            if (name === 'repair') { navigate('repairs'); void openRepairForm() }
            if (name === 'product') { navigate('computer'); setDialog({ kind: 'product' }) }
            if (name === 'expense') { navigate('expenses'); setDialog({ kind: 'expense' }) }
            if (name === 'quote') { navigate('quotes'); setQuoteStart(true) }
            if (name === 'warranties') navigate('warranties')
          }} onInvoice={id => { navigate('sales'); setInvoiceId(id) }} onRepair={id => { navigate('repairs'); setRepairId(id) }} />}
          {page === 'pos' && <PointOfSale products={products} customers={customers} cart={cart} setCart={setCart} addToCart={addToCart}
            customerId={customerId} setCustomerId={setCustomerId} discount={invoiceDiscount} setDiscount={setInvoiceDiscount}
            serviceCharge={serviceCharge} setServiceCharge={setServiceCharge} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod}
            paymentAmount={paymentAmount} setPaymentAmount={setPaymentAmount} subtotal={cartTotal} total={grandTotal} busy={submitting} onComplete={completeSale}
            scannerEnabled={hardware.scannerEnabled !== '0'}
            canManageProducts={user.role === 'owner' || user.role === 'admin'} onProductsChanged={refresh}
            onRegisterBarcode={code => { pendingScanCode.current = code; setDialog({ kind: 'product', item: { barcode: code, sku: code } }) }}
            onCartDisplay={state => { cartBusyRef.current = state.mode === 'checkout'; sendCustomerDisplay(state) }}
            onCustomersChanged={refresh}
            onHold={async label => { await window.bishop.request('sales:hold', { id: heldId, label, payload: { cart: cart.map(line => ({ id: line.product.id, quantity: line.quantity, discount: line.discount, unitPrice: linePrice(line),
              serialNumbers: line.serialNumbers || [], warrantyMonths: line.warrantyMonths, warrantyDays: line.warrantyDays, warrantyType: line.warrantyType, warrantyTerms: line.warrantyTerms })), customerId, discount: invoiceDiscount, serviceCharge } }); clearCart(); notify('Sale held') }}
            onResume={async id => {
              if ((cart.length || serviceCharge) && !window.confirm('Replace the current sale with the held bill?')) return
              const held = await window.bishop.request<{ cart: CartLine[]; customerId: number | null; discount: number; serviceCharge: number }>('sales:resume', { id })
              setCart(held.cart); setCustomerId(held.customerId ? String(held.customerId) : ''); setInvoiceDiscount(held.discount); setServiceCharge(held.serviceCharge); setPaymentAmount(''); setHeldId(id); checkoutKey.current = ''
            }} />}
          {page === 'sales' && <SalesPage sales={sales} search={search} onSearch={setSearch} from={dateFrom} to={dateTo} setFrom={setDateFrom} setTo={setDateTo} onOpen={setInvoiceId} />}
          {['computer', 'mobile', 'other'].includes(page) && <InventoryPage page={page} products={products} role={user.role}
            search={search} onSearch={setSearch} onRefresh={refresh}
            onAdd={() => setDialog({ kind: 'product', item: { category: page === 'mobile' ? 'Mobile' : page === 'other' ? 'Other' : 'Computer' } })} onEdit={item => setDialog({ kind: 'product', item: item as unknown as RecordValue })}
            onAdjust={item => setDialog({ kind: 'adjust', item: item as unknown as RecordValue })} onBarcode={item => setDialog({ kind: 'barcode', item: item as unknown as RecordValue })}
            onArchive={item => { if (window.confirm(`Archive ${item.name}? Historical sales remain unchanged.`)) void action(() => window.bishop.archiveProduct({ id: item.id }), 'Product archived') }}
            onMovements={item => setDialog({ kind: 'movements', item: item as unknown as RecordValue })} />}
          {page === 'customers' && <CustomersPage customers={customers} role={user.role} search={search} onSearch={setSearch} onAdd={() => setDialog({ kind: 'customer' })} onEdit={item => setDialog({ kind: 'customer', item: item as unknown as RecordValue })} onProfile={item => setProfileCustomer(item)} />}
          {(page === 'repairs' || page === 'quality') && <RepairBoard repairs={repairs} search={search} onSearch={setSearch} onAdd={() => void openRepairForm()} onOpen={setRepairId} quality={page === 'quality'} />}
          {page === 'diagnostics' && <DiagnosticsPage role={user.role} />}
          {page === 'quotes' && <QuotesPage role={user.role} initial={quoteStart} onConsume={() => setQuoteStart(null)} />}
          {page === 'warranties' && <WarrantiesPage role={user.role} />}
          {page === 'prices' && <PricesPage role={user.role} />}
          {page === 'hardware' && <HardwarePage role={user.role} />}
          {page === 'restock' && <RestockPage />}
          {page === 'cash' && <CashRegisterPage />}
          {page === 'activity' && <ActivityPage key={passwordVerification} />}
          {page === 'suppliers' && <SuppliersPage suppliers={suppliers} onAdd={() => setDialog({ kind: 'supplier' })} onEdit={item => setDialog({ kind: 'supplier', item })} />}
          {page === 'purchases' && <PurchasesPage purchases={purchases} onAdd={() => setDialog({ kind: 'purchase' })} onPay={item => setDialog({ kind: 'supplierPayment', item })} />}
          {page === 'credits' && <CreditsPage credits={credits} onPay={item => item.kind === 'Repair' ? setRepairId(Number(item.id)) : setDialog({ kind: 'creditPayment', item })} />}
          {page === 'staff' && <StaffPage staff={staff} onAdd={() => setDialog({ kind: 'staff' })} onToggle={item => {
            if (window.confirm((item.active ? 'Disable ' : 'Enable ') + String(item.name) + '?')) void action(() => window.bishop.request('users:active', { id: item.id, active: !item.active }), 'Account updated')
          }} />}
          {page === 'expenses' && <ExpensesPage expenses={expenses} onAdd={() => setDialog({ kind: 'expense' })} />}
          {page === 'reports' && <ReportsPage report={report} from={dateFrom} to={dateTo} setFrom={setDateFrom} setTo={setDateTo} />}
          {page === 'settings' && Object.keys(settings).length > 0 && <SettingsPage key={JSON.stringify(settings)} settings={settings}
            onDirty={() => setSettingsDirty(true)} onSave={async values => { if (await action(() => window.bishop.saveSettings({ values }), 'Settings saved')) setSettingsDirty(false) }} />}
          {page === 'backup' && <BackupPage key={passwordVerification} onRestored={endSession} />}
        </div>
      </main>
      {globalOpen && <SearchDialog onClose={() => setGlobalOpen(false)} onChoose={chooseSearch} />}
      {invoiceId !== null && <InvoiceDialog id={invoiceId} role={user.role} onClose={() => setInvoiceId(null)} onChanged={() => void refresh()} />}
      {profileCustomer && <CustomerProfileDialog customer={profileCustomer} role={user.role} onClose={() => setProfileCustomer(null)}
        onInvoice={id => { setProfileCustomer(null); setInvoiceId(id) }} />}
      {repairId !== null && <RepairWorkspace id={repairId} role={user.role} startTab={page === 'quality' ? 'Quality' : page === 'credits' ? 'Payments' : undefined}
        onClose={() => setRepairId(null)} onChanged={() => void refresh()} onEdit={item => { setRepairId(null); void openRepairForm(item) }}
        onQuote={item => { setRepairId(null); navigate('quotes'); setQuoteStart(item) }} />}
      {accountMode && !challenge && <AccountSettings key={accountMode} user={user} mode={accountMode} close={() => setAccountMode(null)}
        onPinSaved={() => { setAccountMode(null); notify('Security PIN saved') }} confirmLogout={confirmSignOut} onLogout={endSession} />}
      {dialog && <RecordDialog dialog={dialog} onClose={() => { pendingScanCode.current = null; setDialog(null) }} customers={customers} products={products} suppliers={suppliers} role={user.role} error={error} busy={submitting} onSave={async (kind, values) => {
        if (kind === 'product') {
          const saved = await action(() => window.bishop.saveProduct(values), 'Product saved')
          const pendingCode = pendingScanCode.current
          pendingScanCode.current = null
          if (saved && pendingCode && (String(values.sku || '').toLowerCase() === pendingCode.toLowerCase() || String(values.barcode || '').toLowerCase() === pendingCode.toLowerCase())) {
            const match = (await window.bishop.listProducts({ search: pendingCode, category: '' }))
              .find(product => product.sku.toLowerCase() === pendingCode.toLowerCase() || product.barcode?.toLowerCase() === pendingCode.toLowerCase())
            if (match) { addToCart(match); notify(`‘${match.name}’ added to the sale`) }
          }
        }
        if (kind === 'adjust') await action(() => window.bishop.adjustStock({ id: Number(values.id), delta: Number(values.delta), reason: asString(values.reason) }), 'Stock adjusted')
        if (kind === 'customer') await action(() => window.bishop.saveCustomer(values), 'Customer saved')
        if (kind === 'supplier') await action(() => window.bishop.saveSupplier(values), 'Supplier saved')
        if (kind === 'purchase') await action(() => window.bishop.createPurchase({
          supplierId: Number(values.supplierId),
          paid: values.paid === '' ? undefined : Number(values.paid), method: asString(values.method),
          items: values.items as { productId: number; quantity: number; unitCost: number }[]
        }), 'Stock received')
        if (kind === 'supplierPayment') await action(() => window.bishop.request('purchases:payment', values), 'Supplier payment recorded')
        if (kind === 'creditPayment') await action(() => window.bishop.receiveCredit({
          saleId: Number(values.saleId), amount: Number(values.amount), method: asString(values.method)
        }), 'Credit payment recorded')
        if (kind === 'staff' && (values.role === 'cashier' || values.role === 'technician' || values.role === 'admin')) await action(() => window.bishop.createUser({
          name: asString(values.name), username: asString(values.username), password: asString(values.password), role: values.role as Role, email: asString(values.email)
        }), 'Staff account created')
        if (kind === 'expense') await action(() => window.bishop.saveExpense(values), 'Expense recorded')
        if (kind === 'repair') await action(() => window.bishop.saveRepair(values), 'Repair saved')
      }} />}
      <Assistant role={user.role} />
      {verifyPassword && !challenge && <VerifyPassword close={() => setVerifyPassword(false)} verified={() => {
        setVerifyPassword(false)
        setPasswordVerification(value => value + 1)
        setError('')
        void refresh()
        notify('Password verified')
      }} />}
      {notice && <div className="toast" role="status"><span className="toast-check"><Check size={15} /></span>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification"><X size={15} /></button></div>}
    </div>
    {challenge && <WorkspaceLock>{authScreen}</WorkspaceLock>}
  </>
}

function WorkspaceLock({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={dialog} className="workspace-lock" aria-label="Workspace locked" onCancel={event => event.preventDefault()}>{children}</dialog>
}

function PageHeading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function PointOfSale(props: {
  products: Product[]; customers: Customer[]; cart: CartLine[]; setCart: (value: CartLine[] | ((current: CartLine[]) => CartLine[])) => void
  addToCart: (product: Product) => void; customerId: string; setCustomerId: (value: string) => void
  discount: number; setDiscount: (value: number) => void; serviceCharge: number; setServiceCharge: (value: number) => void
  paymentMethod: string; setPaymentMethod: (value: string) => void; paymentAmount: string; setPaymentAmount: (value: string) => void
  subtotal: number; total: number; busy: boolean; onComplete: (payments: { method: string; amount: number }[]) => Promise<boolean | undefined>
  scannerEnabled?: boolean; onRegisterBarcode?: (code: string) => void; canManageProducts?: boolean; onProductsChanged?: () => Promise<void>
  onCartDisplay?: (state: CustomerDisplayState) => void
  onCustomersChanged?: () => Promise<void>
  onHold: (label: string) => Promise<void>; onResume: (id: number) => Promise<void>
}) {
  const [category, setCategory] = useState('All items')
  const [productSearch, setProductSearch] = useState('')
  const [splitPayments, setSplitPayments] = useState<{ method: string; amount: string }[]>([])
  const [matched, setMatched] = useState<Product[]>([])
  const [checkout, setCheckout] = useState(false)
  const [held, setHeld] = useState<RecordValue[] | null>(null)
  const [holdOpen, setHoldOpen] = useState(false)
  const [customerPhone, setCustomerPhone] = useState('')
  const [newCustomerName, setNewCustomerName] = useState('')
  const [profileHint, setProfileHint] = useState<CustomerProfile | null>(null)
  const [scanNotice, setScanNotice] = useState<{ code: string; message: string; unknown: boolean } | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [quickName, setQuickName] = useState('')
  const [quickSelling, setQuickSelling] = useState('')
  const [quickBuying, setQuickBuying] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { setQuickName(''); setQuickSelling(''); setQuickBuying('') }, [scanNotice?.code])
  const scanBuffer = useRef({ text: '', first: 0, last: 0 })
  const scanQueue = useRef<Promise<void>>(Promise.resolve())
  const lastScanAt = useRef(0)
  const { error, busy, perform } = useWork()
  const phoneDigits = (value: unknown) => {
    const digits = String(value || '').replace(/\D/g, '')
    return digits.startsWith('94') && digits.length >= 11 ? '0' + digits.slice(2) : digits.length === 9 && !digits.startsWith('0') ? '0' + digits : digits
  }
  const selectedCustomer = props.customers.find(customer => String(customer.id) === props.customerId)
  const exactPhoneMatch = customerPhone.trim() ? props.customers.find(customer => phoneDigits(customer.phone) === phoneDigits(customerPhone)) : undefined
  useEffect(() => {
    if (selectedCustomer) setCustomerPhone(selectedCustomer.phone || '')
  }, [props.customerId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!props.customerId) { setProfileHint(null); return }
    let active = true
    window.bishop.request<CustomerProfile>('customers:profile', { id: Number(props.customerId) })
      .then(profile => { if (active) setProfileHint(profile) }).catch(() => { if (active) setProfileHint(null) })
    return () => { active = false }
  }, [props.customerId])
  const chooseCustomer = (id: string) => {
    props.setCustomerId(id)
    const customer = props.customers.find(item => String(item.id) === id)
    setCustomerPhone(customer?.phone || '')
    setNewCustomerName('')
  }
  const searchCustomerByPhone = (value: string) => {
    setCustomerPhone(value)
    const match = props.customers.find(customer => phoneDigits(customer.phone) === phoneDigits(value))
    if (match) props.setCustomerId(String(match.id))
    else if (value.trim() && phoneDigits(value).length >= 9) props.setCustomerId('')
  }
  const createCustomerAtPos = () => perform(async () => {
    const name = newCustomerName.trim()
    if (!name) throw new Error('Enter the new customer name')
    await window.bishop.saveCustomer({ name, phone: customerPhone.trim(), whatsappNumber: customerPhone.trim() })
    await props.onCustomersChanged?.()
    const fresh = await window.bishop.listCustomers({ search: customerPhone.trim() })
    const created = fresh.find(customer => phoneDigits(customer.phone) === phoneDigits(customerPhone)) || exactPhoneMatch
    if (created) props.setCustomerId(String(created.id))
    setNewCustomerName('')
  })
  useEffect(() => {
    if (!productSearch && category === 'All items') return
    let active = true
    const timer = window.setTimeout(() => {
      window.bishop.listProducts({ search: productSearch, category: category === 'All items' ? '' : category }).then(rows => { if (active) setMatched(rows) })
        .catch(reason => { if (active) void perform(async () => { throw reason }) })
    }, 130)
    return () => { active = false; window.clearTimeout(timer) }
  }, [productSearch, category, props.products, perform])
  const visible = productSearch || category !== 'All items' ? matched : props.products
  const categories = ['All items', 'Computer', 'Mobile', 'Other']
  const hasItems = props.cart.length > 0 || props.serviceCharge > 0
  const unpaid = Math.max(0, props.total - splitPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))
  const primaryAmount = props.paymentMethod === 'Credit' ? 0 : props.paymentAmount === '' ? unpaid : Number(props.paymentAmount)
  const change = props.paymentMethod === 'Cash' ? Math.max(0,(Math.round(primaryAmount*100)-Math.round(unpaid*100))/100) : 0
  const payments = [{ method: props.paymentMethod, amount: Math.round((primaryAmount-change)*100)/100 },
    ...splitPayments.map(payment => ({ method: payment.method, amount: Number(payment.amount) }))]
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'F8' && !event.repeat && hasItems && !document.querySelector('dialog[open]')) {
        event.preventDefault(); setCheckout(true)
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [hasItems])
  const handleScannedCode = async (rawCode: string) => {
    const code = rawCode.trim()
    if (!code) return
    lastScanAt.current = Date.now()
    const exact = (items: Product[]) => items.find(product => product.barcode?.toLowerCase() === code.toLowerCase() || product.sku.toLowerCase() === code.toLowerCase())
    let match = exact(props.products)
    if (!match) {
      try { match = exact(await window.bishop.listProducts({ search: code, category: '' })) } catch { /* handled below as unknown */ }
    }
    if (!match) {
      setScanNotice({ code, message: `No product matches barcode “${code}”.`, unknown: true })
      return
    }
    if (!match.quantity) {
      setScanNotice({ code, message: `${match.name} is out of stock and was not added.`, unknown: false })
      return
    }
    props.addToCart(match)
    setScanNotice(null)
  }
  const quickAddAndSell = (codeOverride?: string) => {
    const code = (codeOverride ?? scanNotice?.code ?? '').trim()
    if (!code) return
    void perform(async () => {
      const name = quickName.trim()
      const sellingPrice = Number(quickSelling)
      if (!name) throw new Error('Enter the product name')
      if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) throw new Error('Enter a selling price above zero')
      const buyingPrice = quickBuying.trim() === '' ? 0 : Number(quickBuying)
      if (!Number.isFinite(buyingPrice) || buyingPrice < 0) throw new Error('Enter a buying price of zero or more')
      await window.bishop.saveProduct({ name, sku: code, barcode: code, category: 'Other', brand: '', model: '',
        buyingPrice, sellingPrice, wholesalePrice: 0, quantity: 1, minQuantity: 3, warrantyMonths: 0, warrantyDays: 0, warrantyType: '', description: '', location: '' })
      const match = (await window.bishop.listProducts({ search: code, category: '' }))
        .find(product => product.sku.toLowerCase() === code.toLowerCase() || product.barcode?.toLowerCase() === code.toLowerCase())
      if (!match) throw new Error('Product saved but could not be found — search for it to add it to the sale')
      await props.onProductsChanged?.()
      props.addToCart(match)
      setManualOpen(false); setManualCode('')
      setScanNotice({ code, message: `‘${match.name}’ saved and added to the sale.`, unknown: false })
      searchInputRef.current?.focus()
    })
  }
  useEffect(() => {
    if (props.scannerEnabled === false) return
    const handle = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest?.('.quick-add-form')) return
      const buffer = scanBuffer.current
      const now = Date.now()
      if (event.key === 'Enter') {
        const code = buffer.text
        const gap = code.length > 1 ? (buffer.last - buffer.first) / (code.length - 1) : 999
        buffer.text = ''
        if (code.length >= 4 && gap <= 50) {
          const inputName = (target as HTMLInputElement)?.name
          if (inputName === 'barcode') return // the dedicated barcode form handles this scan
          event.preventDefault()
          scanQueue.current = scanQueue.current.then(() => handleScannedCode(code)).catch(() => {})
          if ((target as HTMLInputElement)?.getAttribute?.('aria-label') === 'Search products') setProductSearch('')
        }
        return
      }
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) {
        if (event.key !== 'Backspace') buffer.text = ''
        return
      }
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
        const ariaLabel = target.getAttribute('aria-label')
        if (target.name !== 'barcode' && ariaLabel !== 'Search products') { buffer.text = ''; return }
      }
      if (now - buffer.last > 60 || !buffer.text) { buffer.text = event.key; buffer.first = now } else buffer.text += event.key
      buffer.last = now
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.scannerEnabled, props.products])
  useEffect(() => {
    if (!props.onCartDisplay) return
    const paid = payments.reduce((sum, payment) => sum + Math.round(Number(payment.amount || 0) * 100), 0) / 100
    props.onCartDisplay({
      mode: hasItems ? 'checkout' : 'welcome',
      branding: { name: '', tagline: '', phone: '' },
      items: props.cart.map(line => ({ name: line.product.name, quantity: line.quantity, unitPrice: line.product.selling_price })),
      subtotal: props.subtotal, discount: props.discount, serviceCharge: props.serviceCharge, total: props.total,
      paymentMethod: props.paymentMethod, paidAmount: paid, change: Math.max(0, Math.round((paid - props.total) * 100) / 100), invoiceNo: ''
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.cart, props.discount, props.serviceCharge, props.paymentMethod, props.paymentAmount, props.subtotal, props.total, splitPayments])
  const updateLine = (id: number, patch: Partial<CartLine>) => props.setCart(current => current.map(line => {
    if (line.product.id !== id) return line
    let updated = { ...line, ...patch }
    if (patch.quantity) updated = { ...updated, serialNumbers: Array.from({ length: patch.quantity }, (_, index) => line.serialNumbers?.[index] || '') }
    return { ...updated, discount: Math.min(updated.discount, (updated.unitPrice ?? updated.product.selling_price) * updated.quantity) }
  }))
  return <>
    <PageHeading title="Point of Sale" description="Scan or select products, then review the bill before taking payment." action={<div className="actions">
      <button className="button secondary" onClick={() => void perform(async () => setHeld(await window.bishop.request('sales:held')))}>Held sales</button>
      <button className="button secondary" disabled={!props.cart.length} onClick={() => setHoldOpen(true)}>Hold sale</button></div>} />
    <InlineError message={error} />
    <div className="pos-layout">
      <section className="panel product-picker">
        <div className="pos-search"><Search size={17} /><input ref={searchInputRef} autoFocus aria-label="Search products" placeholder="Product, SKU or barcode" value={productSearch}
          onChange={event => setProductSearch(event.target.value)}
          onBlur={event => {
            if (props.scannerEnabled === false || document.querySelector('dialog[open]')) return
            const next = event.relatedTarget as HTMLElement | null
            if (next && (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement || next instanceof HTMLSelectElement)) return
            const inputElement = event.currentTarget
            window.setTimeout(() => { if (!document.querySelector('dialog[open]')) inputElement.focus() }, 0)
          }} /><kbd>F3</kbd></div>
        <form className="pos-search barcode-input" onSubmit={event => {
          event.preventDefault(); const form = event.currentTarget; const value = input(form, 'barcode').trim()
          form.reset()
          scanQueue.current = scanQueue.current.then(() => handleScannedCode(value)).catch(() => {})
        }}><Barcode size={17} /><input name="barcode" aria-label="Scan barcode" placeholder="Scan barcode or enter SKU" required /><button className="text-button">Add</button>{props.canManageProducts && <button type="button" className="button secondary posx-new-product-btn" onClick={() => { setScanNotice(null); setManualOpen(open => !open); setManualCode(''); setQuickName(''); setQuickSelling(''); setQuickBuying('') }}>+ New product</button>}</form>
        {scanNotice && <div className="scan-alert" role="alert"><span>{scanNotice.message}</span>
          <span className="actions">
            {scanNotice.unknown && props.canManageProducts && props.onRegisterBarcode && <button className="button secondary" onClick={() => { props.onRegisterBarcode?.(scanNotice.code); setScanNotice(null) }}>Register with full details</button>}
            <button className="button secondary" onClick={() => setScanNotice(null)}>Dismiss</button></span></div>}
        {scanNotice?.unknown && props.canManageProducts && <form className="quick-add-form" onSubmit={event => { event.preventDefault(); quickAddAndSell() }}>
          <span>New product <strong>{scanNotice.code}</strong></span>
          <label className="field"><span>Name</span><input autoFocus value={quickName} onChange={event => setQuickName(event.target.value)} placeholder="Product name" required /></label>
          <label className="field"><span>Selling price</span><input type="number" min="0" step="0.01" value={quickSelling} onChange={event => setQuickSelling(event.target.value)} placeholder="0.00" required /></label>
          <label className="field"><span>Buying price (optional)</span><input type="number" min="0" step="0.01" value={quickBuying} onChange={event => setQuickBuying(event.target.value)} placeholder="0.00" /></label>
          <button type="submit" className="button primary" disabled={busy}>Save &amp; add to sale</button>
        </form>}
        {scanNotice?.unknown && !props.canManageProducts && <div className="scan-alert" role="alert"><span>Ask a manager (owner/admin) to register this product before it can be sold.</span></div>}
        {manualOpen && props.canManageProducts && <form className="quick-add-form" onSubmit={event => { event.preventDefault(); quickAddAndSell(manualCode) }}>
          <span>New product — type or scan its code, name and price</span>
          <label className="field"><span>Code / SKU</span><input autoFocus value={manualCode} onChange={event => setManualCode(event.target.value)} placeholder="Barcode or SKU" required /></label>
          <label className="field"><span>Name</span><input value={quickName} onChange={event => setQuickName(event.target.value)} placeholder="Product name" required /></label>
          <label className="field"><span>Selling price</span><input type="number" min="0" step="0.01" value={quickSelling} onChange={event => setQuickSelling(event.target.value)} placeholder="0.00" required /></label>
          <label className="field"><span>Buying price (optional)</span><input type="number" min="0" step="0.01" value={quickBuying} onChange={event => setQuickBuying(event.target.value)} placeholder="0.00" /></label>
          <button type="submit" className="button primary" disabled={busy}>Save &amp; add to sale</button>
        </form>}
        <div className="category-chips">{categories.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
        <div className="product-grid">{visible.map(product => <button className="product-tile" key={product.id} disabled={product.quantity === 0} onClick={() => props.addToCart(product)}>
          <span className="product-tile-icon">{product.image ? <img src={product.image} alt="" /> : <Package size={19} />}</span><strong>{product.name}</strong><small>{product.sku} · {product.quantity} available</small><span className="product-tile-price">{money(product.selling_price)}</span>
        </button>)}
          {!visible.length && <EmptyState icon={<Package />} title="No products found" text="Add items in the inventory section first." />}
        </div>
      </section>
      <section className="panel cart-panel posx">
        <div className="posx-head"><div><h2>Current sale</h2><p>{props.cart.length} line item{props.cart.length === 1 ? '' : 's'}</p></div><ShoppingBag size={26} /></div>

        <div className="posx-step">
          <div className="posx-step-title"><span>1</span> Customer</div>
          <label className="posx-label">Phone / WhatsApp number
            <input className="posx-input" inputMode="tel" placeholder="Type phone number…" value={customerPhone} onChange={event => searchCustomerByPhone(event.target.value)} />
          </label>
          {selectedCustomer
            ? <div className="posx-customer-chip">✓ <strong>{selectedCustomer.name}</strong> · {selectedCustomer.phone || customerPhone}
                {profileHint && <span> — {profileHint.summary.purchases} purchase{profileHint.summary.purchases === 1 ? '' : 's'} · {money(profileHint.summary.totalSpending)} spent · {profileHint.summary.activeWarranties} active warrant{profileHint.summary.activeWarranties === 1 ? 'y' : 'ies'}</span>}</div>
            : <label className="posx-label">Or choose an existing customer
                <select className="posx-input" value={props.customerId} onChange={event => chooseCustomer(event.target.value)}><option value="">Walk-in customer</option>{props.customers.map(customer => <option value={customer.id} key={customer.id}>{customer.name} · {customer.phone}</option>)}</select>
              </label>}
          {!selectedCustomer && phoneDigits(customerPhone).length >= 9 && !exactPhoneMatch && <div className="posx-new-customer">
            <label className="posx-label">New customer name
              <input className="posx-input" aria-label="New customer name" placeholder="Customer full name" value={newCustomerName} onChange={event => setNewCustomerName(event.target.value)} />
            </label>
            <button type="button" className="button primary posx-big-button" disabled={busy || !newCustomerName.trim()} onClick={() => void createCustomerAtPos()}>Save customer</button>
          </div>}
        </div>

        <div className="posx-step">
          <div className="posx-step-title"><span>2</span> Items</div>
          <div className="posx-lines">{props.cart.map(line => {
            const wMonths = line.warrantyMonths ?? line.product.warranty_months ?? 0
            const wDays = line.warrantyDays ?? line.product.warranty_days ?? 0
            const wType = line.warrantyType ?? line.product.warranty_type ?? ''
            const serialCount = (line.serialNumbers || []).filter(serial => String(serial || '').trim()).length
            const warrantySummary = (wMonths || wDays)
              ? `Warranty: ${wMonths ? `${wMonths} month${wMonths === 1 ? '' : 's'}` : ''}${wMonths && wDays ? ' + ' : ''}${wDays ? `${wDays} day${wDays === 1 ? '' : 's'}` : ''} · ${wType || 'Shop default'}${serialCount ? ` · ${serialCount} serial${serialCount === 1 ? '' : 's'}` : ''} ▸`
              : 'Warranty & serials ▸'
            return <div className="posx-line" key={line.product.id}>
              <div className="posx-line-top"><strong>{line.product.name}</strong><strong className="posx-line-total">{money(line.product.selling_price * line.quantity - line.discount)}</strong></div>
              <div className="posx-line-sub"><label className="posx-line-price">Price (Rs.) each<input aria-label={`Price for ${line.product.name}`} type="number" min="0" step="0.01" value={line.unitPrice ?? line.product.selling_price} onChange={event => updateLine(line.product.id, { unitPrice: Number(event.target.value) })} /></label></div>
              <div className="posx-line-controls">
                <div className="posx-qty"><button aria-label="Decrease quantity" onClick={() => line.quantity === 1 ? props.setCart(current => current.filter(item => item.product.id !== line.product.id)) : updateLine(line.product.id, { quantity: line.quantity - 1 })}>−</button><span>{line.quantity}</span><button aria-label="Increase quantity" disabled={line.quantity >= line.product.quantity} onClick={() => updateLine(line.product.id, { quantity: line.quantity + 1 })}>+</button></div>
                <label className="posx-discount">Discount (Rs.)<input aria-label={`Discount for ${line.product.name}`} type="number" min="0" max={line.product.selling_price * line.quantity} step="0.01" value={line.discount} onChange={event => updateLine(line.product.id, { discount: Number(event.target.value) })} /></label>
              </div>
              <details className="posx-warranty"><summary>{warrantySummary}</summary>
                <div className="posx-warranty-grid">
                  <label>Warranty months<input aria-label={`Warranty months for ${line.product.name}`} type="number" min="0" max="120" value={line.warrantyMonths ?? line.product.warranty_months ?? 0} onChange={event => updateLine(line.product.id, { warrantyMonths: Number(event.target.value) })} /></label>
                  <label>Extra days<input aria-label={`Warranty days for ${line.product.name}`} type="number" min="0" max="3650" value={line.warrantyDays ?? line.product.warranty_days ?? 0} onChange={event => updateLine(line.product.id, { warrantyDays: Number(event.target.value) })} /></label>
                  <label>Type<select aria-label={`Warranty type for ${line.product.name}`} value={line.warrantyType ?? line.product.warranty_type ?? ''} onChange={event => updateLine(line.product.id, { warrantyType: event.target.value })}>
                    <option value="">Shop default</option><option>Parts &amp; Labour</option><option>Parts Only</option><option>Labour Only</option><option>Manufacturer Warranty</option><option>Shop Warranty</option><option>No Warranty</option></select></label>
                </div>
                {Array.from({ length: line.quantity }, (_, index) => <label className="posx-serial" key={index}>Serial {index + 1}<input aria-label={`Serial number ${index + 1} for ${line.product.name}`} placeholder="Optional — one per unit" value={line.serialNumbers?.[index] || ''}
                  onChange={event => updateLine(line.product.id, { serialNumbers: (line.serialNumbers || []).map((serial, i) => i === index ? event.target.value : serial) })} /></label>)}
              </details>
            </div>
          })}
            {!props.cart.length && <div className="empty-cart"><ShoppingCart size={26} /><span>Your sale is empty</span><small>Select products to add them</small></div>}
          </div>
        </div>

        <div className="posx-step">
          <div className="posx-step-title"><span>3</span> Money</div>
          <div className="posx-money-grid">
            <label className="posx-label">Invoice discount (Rs.)<input className="posx-input" type="number" min="0" step="0.01" value={props.discount} onChange={event => props.setDiscount(Number(event.target.value))} /></label>
            <label className="posx-label">Service charge (Rs.)<input className="posx-input" type="number" min="0" step="0.01" value={props.serviceCharge} onChange={event => props.setServiceCharge(Number(event.target.value))} /></label>
          </div>
          <div className="posx-subtotal"><span>Subtotal</span><strong>{money(props.subtotal)}</strong></div>
          <div className="posx-total"><span>Total due</span><strong>{money(props.total)}</strong></div>
        </div>

        <div className="posx-step">
          <div className="posx-step-title"><span>4</span> Payment</div>
          <div className="posx-methods" role="group" aria-label="Payment method">
            {['Cash', 'Card', 'Bank transfer', 'Credit'].map(method => <button type="button" key={method} className={props.paymentMethod === method ? 'selected' : ''} aria-pressed={props.paymentMethod === method} onClick={() => { props.setPaymentMethod(method); props.setPaymentAmount('') }}>{method}</button>)}
          </div>
          <label className="posx-label">Amount received (Rs.)
            <input className="posx-input" aria-label="Amount received" disabled={props.paymentMethod === 'Credit'} type="number" min="0" step="0.01" placeholder={`Receive ${unpaid.toFixed(2)}`} value={props.paymentMethod === 'Credit' ? '0' : props.paymentAmount} onChange={event => props.setPaymentAmount(event.target.value)} />
          </label>
          {splitPayments.map((payment, index) => <div className="payment-row" key={index}><select aria-label={`Split payment ${index + 1} method`} value={payment.method} onChange={event => setSplitPayments(current => current.map((item, i) => i === index ? { ...item, method: event.target.value } : item))}><option>Cash</option><option>Card</option><option>Bank transfer</option><option>Credit</option></select><input aria-label={`Split payment ${index + 1} amount`} type="number" min="0" step="0.01" value={payment.amount} onChange={event => setSplitPayments(current => current.map((item, i) => i === index ? { ...item, amount: event.target.value } : item))} /></div>)}
          <div className="actions"><button className="add-payment" disabled={splitPayments.length >= 4} onClick={() => setSplitPayments(current => [...current, { method: 'Card', amount: '0' }])}><Plus size={15} /> Add another payment</button>
            {splitPayments.length > 0 && <button className="text-button" onClick={() => setSplitPayments(rows => rows.slice(0,-1))}>Remove last</button>}</div>
          {change > 0 && <div className="posx-change"><span>Change to give back</span><strong>{money(change)}</strong></div>}
        </div>

        <button className="button primary wide posx-checkout" disabled={!hasItems || props.busy} onClick={() => setCheckout(true)}>Review &amp; complete sale <kbd>F8</kbd></button>
      </section>
    </div>
    {checkout && hasItems && <Modal title="Confirm payment" onClose={() => { if (!props.busy) setCheckout(false) }}>
      <dl className="details-grid"><div><dt>Total due</dt><dd>{money(props.total)}</dd></div><div><dt>Paying now</dt><dd>{money(payments.reduce((sum, payment) => sum+payment.amount,0))}</dd></div>
        <div><dt>Change due</dt><dd>{money(change)}</dd></div><div><dt>Outstanding</dt><dd>{money(Math.max(0,props.total-payments.reduce((sum, payment) => sum+payment.amount,0)))}</dd></div></dl>
      <button autoFocus className="button secondary" onClick={() => setCheckout(false)}>Back to sale</button>{' '}
      <button className="button primary" disabled={props.busy} onClick={async () => { setCheckout(false); if (await props.onComplete(payments)) setSplitPayments([]) }}>Complete sale <ArrowDownToLine size={16} /></button>
    </Modal>}
    {holdOpen && <Modal title="Hold this sale" onClose={() => setHoldOpen(false)}><form className="feature-form" onSubmit={event => {
      event.preventDefault(); const label = input(event.currentTarget, 'label')
      void perform(async () => { await props.onHold(label); setHoldOpen(false); setSplitPayments([]) })
    }}><Field label="Bill name" name="label" defaultValue="Counter sale" required autoFocus maxLength={100} /><InlineError message={error} /><Save busy={busy}>Hold sale</Save></form></Modal>}
    {held && <Modal title="Held sales" onClose={() => setHeld(null)}><InlineError message={error} />
      <Table rows={held} empty="No held sales" columns={[{ label: 'Bill', cell: row => String(row.label) },{ label: 'Held at', cell: row => dateTime(String(row.created_at)) },
        { label: 'Actions', cell: row => <div className="actions"><button className="button primary" disabled={busy} onClick={() => void perform(async () => { await props.onResume(Number(row.id)); setHeld(null); setSplitPayments([]) })}>Resume</button>
          <button className="button secondary" disabled={busy} onClick={() => { if (window.confirm('Discard this held bill?')) void perform(async () => { await window.bishop.request('sales:discardHold', { id: row.id }); setHeld(await window.bishop.request('sales:held')) }) }}>Discard</button></div> }]} />
    </Modal>}
  </>
}

function InventoryPage({ page, products, role, search, onSearch, onRefresh, onAdd, onEdit, onAdjust, onBarcode, onArchive, onMovements }: {
  page: string; products: Product[]; role: Role; search: string; onSearch: (value: string) => void; onRefresh: () => Promise<void>
  onAdd: () => void; onEdit: (item: Product) => void; onAdjust: (item: Product) => void; onArchive: (item: Product) => void
  onMovements: (item: Product) => void; onBarcode: (item: Product) => void
}) {
  const category = page === 'computer' ? 'Computer' : page === 'mobile' ? 'Mobile' : 'Other'
  const [filter, setFilter] = useState('All stock')
  const [notice, setNotice] = useState('')
  const { busy, error, perform } = useWork()
  const canManage = manager(role)
  const stockStatus = (item: Product) => item.quantity === 0 ? 'Out of stock' : item.quantity < item.min_quantity ? 'Low stock' : 'In stock'
  return <>
    <PageHeading title={category + ' Stock'} description="Review available quantities, item pricing and warranty coverage."
      action={canManage && <button className="button primary" onClick={onAdd}><Plus size={16} /> Add product</button>} />
    <div className="page-tools"><Field label="Search products" placeholder="Product name, SKU or barcode" value={search} onChange={event => onSearch(event.currentTarget.value)} />
      <Select label="Availability" name="availability" value={filter} onChange={setFilter} options={['All stock','In stock','Low stock','Out of stock']} />
      {canManage && <div className="actions"><button className="button secondary" disabled={busy} onClick={() => void perform(() => window.bishop.request('spreadsheet:export', { kind: 'inventory', category }))}><FileSpreadsheet size={16} /> Export Excel</button>
        <button className="button secondary" disabled={busy} onClick={() => void perform(() => window.bishop.request('spreadsheet:export', { kind: 'inventory', template: true }))}>Excel template</button>
        <button className="button secondary" disabled={busy} onClick={() => void perform(async () => {
          const result = await window.bishop.request<{ added: number; skipped: string[] } | null>('spreadsheet:import')
          if (result) { setNotice(result.added + ' products imported. ' + result.skipped.length + ' skipped. ' + result.skipped.slice(0, 6).join(' ')); await onRefresh() }
        })}>Import Excel</button></div>}
    </div>
    {notice && <p role="status">{notice}</p>}<InlineError message={error} />
    <div className="summary-strip"><span>{products.length} products in the current results</span>
      {canManage && <span>Value of listed stock <strong>{money(products.reduce((sum, item) => sum + item.on_hand * Math.round((item.buying_price || 0)*100), 0)/100)}</strong></span>}</div>
    <Table rows={products.filter(item => filter === 'All stock' || stockStatus(item) === filter)} empty="No matching products" columns={[
      { label: 'Product', cell: row => <div className="product-cell"><span>{row.image ? <img src={row.image} alt="" /> : <Package size={16} />}</span><div><strong>{row.name}</strong><small>{row.sku}{row.barcode ? ' / ' + row.barcode : ''}</small></div></div> },
      { label: 'Category', cell: row => row.category },{ label: 'Selling', cell: row => money(row.selling_price) },
      ...(canManage ? [{ label: 'Buying', cell: (row: Product) => money(row.buying_price) }] : []),
      { label: 'Available', cell: row => row.quantity },{ label: 'Status', cell: row => <Badge status={stockStatus(row)} /> },
      { label: 'Warranty', cell: row => {
        const months = Number(row.warranty_months || 0), days = Number(row.warranty_days || 0)
        return [months ? `${months} mo.` : '', days ? `${days} days` : ''].filter(Boolean).join(' + ') || 'No warranty'
      } },
      { label: 'Actions', cell: row => <div className="row-actions"><button title="Print barcode" aria-label="Print barcode" onClick={() => onBarcode(row)}><Barcode size={17} /></button>
        {canManage && <><button title="Edit product" aria-label="Edit product" onClick={() => onEdit(row)}><Settings size={17} /></button>
          <button title="Adjust stock" aria-label="Adjust stock" onClick={() => onAdjust(row)}><ArrowLeftRight size={17} /></button>
          <button title="Movement history" aria-label="Movement history" onClick={() => onMovements(row)}><FileClock size={17} /></button>
          <button title="Archive product" aria-label="Archive product" onClick={() => onArchive(row)}><Archive size={17} /></button></>}
      </div> }
    ]} />
  </>
}

function SalesPage({ sales, search, onSearch, from, to, setFrom, setTo, onOpen }: {
  sales: Sale[]; search: string; onSearch: (value: string) => void; from: string; to: string
  setFrom: (value: string) => void; setTo: (value: string) => void; onOpen: (id: number) => void
}) {
  return <><PageHeading title="Sales History" description="Find invoices, review payments and print receipts." />
    <div className="page-tools"><Field label="Find an invoice" placeholder="Invoice ID, customer or phone" value={search} onChange={event => onSearch(event.currentTarget.value)} />
      <Field label="From" name="from" type="date" value={from} onChange={event => { if (event.currentTarget.value) setFrom(event.currentTarget.value) }} />
      <Field label="To" name="to" type="date" min={from} value={to} onChange={event => { if (event.currentTarget.value) setTo(event.currentTarget.value) }} /></div>
    <Table rows={sales} empty="No invoices in this period" columns={[
      { label: 'Invoice', cell: row => <button className="text-button" onClick={() => onOpen(row.id)}>{row.invoice_no}</button> },
      { label: 'Date', cell: row => dateTime(row.created_at) }, { label: 'Customer', cell: row => row.customer || 'Walk-in' },
      { label: 'Total', cell: row => money(row.total) }, { label: 'Paid', cell: row => money(row.paid) },
      { label: 'Method', cell: row => row.payment_method }
    ]} /></>
}

function CustomersPage({ customers, role, search, onSearch, onAdd, onEdit, onProfile }: {
  customers: Customer[]; role: Role; search: string; onSearch: (value: string) => void; onAdd: () => void; onEdit: (item: Customer) => void
  onProfile: (item: Customer) => void
}) {
  return <><PageHeading title="Customers" description="Find contact details, purchases, warranties and repair history."
    action={role !== 'technician' && <button className="button primary" onClick={onAdd}><Plus size={16} /> Add customer</button>} />
    <div className="page-tools"><Field label="Search customers" placeholder="Name, phone or WhatsApp" value={search} onChange={event => onSearch(event.currentTarget.value)} /></div>
    <Table rows={customers} empty="No matching customers" columns={[
      { label: 'Name', cell: row => <strong>{row.name}</strong> },{ label: 'Phone', cell: row => row.phone || '—' },
      { label: 'WhatsApp', cell: row => row.whatsapp_number || row.phone || '—' },
      { label: 'Email', cell: row => row.email || '—' },{ label: 'Address', cell: row => row.address || '—' },
      ...(manager(role) ? [{ label: 'Lifetime sales', cell: (row: Customer) => money(row.spending) }] : []),
      ...(role !== 'technician' ? [{ label: 'Action', cell: (row: Customer) => <div className="row-actions"><button className="button secondary" onClick={() => onProfile(row)}>Profile</button><button className="button secondary" onClick={() => onEdit(row)}>Edit</button></div> }] : [])
    ]} /></>
}

function SuppliersPage({ suppliers, onAdd, onEdit }: { suppliers: RecordValue[]; onAdd: () => void; onEdit: (item: RecordValue) => void }) {
  return <><PageHeading title="Suppliers" description="Manage suppliers and review outstanding balances."
    action={<button className="button primary" onClick={onAdd}><Plus size={16} /> Add supplier</button>} />
    <Table rows={suppliers} empty="No suppliers yet" columns={[{ label: 'Supplier', cell: row => String(row.name) },{ label: 'Phone', cell: row => String(row.phone || '?') },
      { label: 'Email', cell: row => String(row.email || '?') },{ label: 'Balance', cell: row => money(Number(row.balance)) },
      { label: 'Action', cell: row => <button className="button secondary" onClick={() => onEdit(row)}>Edit</button> }]} /></>
}

function PurchasesPage({ purchases, onAdd, onPay }: { purchases: RecordValue[]; onAdd: () => void; onPay: (item: RecordValue) => void }) {
  const balance = (row: RecordValue) => (Math.round(Number(row.total)*100)-Number(row.paid_minor))/100
  return <><PageHeading title="Purchases" description="Receive stock against supplier purchases and record supplier payments."
    action={<button className="button primary" onClick={onAdd}><Plus size={16} /> Receive purchase</button>} />
    <Table rows={purchases} empty="No purchases received" columns={[{ label: 'Reference', cell: row => String(row.reference) },
      { label: 'Received', cell: row => dateTime(String(row.created_at)) },{ label: 'Supplier', cell: row => String(row.supplier || '?') },
      { label: 'Lines', cell: row => String(row.lines) },{ label: 'Purchase total', cell: row => money(Number(row.total)) },
      { label: 'Balance', cell: row => row.paid_minor === null ? 'Untracked' : money(balance(row)) },
      { label: 'Action', cell: row => row.paid_minor !== null && balance(row) > 0 && <button className="button secondary" onClick={() => onPay({ ...row, balance: balance(row) })}>Record payment</button> }]} /></>
}

function CreditsPage({ credits, onPay }: { credits: RecordValue[]; onPay: (item: RecordValue) => void }) {
  const outstanding = credits.reduce((total, item) => total + Math.round(Number(item.balance || 0)*100), 0)/100
  return <><PageHeading title="Credit Payments" description="Review outstanding balances from sales and delivered repairs." />
    <div className="summary-strip"><span><CreditCard size={16} /> {credits.length} open balances</span><span>Outstanding <strong>{money(outstanding)}</strong></span></div>
    <Table rows={credits.map(item => ({ ...item, id: String(item.kind) + '-' + String(item.id), originalId: item.id })) as RecordValue[]}
      empty="No outstanding balances" columns={[{ label: 'Reference', cell: row => String(row.invoice_no) },{ label: 'Customer', cell: row => String(row.customer || 'Walk-in') },
        { label: 'Type', cell: row => String(row.kind) },{ label: 'Total', cell: row => money(Number(row.total)) },{ label: 'Paid', cell: row => money(Number(row.paid)) },
        { label: 'Balance', cell: row => money(Number(row.balance)) },
        { label: 'Action', cell: row => <button className="button secondary" onClick={() => onPay({ ...row, id: row.originalId })}>Record payment</button> }]} /></>
}

function StaffPage({ staff, onAdd, onToggle }: { staff: RecordValue[]; onAdd: () => void; onToggle: (item: RecordValue) => void }) {
  return <><PageHeading title="Staff Management" description="Manage local accounts and assign roles."
    action={<button className="button primary" onClick={onAdd}><Plus size={16} /> Add staff member</button>} />
    <Table rows={staff} columns={[{ label: 'Name', cell: row => String(row.name) },{ label: 'Username', cell: row => String(row.username) },
      { label: 'Role', cell: row => <Badge status={String(row.role)} /> },{ label: 'Status', cell: row => <Badge status={row.active ? 'Active' : 'Disabled'} /> },
      { label: 'Created', cell: row => dateTime(String(row.created_at)) },
      { label: 'Action', cell: row => row.role !== 'owner' && <button className="button secondary" onClick={() => onToggle(row)}>{row.active ? 'Disable' : 'Enable'}</button> }]} /></>
}

function ExpensesPage({ expenses, onAdd }: { expenses: RecordValue[]; onAdd: () => void }) {
  return <><PageHeading title="Expenses" description="Manage operating costs."
    action={<button className="button primary" onClick={onAdd}><Plus size={16} /> Record expense</button>} />
    <Table rows={expenses} empty="No expenses recorded" columns={[{ label: 'Date', cell: row => dateTime(String(row.created_at)) },
      { label: 'Category', cell: row => String(row.category) },{ label: 'Description', cell: row => String(row.description) },
      { label: 'Method', cell: row => String(row.payment_method) },{ label: 'Amount', cell: row => money(Number(row.amount)) }]} /></>
}

function ReportsPage({ report, from, to, setFrom, setTo }: { report: Record<string, number>; from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  const { error, busy, perform } = useWork()
  const labels: Record<string, string> = { revenue: 'Recognized revenue', productIncome: 'Product sales income', repairIncome: 'Repair income',
    cost: 'Cost of goods and parts', grossProfit: 'Gross profit', repairProfit: 'Repair gross profit', expenses: 'Operating expenses', operatingProfit: 'Operating profit',
    collected: 'Net receipts', cashFlow: 'Net cash flow', outstanding: 'Outstanding credit', supplierBalance: 'Tracked supplier balances', stockValue: 'Inventory value',
    discounts: 'Invoice discounts', invoices: 'Sales invoices' }
  return <><PageHeading title="Financial Reports" description="Compare recognized revenue, receipts, costs and profit over any date range." />
    <div className="page-tools"><Field label="From" name="from" type="date" value={from} onChange={event => { if (event.currentTarget.value) setFrom(event.currentTarget.value) }} />
      <Field label="To" name="to" type="date" min={from} value={to} onChange={event => { if (event.currentTarget.value) setTo(event.currentTarget.value) }} />
      <div className="actions">{['Today','Last 7 days','This month'].map((label, index) => <button className="button secondary" key={label} onClick={() => {
        const end = today()
        setTo(end); setFrom(index === 0 ? end : index === 1 ? new Date(Date.parse(end+'T00:00:00Z')-6*86400000).toISOString().slice(0,10) : end.slice(0,7)+'-01')
      }}>{label}</button>)}</div></div>
    <div className="report-grid">{Object.entries(labels).map(([key, label]) => <article className="report-card" key={key}><span>{label}</span>
      <strong>{report[key] === undefined ? '?' : key === 'invoices' ? report[key] : money(report[key])}</strong></article>)}</div>
    <div className="actions"><button className="button secondary" disabled={busy} onClick={() => void perform(() => window.bishop.request('spreadsheet:export', { kind: 'report', from, to }))}><FileSpreadsheet size={16} /> Export Excel</button></div>
    <Output kind="report" extra={{ from, to }} /><InlineError message={error} />
  </>
}

function SettingsPage({ settings, onSave, onDirty }: { settings: Record<string, string>; onSave: (values: Record<string, string>) => void; onDirty: () => void }) {
  const [values, setValues] = useState(settings)
  const update = (key: string, value: string) => { onDirty(); setValues(current => ({ ...current, [key]: value })) }
  const fields = [['businessName','Business name'],['businessTagline','Business tagline'],['phone','Phone number'],['whatsapp','WhatsApp number'],['email','Email'],['address','Address'],
    ['invoicePrefix','Invoice prefix'],['repairPrefix','Repair job prefix'],['minStock','Default low-stock quantity'],['diagnosticLabour','Default diagnostic labour (Rs.)']]
  return <><PageHeading title="Settings" description="Manage business identity, receipt format and workspace defaults." />
    <form className="panel settings-form feature-form" onSubmit={event => { event.preventDefault(); onSave(values) }}>
      <div className="form-grid">{fields.map(([key,label]) => <Field key={key} label={label} name={key} value={values[key] || ''}
        required={['businessName','invoicePrefix','repairPrefix','minStock'].includes(key)} type={key === 'email' ? 'email' : ['minStock','diagnosticLabour'].includes(key) ? 'number' : 'text'}
        min="0" step={key === 'diagnosticLabour' ? '.01' : '1'} onChange={event => update(key,event.currentTarget.value)} />)}
        <Select label="Thermal receipt width" name="receiptSize" value={values.receiptSize || '80mm'} options={['58mm','80mm']} onChange={value => update('receiptSize',value)} />
      </div>
      <label className="field"><span>Invoice footer</span><textarea rows={3} value={values.invoiceFooter || ''} onChange={event => update('invoiceFooter',event.target.value)} /></label>
      <div className="form-actions"><button className="button primary"><Check size={16} /> Save settings</button></div>
    </form>
  </>
}

function RecordDialog({ dialog, onClose, onSave, customers, products, suppliers, role, error, busy }: {
  dialog: { kind: string; item?: RecordValue }; onClose: () => void; onSave: (kind: string, values: RecordValue) => void
  customers: Customer[]; products: Product[]; suppliers: RecordValue[]; role: Role; error: string; busy: boolean
}) {
  const { kind, item } = dialog
  const titles: Record<string, string> = { product: item?.id ? 'Edit product' : 'Add product', customer: item?.id ? 'Edit customer' : 'Add customer',
    supplier: item?.id ? 'Edit supplier' : 'Add supplier', staff: 'Create staff account', purchase: 'Receive purchase', creditPayment: 'Record credit payment',
    supplierPayment: 'Record supplier payment', expense: 'Record expense', repair: item?.id ? 'Update ' + item.job_no : 'Receive a repair',
    adjust: 'Adjust ' + item?.name, movements: 'Stock history ? ' + item?.name, barcode: 'Barcode ? ' + item?.name }
  const [movements, setMovements] = useState<RecordValue[]>([])
  const [issue, setIssue] = useState('')
  const [photosBusy, setPhotosBusy] = useState(false)
  const [repairStep, setRepairStep] = useState(0)
  const [customerSel, setCustomerSel] = useState(item?.customer_id ? String(item.customer_id) : '')
  const [customerQuery, setCustomerQuery] = useState('')
  const [stagedCategory, setStagedCategory] = useState('Received Condition')
  const [stagedPhotos, setStagedPhotos] = useState<{ id: string; image: string; category: string; description: string }[]>([])
  const repairSteps = ['Customer & Device', 'Condition & Issues', 'Photos', 'Charges & Schedule', 'Review & Save']
  const addStagedPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    setIssue(''); setPhotosBusy(true)
    try {
      const added = await Promise.all([...files].map(async file => ({ id: crypto.randomUUID(), image: await readPhoto(file, 1280), category: stagedCategory, description: '' })))
      setStagedPhotos(rows => [...rows, ...added].slice(0, 30))
    } catch (reason) { setIssue(messageOf(reason)) } finally { setPhotosBusy(false) }
  }
  const advanceStep = (event: MouseEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.closest('form')
    const section = form?.querySelectorAll('section.wizard-step')[repairStep]
    const invalid = section ? [...section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[required]')].find(field => !String(field.value || '').trim()) : undefined
    if (invalid) { invalid.focus(); setIssue('Please complete the highlighted field before continuing.'); return }
    setIssue('')
    setRepairStep(step => Math.min(repairSteps.length - 1, step + 1))
  }
  const [purchaseLines, setPurchaseLines] = useState([0])
  const nextLine = useRef(1)
  useEffect(() => {
    if (kind === 'movements' && item?.id) void window.bishop.stockMovements({ productId: Number(item.id) }).then(setMovements)
      .catch(reason => setIssue(messageOf(reason)))
  }, [item?.id, kind])
  if (kind === 'movements') return <Modal title={titles[kind]} onClose={onClose}>
    <InlineError message={issue} /><Table rows={movements} empty="No stock movements" columns={[
      { label: 'Quantity change', cell: row => (Number(row.quantity_delta) > 0 ? '+' : '') + row.quantity_delta },
      { label: 'Reason', cell: row => String(row.reason) },{ label: 'Reference', cell: row => String(row.reference || '?') },
      { label: 'Date', cell: row => dateTime(String(row.created_at)) }]} />
  </Modal>
  if (kind === 'barcode') return <Modal title={titles[kind]} onClose={onClose}><p>{String(item?.barcode || item?.sku)}</p><Output kind="barcode" id={Number(item?.id)} /></Modal>

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: RecordValue = formValues(event)
    if (item?.id) values.id = item.id
    if (kind === 'creditPayment') values.saleId = item?.id
    if (kind === 'repair') values.allowCredit = values.allowCredit === 'on'
    if (kind === 'purchase') values.items = purchaseLines.map(index => ({ productId: Number(values['productId'+index]),
      quantity: Number(values['quantity'+index]), unitCost: Number(values['unitCost'+index]) }))
    setIssue('')
    setPhotosBusy(true)
    try {
      if (values.image instanceof File && values.image.size > 0) values.image = await readPhoto(values.image, 420)
      else delete values.image
      if (kind === 'repair') {
        delete values.repairPhotoFiles
        values.physicalDamage = values.physicalDamage === 'on'
        values.liquidDamage = values.liquidDamage === 'on'
        values.clearDevicePassword = values.clearDevicePassword === 'on'
        if (!String(values.devicePassword || '').trim()) delete values.devicePassword
        values.photos = stagedPhotos.map(photo => ({ image: photo.image, category: photo.category, description: photo.description }))
        if (customerSel === 'new') {
          const name = String(values.newCustomerName || '').trim()
          if (!name) throw new Error('Enter the new customer name')
          const phone = String(values.newCustomerPhone || '').trim()
          await window.bishop.saveCustomer({ name, phone, whatsappNumber: phone, address: '', email: '' })
          const fresh = await window.bishop.listCustomers({ search: '' })
          const created = fresh.find(row => row.name === name && String(row.phone || '') === phone) || fresh.find(row => row.name === name)
          if (!created) throw new Error('The new customer was saved but could not be found — please select them and retry')
          values.customerId = created.id
        }
        delete values.newCustomerName; delete values.newCustomerPhone
      }
      void onSave(kind, values)
    } catch (reason) { setIssue(messageOf(reason)) }
    finally { setPhotosBusy(false) }
  }
  const contact = (label: string) => <div className="form-grid">
    <FormField label={label + ' name'} name="name" required autoFocus value={item?.name} />
    <FormField label="Phone" name="phone" type="tel" value={item?.phone} />
    {kind === 'customer' && <FormField label="WhatsApp number" name="whatsappNumber" type="tel" value={item?.whatsapp_number ?? item?.phone} />}
    <FormField label="Email" name="email" type="email" value={item?.email} />
    <FormField label="Address" name="address" value={item?.address} />
    {kind === 'customer' && <FormField label="Notes" name="notes" value={item?.notes} />}
  </div>
  return <Modal title={titles[kind]} onClose={onClose} wide={kind === 'repair' || kind === 'purchase'}>
    <form className="feature-form" data-dirty onSubmit={submit}>
      {kind === 'product' && <div className="form-grid">
        <FormField label="Product name" name="name" autoFocus required value={item?.name} />
        <FormField label="SKU" name="sku" required value={item?.sku} />
        <FormField label="Barcode" name="barcode" value={item?.barcode} />
        <Select label="Inventory section" name="category" defaultValue={String(item?.category || 'Computer')} options={['Computer','Mobile','Other']} />
        <FormField label="Buying price (Rs.)" name="buyingPrice" type="number" min="0" step=".01" required value={item?.buying_price} />
        <FormField label="Selling price (Rs.)" name="sellingPrice" type="number" min="0" step=".01" required value={item?.selling_price} />
        {!item?.id && <FormField label="Starting quantity" name="quantity" type="number" min="0" required value={0} />}
      </div>}
      {kind === 'customer' && contact('Customer')}{kind === 'supplier' && contact('Supplier')}
      {kind === 'staff' && <div className="form-grid">
        <FormField label="Staff name" name="name" autoFocus required />
        <FormField label="Username" name="username" minLength={3} maxLength={50} required />
        <FormField label="Recovery email (optional)" name="email" type="email" maxLength={254} />
        <Select label="Role" name="role" options={[{ value: 'cashier', label: 'Cashier' },{ value: 'technician', label: 'Technician' },{ value: 'admin', label: 'Admin' }]} />
        <FormField label="Temporary password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={256} />
      </div>}
      {kind === 'purchase' && <>
        <Select label="Supplier" name="supplierId" required defaultValue="" options={[{ value: '', label: 'Select supplier' },...suppliers.map(row => ({ value: Number(row.id), label: String(row.name) }))]} />
        {purchaseLines.map(index => <div className="quote-line purchase-line" key={index}>
          <Select label="Product" name={'productId'+index} required defaultValue="" options={[{ value: '', label: 'Select product' },...products.map(row => ({ value: row.id, label: row.name + ' ? ' + row.sku }))]} />
          <Field label="Quantity" name={'quantity'+index} type="number" min="1" step="1" required />
          <Field label="Unit buying price (Rs.)" name={'unitCost'+index} type="number" min="0" step=".01" required />
          <button type="button" className="icon-button" disabled={purchaseLines.length === 1} aria-label="Remove purchase line" onClick={() => setPurchaseLines(rows => rows.filter(row => row !== index))}><X size={16} /></button>
        </div>)}
        <button type="button" className="button secondary" onClick={() => setPurchaseLines(rows => [...rows, nextLine.current++])}><Plus size={16} /> Add product line</button>
        <div className="form-grid"><Field label="Paid now (blank for full payment)" name="paid" type="number" min="0" step=".01" />
          <Select label="Payment method" name="method" options={methods} /></div>
      </>}
      {['creditPayment','supplierPayment'].includes(kind) && <div className="form-grid">
        <div className="current-stock wide-field">Outstanding balance<strong>{money(Number(item?.balance || 0))}</strong></div>
        <FormField label="Amount (Rs.)" name="amount" type="number" autoFocus min=".01" max={Number(item?.balance || 0)} step=".01" required value={item?.balance} />
        <Select label="Payment method" name="method" options={methods} />
      </div>}
      {kind === 'expense' && <div className="form-grid">
        <Select label="Category" name="category" options={['Electricity','Internet','Transport','Employee salaries','Shop rent','Advertising','Tools and equipment','Maintenance','Other']} />
        <Field label="Description" name="description" autoFocus required />
        <Field label="Amount (Rs.)" name="amount" type="number" min=".01" step=".01" required />
        <Select label="Payment method" name="paymentMethod" options={methods} />
      </div>}
      {kind === 'adjust' && <div className="form-grid">
        <div className="current-stock">Available now <strong>{String(item?.quantity)}</strong></div>
        <Field label="Change (+/? units)" name="delta" autoFocus type="number" step="1" required />
        <Select label="Reason" name="reason" options={['Stock count correction','Damaged stock','Goods received','Return to supplier','Other adjustment']} />
      </div>}
      {kind === 'repair' && <>
        <ol className="wizard-steps" aria-label="Repair intake progress">{repairSteps.map((name, index) =>
          <li key={name} className={index === repairStep ? 'current' : index < repairStep ? 'done' : undefined} aria-current={index === repairStep ? 'step' : undefined}>
            <span>{index + 1}</span>{name}</li>)}</ol>
        <section className="wizard-step" hidden={repairStep !== 0}>
          <div className="form-grid">
            <label className="field"><span>Search customer</span><input value={customerQuery} onChange={event => setCustomerQuery(event.target.value)} placeholder="Name or phone number" /></label>
            <Select label="Customer" name="customerId" value={customerSel} onChange={setCustomerSel}
              options={[{ label: 'Unassigned / walk-in', value: '' },
                ...customers.filter(row => !customerQuery || (row.name + ' ' + row.phone).toLowerCase().includes(customerQuery.toLowerCase()))
                  .map(row => ({ value: row.id, label: row.name + ' · ' + row.phone })),
                { label: '+ New customer', value: 'new' }]} />
            {customerSel === 'new' && <>
              <FormField label="New customer name" name="newCustomerName" required value="" />
              <FormField label="New customer phone" name="newCustomerPhone" type="tel" value="" />
            </>}
            <Select label="Device type" name="deviceType" defaultValue={String(item?.device_type || 'Laptop')}
              options={item?.device_type && !devices.includes(String(item.device_type)) ? [String(item.device_type),...devices] : devices} />
            <FormField label="Brand" name="brand" value={item?.brand} />
            <FormField label="Model" name="model" value={item?.model} />
            <FormField label="Serial number / IMEI" name="serialNumber" value={item?.serial_number} />
            <Select label="Repair category" name="repairCategory" defaultValue={String(item?.repair_category || '')}
              options={[{ value: '', label: 'Not categorized' }, ...repairCategories]} />
            <Select label="Priority" name="priority" defaultValue={String(item?.priority || 'Normal')} options={priorities} />
          </div>
        </section>
        <section className="wizard-step" hidden={repairStep !== 1}>
          <div className="form-grid">
            <FormField label="Reported fault" name="reportedFault" required value={item?.reported_fault} />
            <FormField label="Reported issues / symptoms" name="reportedIssues" value={item?.reported_issues} />
            <FormField label="Initial diagnosis" name="diagnosis" value={item?.diagnosis} />
            <FormField label="Physical condition" name="physicalCondition" value={item?.physical_condition} />
            <FormField label="Accessories received" name="accessories" value={item?.accessories} />
            <label className="checkbox-field"><input name="physicalDamage" type="checkbox" defaultChecked={Number(item?.physical_damage || 0) === 1} /> Physical damage visible</label>
            <label className="checkbox-field"><input name="liquidDamage" type="checkbox" defaultChecked={Number(item?.liquid_damage || 0) === 1} /> Liquid damage suspected</label>
            <FormField label="Device password (optional, stored encrypted)" name="devicePassword" type="password" autoComplete="off"
              value="" placeholder={item?.has_device_password ? 'Leave blank to keep the saved password' : 'Only if the customer provided it'} />
            {Boolean(item?.has_device_password) && <label className="checkbox-field"><input name="clearDevicePassword" type="checkbox" /> Remove the saved device password</label>}
            <FormField label="Internal notes" name="notes" value={item?.notes} />
          </div>
          <p className="muted">Device passwords are encrypted on this computer and are only shown to managers when needed.</p>
        </section>
        <section className="wizard-step" hidden={repairStep !== 2}>
          <div className="form-grid">
            <Select label="Photo category for new photos" name="stagedPhotoCategory" value={stagedCategory} onChange={setStagedCategory} options={photoCategories} />
            <Field label="Add device photos" type="file" name="repairPhotoFiles" accept="image/jpeg,image/png,image/webp" multiple
              onChange={event => void addStagedPhotos(event.currentTarget.files)} />
          </div>
          <p className="muted">Photos are resized automatically for storage while keeping repair detail visible. You can add more later in the job&apos;s Photos tab.</p>
          {stagedPhotos.length > 0 && <div className="staged-photos">{stagedPhotos.map(photo =>
            <figure key={photo.id}><img src={photo.image} alt={photo.category} />
              <figcaption>{photo.category}</figcaption>
              <button type="button" className="button secondary" onClick={() => setStagedPhotos(rows => rows.filter(row => row.id !== photo.id))}>Remove</button></figure>)}</div>}
        </section>
        <section className="wizard-step" hidden={repairStep !== 3}>
          <div className="form-grid">
            <FormField label="Assigned technician" name="technician" value={item?.technician} />
            <FormField label="Expected completion" name="expectedDate" type="date" value={item?.expected_date} />
            <FormField label="Estimated cost (Rs.)" name="estimatedCost" type="number" min="0" step=".01" value={item?.estimated_cost ?? 0} />
            <FormField label="Labour charge (Rs.)" name="labour" type="number" min="0" step=".01" value={Number(item?.labour_minor || 0)/100} />
            <FormField label="Final cost (Rs.)" name="finalCost" type="number" min="0" step=".01" value={item?.final_cost ?? 0} />
            <FormField label="Warranty (months)" name="warrantyMonths" type="number" min="0" max="120" value={item?.warranty_months ?? 0} />
            {!item?.id && <><FormField label="Advance payment (Rs.)" name="advance" type="number" min="0" step=".01" value={0} />
              <Select label="Advance payment method" name="advanceMethod" options={methods} /></>}
          </div>
        </section>
        <section className="wizard-step" hidden={repairStep !== 4}>
          <dl className="details-grid">
            <div><dt>Customer</dt><dd>{customerSel === 'new' ? 'New customer (details from step 1)' : customers.find(row => String(row.id) === customerSel)?.name || 'Walk-in / unassigned'}</dd></div>
            <div><dt>Photos to attach</dt><dd>{stagedPhotos.length}</dd></div>
            <div><dt>Category & priority</dt><dd>{String(item?.repair_category || 'General')} · {String(item?.priority || 'Normal')}</dd></div>
          </dl>
          {Boolean(item?.id) && <div className="form-grid">
            <Select label="Status" name="status" defaultValue={String(item?.status || '')} options={repairStatuses} />
            {manager(role) && <label className="checkbox-field"><input name="allowCredit" type="checkbox" /> Authorize an unpaid balance on delivery</label>}
          </div>}
          <p className="muted">Review the earlier steps, then save. You can go back with the Back button without losing entries.</p>
        </section>
      </>}
      <InlineError message={issue || error} />
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={event => event.currentTarget.closest('dialog')?.requestClose()}>Cancel</button>
        {kind === 'repair' && repairStep > 0 && <button type="button" className="button secondary" onClick={() => setRepairStep(step => step - 1)}>Back</button>}
        {kind === 'repair' && repairStep < repairSteps.length - 1
          ? <button type="button" className="button primary" disabled={photosBusy} onClick={advanceStep}>Next: {repairSteps[repairStep + 1]}</button>
          : <Save busy={busy || photosBusy} />}
      </div>
    </form>
  </Modal>
}

function FormField({ label, name, type = 'text', required = false, value, ...props }: { label: string; name: string; type?: string; required?: boolean; value?: unknown; [key: string]: unknown }) {
  return <label className="field"><span>{label}{required && <i> *</i>}</span><input name={name} type={type} required={required} defaultValue={value == null ? '' : String(value)} {...props} /></label>
}

function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <div className="empty-state"><div>{icon}</div><strong>{title}</strong><span>{text}</span></div>
}

export default App
