const crypto = require('node:crypto')
const { registerRepairs } = require('./repairs.cjs')
const { registerCommerce } = require('./commerce.cjs')
const { registerInsights } = require('./insights.cjs')
const { registerDocuments } = require('./documents.cjs')

const minor = (value, label = 'amount') => {
  const parsed = Number(value)
  const amount = Math.round(parsed * 100)
  if (!Number.isFinite(parsed) || !Number.isSafeInteger(amount) || amount < 0 || parsed < 0 || amount > 100_000_000_000) {
    throw new Error(`Invalid ${label}`)
  }
  return amount
}
const integer = (value, label, min = 1, max = 1_000_000_000) => {
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error(`Invalid ${label}`)
  return parsed
}
const paymentMethod = (value, credit = false, amount = 0) => {
  if (['Cash', 'Card', 'Bank transfer'].includes(value) || (credit && value === 'Credit' && amount === 0)) return value
  throw new Error('Select a valid payment method')
}
const imageData = value => {
  if (typeof value !== 'string' || value.length > 2_500_000 || (value && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(value))) {
    throw new Error('Select a PNG, JPEG or WebP image smaller than 1.8 MB')
  }
  return value
}
const localDay = (time = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(time)
const checkedDate = (value, label) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Enter a valid ${label}`)
  const date = new Date(value + 'T00:00:00Z')
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw new Error(`Enter a valid ${label}`)
  return value
}
const addMonths = (day, months) => {
  const date = new Date(day + 'T00:00:00Z')
  const desiredDay = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(desiredDay, lastDay))
  return date.toISOString().slice(0, 10)
}
const addDays = (day, days) => {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + Number(days || 0))
  return date.toISOString().slice(0, 10)
}
const warrantyExpiry = (day, months = 0, days = 0) => addDays(addMonths(day, Number(months || 0)), Number(days || 0))
const phoneKey = value => {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('94') && digits.length >= 11) return '0' + digits.slice(2)
  if (digits.length === 9 && !digits.startsWith('0')) return '0' + digits
  return digits
}
const phoneInternational = value => {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return ''
  return digits.startsWith('0') ? '94' + digits.slice(1) : digits.length === 9 ? '94' + digits : digits
}
const PHOTO_CATEGORIES = ['Received Condition', 'Device Front', 'Device Back', 'Screen Condition', 'Damage', 'Serial Number',
  'Internal Components', 'Diagnosis', 'Repair Process', 'Before Repair', 'After Repair', 'Final Testing', 'Other']
const ASSIGNMENT_STATUSES = ['Assigned', 'Sent to Technician', 'Accepted', 'Under Diagnosis', 'Quotation Received',
  'Approved', 'Repairing', 'Completed', 'Returned']
const REPAIR_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent']
const DEFAULT_WARRANTY_TERMS = 'Covers manufacturing defects under normal use. Physical damage, liquid damage, misuse, unauthorized opening or repair, and consumable wear are excluded. Please retain this invoice for every warranty claim.'
const WARRANTY_TYPES = ['Parts & Labour', 'Parts Only', 'Labour Only', 'Manufacturer Warranty', 'Shop Warranty', 'Repair Workmanship', 'No Warranty']
const reference = prefix => `${prefix}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
const manage = ['owner', 'admin']
const service = [...manage, 'technician']
const sales = [...manage, 'cashier']
const staff = [...sales, 'technician']

function registerExtensions(context) {
  const { getDb, text, now, audit } = context
  const run = (sql, ...params) => getDb().prepare(sql).run(...params)
  const tx = callback => getDb().transaction(callback)()
  const required = (value, label, max) => {
    const result = text(value ?? '', label, max)
    if (!result) throw new Error(`Enter ${label}`)
    return result
  }
  const movement = (productId, delta, reason, ref) => {
    run('UPDATE products SET quantity=quantity+?,updated_at=? WHERE id=?', delta, now(), productId)
    run('INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at) VALUES (?,?,?,?,?)',
      productId, delta, reason, ref, now())
  }
  const api = { ...context, run, tx, required, movement, minor, integer, paymentMethod, localDay, checkedDate, addMonths, addDays, warrantyExpiry, phoneKey, phoneInternational, PHOTO_CATEGORIES, ASSIGNMENT_STATUSES, REPAIR_PRIORITIES, DEFAULT_WARRANTY_TERMS, WARRANTY_TYPES, reference, manage, service, sales, staff }
  const repairs = registerRepairs(api)
  const commerce = registerCommerce({ ...api, ...repairs })
  const insights = registerInsights({ ...api, ...repairs, ...commerce })
  registerDocuments({ ...api, ...repairs, ...commerce, ...insights })
  context.register('users:active', ['owner'], ({ id, active }) => tx(() => {
    const userId = integer(id, 'staff ID')
    if (typeof active !== 'boolean') throw new Error('Invalid account status')
    const changed = run("UPDATE users SET active=? WHERE id=? AND role<>'owner'", Number(active), userId)
    if (!changed.changes) throw new Error('Staff account not found')
    if (!active) context.auth.revokeAccount(userId)
    audit(active ? 'Staff account enabled' : 'Staff account disabled', String(userId))
    return true
  }))
}

module.exports = { registerExtensions, minor, paymentMethod, imageData, localDay, addMonths, addDays, warrantyExpiry, phoneKey, phoneInternational, PHOTO_CATEGORIES, ASSIGNMENT_STATUSES, REPAIR_PRIORITIES, DEFAULT_WARRANTY_TERMS, WARRANTY_TYPES }
