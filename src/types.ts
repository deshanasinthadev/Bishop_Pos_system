export type Role = 'owner' | 'admin' | 'cashier' | 'technician'
export type Row = Record<string, unknown>
export type FeaturePage = 'quotes' | 'diagnostics' | 'quality' | 'warranties' | 'cash' | 'activity' | 'restock' | 'prices' | 'hardware'
export interface CustomerDisplayState {
  mode: 'welcome' | 'checkout' | 'complete'
  branding: { name: string; tagline: string; phone: string }
  items: { name: string; quantity: number; unitPrice: number }[]
  subtotal: number; discount: number; serviceCharge: number; total: number
  paymentMethod: string; paidAmount: number; change: number; invoiceNo: string
}
export interface HardwareSettings extends Record<string, string | undefined> {
  scannerEnabled?: string; autoPrintReceipt?: string; receiptSize?: string; thermalPrinter?: string
  customerDisplayEnabled?: string; customerDisplayFullscreen?: string; customerDisplayId?: string
}
export interface DisplayInfo { id: string; label: string; isPrimary: boolean; width: number; height: number }
export interface PrinterInfo { name: string; displayName: string; description: string; isDefault: boolean; status: number | null }
export interface SearchHit { id: number; title: string; detail: string; kind: 'Product' | 'Customer' | 'Invoice' | 'Repair'; category?: string }
export interface Restock {
  recommendations: { id: number; name: string; sku: string; quantity: number; recommend: number; cost: number; priority: string }[]
  missing: string[]; budget: number; spent: number; remaining: number
}
export interface QuoteLine { kind: string; productId: number | null; description: string; unitMinor: number; quantity: number }
export interface Revision { revision: number; lines: QuoteLine[]; notes: string; total_minor: number; discount_minor: number; created_at: string; estimated_days?: number; warranty_months?: number }
export interface RepairPhoto { id: number; image: string; category: string; description: string; created_at: string; updated_at?: string }
export interface AssignmentEvent { id: number; status: string; details: string; user?: string; created_at: string }
export interface AssignmentRecord extends Row {
  id: number; repair_id: number; technician_name: string; center_name: string; phone: string; whatsapp_number: string
  status: string; description: string; expected_date: string; agreed_cost: number; agreed_cost_minor: number
  include_customer_contact: number; diagnosis: string; quotation_notes: string; required_parts: string
  repair_notes: string; completed_work: string; final_cost: number | null; sent_at?: string; accepted_at?: string; completed_at?: string
  events: AssignmentEvent[]
}
export interface RepairService extends Row {
  id: number; code: string; name: string; category: string; standard_price_minor: number; min_price_minor: number
  max_price_minor: number; duration_minutes: number; notes: string; active: number
}
export interface PricePreviewRow {
  rowNo?: number; row_no?: number; entityKey?: string; entity_key?: string; label: string; action: string; status: string
  errors: string[]; old: Row; next: Row
}
export interface PriceBatch {
  id: number; kind: string; source_name: string; status: string; applied_at?: string; created_at: string; user?: string
  summary: Row & { result?: { updated: number; created: number; failed: number; failures: string[] } }
  rows?: PricePreviewRow[]
}
export interface Quote {
  id: number; quote_no: string; customer_id: number; repair_id: number | null; customer: string; expires_on: string
  status: string; revision: Revision; revisions: Revision[]; events: Row[]
}
export interface SaleDetail extends Sale {
  netTotal: number; netPaid: number; subtotal: number; discount: number; service_charge: number
  phone?: string; whatsapp_number?: string
  items: { id: number; product_id?: number; name: string; quantity: number; unit_price: number; discount: number; returned: number;
    brand?: string; model?: string; sku?: string; serial_numbers?: string[]; serialNumbers?: string[] }[]
  payments: Row[]; returns: Row[]; warranties?: Row[]
}
export interface WarrantyRecord extends Row {
  id: number; warranty_code?: string; kind: string; description: string; serial_number?: string; quantity?: number
  brand?: string; model?: string; product?: string; customer?: string; phone?: string; invoice_no?: string; job_no?: string
  starts_on: string; ends_on: string; duration_months?: number; duration_days?: number; warranty_type?: string
  warranty_status?: string; status?: string; terms?: string
}
export interface CustomerProfile {
  customer: Customer & { spending: number }
  summary: { purchases: number; totalSpending: number; totalPaid: number; outstanding: number; activeWarranties: number; expiredWarranties: number; serviceWarranties: number; repairs: number }
  invoices: SaleDetail[]; items: Row[]; warranties: WarrantyRecord[]; repairs: Row[]; payments: Row[]; repairPayments: Row[]
}
export interface RepairDetail extends Repair {
  parts: Row[]; checklist: string[]; quality: (Row & { results: Record<string, string> })[]
  events: Row[]; payments: Row[]; photos: RepairPhoto[]; warranties: Row[]
  assignments: AssignmentRecord[]; whatsapp_number?: string | null; address?: string | null
}

export interface User {
  id: number
  name: string
  username: string
  role: Role
}

export interface SignInChallenge {
  id: number
  name: string
  username: string
  pinLength: 4 | 6 | null
  blockedUntil: number
  workspaceLocked: boolean
}

export interface AuthStatus {
  needsSetup: boolean
  user: User | null
  challenge: SignInChallenge | null
  version: string
  schemaVersion?: number
  dbColumnsAdded?: number
  rememberAvailable: boolean
  emailAvailable: boolean
  pinLoginAvailable: boolean
}

export interface AccountSecurity {
  email: string | null
  pendingEmail: string | null
  pinLength: 4 | 6 | null
  autoLockMinutes: number
  rememberAvailable: boolean
  emailAvailable: boolean
  devices: { id: string; device_name: string; last_used_at: string; expires_at: string; current: boolean }[]
}

export interface Product {
  id: number
  name: string
  sku: string
  barcode: string | null
  category: string
  brand: string
  model: string
  buying_price: number | null
  image: string
  on_hand: number
  description: string
  selling_price: number
  wholesale_price: number
  quantity: number
  min_quantity: number
  warranty_months: number
  warranty_days: number
  warranty_type: string
  location: string
  updated_at: string
}

export interface Customer {
  id: number
  name: string
  phone: string
  whatsapp_number?: string
  email: string
  address: string
  notes: string
  spending: number
}

export interface Sale {
  id: number
  invoice_no: string
  customer: string | null
  total: number
  paid: number
  payment_method: string
  created_at: string
}

export interface Repair {
  id: number
  job_no: string
  customer_id: number | null
  customer: string | null
  phone: string | null
  device_type: string
  brand: string
  model: string
  serial_number: string
  reported_fault: string
  diagnosis: string
  status: string
  estimated_cost: number
  advance: number
  paid: number
  final_cost: number
  technician: string
  expected_date: string
  notes: string
  physical_condition: string
  accessories: string
  labour_minor: number
  warranty_months: number
  reported_issues?: string
  physical_damage?: number
  liquid_damage?: number
  repair_category?: string
  priority?: string
  has_device_password?: boolean
  photo_count?: number
  assignment_status?: string | null
  whatsapp_number?: string | null
  created_at: string
}

export interface Summary {
  revenue: number | null
  todayRevenue: number | null
  monthlyRevenue: number | null
  paid: number | null
  transactions: number | null
  expenses: number | null
  grossProfit: number | null
  operatingProfit: number | null
  products: number
  stock_value: number | null
  low_stock: number
  out_of_stock: number
  active: number | null
  completed: number | null
  pending: number | null
  series: { day: string; revenue: number; expenses: number | null }[]
  recent: Sale[]
  recentRepairs: Repair[]
  ready: Repair[]
  low: { id: number; name: string; category: string; quantity: number; min_quantity: number }[]
  owing: { id: number; invoice_no: string; kind: string; customer: string; balance: number }[]
  repairStatuses: { status: string; count: number }[]
  bestSellers: { id: number; name: string; units: number }[]
  warranties?: { total: number; active: number; expiringSoon: number; expired: number; underService: number; claims: number; noWarranty: number }
  expiringWarranties?: Row[]
  recentWarrantyClaims?: Row[]
}

export interface BishopApi {
  request<T>(channel: string, payload?: Row): Promise<T>
  onCustomerDisplay(callback: (state: CustomerDisplayState) => void): () => void
  onLock(callback: (challenge: SignInChallenge | null) => void): () => void
  onPasswordRequired(callback: () => void): () => void
  authStatus(): Promise<AuthStatus>
  setupOwner(payload: { name: string; username: string; password: string; email?: string }): Promise<User>
  login(payload: { username: string; password: string; remember?: boolean }): Promise<User>
  logout(): Promise<boolean>
  listUsers(): Promise<Record<string, unknown>[]>
  createUser(payload: { name: string; username: string; password: string; role: Role; email?: string }): Promise<boolean>
  dashboard(payload: { from: string; to: string }): Promise<Summary>
  listProducts(payload: { search: string; category: string }): Promise<Product[]>
  saveProduct(payload: Record<string, unknown>): Promise<boolean>
  adjustStock(payload: { id: number; delta: number; reason: string }): Promise<boolean>
  archiveProduct(payload: { id: number }): Promise<boolean>
  listCustomers(payload: { search: string }): Promise<Customer[]>
  saveCustomer(payload: Record<string, unknown>): Promise<boolean>
  listSuppliers(): Promise<Record<string, unknown>[]>
  saveSupplier(payload: Record<string, unknown>): Promise<boolean>
  listPurchases(): Promise<Record<string, unknown>[]>
  createPurchase(payload: { supplierId: number; paid?: number; method?: string; items: { productId: number; quantity: number; unitCost: number }[] }): Promise<{ reference: string; total: number }>
  listSales(payload: { search: string; from?: string; to?: string }): Promise<Sale[]>
  createSale(payload: {
    customerId: number | null
    checkoutKey?: string
    heldId?: number | null
    discount: number
    serviceCharge: number
    items: { productId: number; quantity: number; discount: number; serialNumbers?: string[];
      warrantyMonths?: number; warrantyDays?: number; warrantyType?: string; warrantyTerms?: string }[]
    payments: { method: string; amount: number }[]
  }): Promise<{ id: number; invoiceNo: string; total: number; paid: number; balance: number; warrantiesCreated?: number; warrantyCodes?: string[] }>
  listCredits(): Promise<Record<string, unknown>[]>
  receiveCredit(payload: { saleId: number; method: string; amount: number }): Promise<number>
  listRepairs(payload: { search: string }): Promise<Repair[]>
  saveRepair(payload: Record<string, unknown>): Promise<string | boolean>
  listExpenses(): Promise<Record<string, unknown>[]>
  saveExpense(payload: Record<string, unknown>): Promise<boolean>
  getSettings(): Promise<Record<string, string>>
  saveSettings(payload: { values: Record<string, string> }): Promise<boolean>
  reportSummary(payload: { from: string; to: string }): Promise<Record<string, number>>
  stockMovements(payload: { productId: number }): Promise<Record<string, unknown>[]>
  activityLog(): Promise<Record<string, unknown>[]>
  createBackup(): Promise<boolean>
}

declare global {
  interface Window {
    bishop: BishopApi
  }
}
