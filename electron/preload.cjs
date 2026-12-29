const { contextBridge, ipcRenderer } = require('electron')

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload)
const features = new Set([
  'auth:activity', 'auth:password', 'auth:lock', 'auth:pinUnlock', 'auth:pinLogin', 'auth:pinSet', 'auth:pinRemove',
  'auth:reauthenticate', 'auth:settings', 'auth:autoLock', 'auth:deviceTrust', 'auth:deviceRemove',
  'auth:logoutAll', 'auth:emailSend', 'auth:emailVerify', 'auth:resetSend', 'auth:resetPassword',
  'users:active', 'search:global',
  'sales:detail', 'sales:return', 'sales:hold', 'sales:held', 'sales:resume', 'sales:discardHold',
  'repairs:detail', 'repairs:quality', 'repairs:part', 'repairs:payment',
  'repairs:photoAdd', 'repairs:photoUpdate', 'repairs:photoDelete', 'repairs:devicePassword',
  'repairs:assignmentSave', 'repairs:assignmentDetail', 'repairs:assignmentStatus',
  'repairs:whatsappShare', 'repairs:assignmentShare', 'repairs:shareHistory',
  'prices:services', 'prices:serviceSave', 'prices:export', 'prices:importPreview', 'prices:importApply',
  'prices:importBatch', 'prices:importBatches', 'prices:history',
  'hardware:get', 'hardware:set', 'displays:list', 'printers:list',
  'customerDisplay:update', 'customerDisplay:state', 'customerDisplay:open', 'customerDisplay:close', 'customerDisplay:status',
  'diagnostics:options', 'diagnostics:run', 'diagnostics:save',
  'quotes:list', 'quotes:detail', 'quotes:save', 'quotes:status', 'quotes:convert',
  'warranties:list', 'warranties:detail', 'warranties:create', 'warranties:update', 'warranties:claim', 'warranties:claimStatus', 'warranties:summary',
  'customers:profile', 'sales:whatsapp', 'sales:saveInvoiceFile', 'sales:showInvoiceFile', 'sales:openInvoicesFolder',
  'cash:state', 'cash:open', 'cash:close', 'purchases:payment',
  'assistant:ask', 'restock:recommend', 'documents:output', 'customers:whatsapp',
  'spreadsheet:export', 'spreadsheet:import', 'backup:list', 'backup:restore'
])

contextBridge.exposeInMainWorld('bishop', Object.freeze({
  request: (channel, payload) => {
    if (!features.has(channel)) throw new Error('Unsupported application action')
    return invoke(channel, payload)
  },
  onLock: (callback) => {
    const listener = (_event, challenge) => callback(challenge)
    ipcRenderer.on('auth:locked', listener)
    return () => ipcRenderer.removeListener('auth:locked', listener)
  },
  onCustomerDisplay: (callback) => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('customer-display:update', listener)
    return () => ipcRenderer.removeListener('customer-display:update', listener)
  },
  onPasswordRequired: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('auth:password-required', listener)
    return () => ipcRenderer.removeListener('auth:password-required', listener)
  },
  authStatus: () => invoke('auth:status'),
  setupOwner: (payload) => invoke('auth:setup', payload),
  login: (payload) => invoke('auth:login', payload),
  logout: () => invoke('auth:logout'),
  listUsers: () => invoke('users:list'),
  createUser: (payload) => invoke('users:create', payload),
  dashboard: (payload) => invoke('dashboard:summary', payload),
  listProducts: (payload) => invoke('products:list', payload),
  saveProduct: (payload) => invoke('products:save', payload),
  adjustStock: (payload) => invoke('products:adjust', payload),
  archiveProduct: (payload) => invoke('products:archive', payload),
  listCustomers: (payload) => invoke('customers:list', payload),
  saveCustomer: (payload) => invoke('customers:save', payload),
  listSuppliers: () => invoke('suppliers:list'),
  saveSupplier: (payload) => invoke('suppliers:save', payload),
  listPurchases: () => invoke('purchases:list'),
  createPurchase: (payload) => invoke('purchases:create', payload),
  listSales: (payload) => invoke('sales:list', payload),
  createSale: (payload) => invoke('sales:create', payload),
  listCredits: () => invoke('credits:list'),
  receiveCredit: (payload) => invoke('credits:receive', payload),
  listRepairs: (payload) => invoke('repairs:list', payload),
  saveRepair: (payload) => invoke('repairs:save', payload),
  listExpenses: () => invoke('expenses:list'),
  saveExpense: (payload) => invoke('expenses:save', payload),
  getSettings: () => invoke('settings:get'),
  saveSettings: (payload) => invoke('settings:save', payload),
  reportSummary: (payload) => invoke('reports:summary', payload),
  stockMovements: (payload) => invoke('stock:movements', payload),
  activityLog: () => invoke('audit:list'),
  createBackup: () => invoke('backup:create')
}))
