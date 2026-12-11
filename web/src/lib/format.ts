import type { Job, JobStatus, Lang, Product } from './types'

const nf = new Intl.NumberFormat('en-LK', { maximumFractionDigits: 0 })

export const money = (value: number, lang: Lang = 'en') => {
  const n = nf.format(Math.max(0, Math.round(value || 0)))
  return lang === 'si' ? `රු. ${n}` : `Rs ${n}`
}

/** Compact price for tight cards: "12,500" → 12.5k, "28,900" → 28.9k. */
export const cardPrice = (value: number) => {
  const n = Math.max(0, Math.round(value || 0))
  if (n < 10_000) return new Intl.NumberFormat('en-LK').format(n)
  if (n < 100_000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`
  return `${(n / 1000).toFixed(0)}k`
}

export const shortMoney = (value: number) => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`
  return String(Math.round(value || 0))
}

export const fmtDate = (iso: string | null | undefined, lang: Lang = 'en') => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(lang === 'si' ? 'si-LK' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  })
}

export const fmtDateLong = (iso: string | null | undefined, lang: Lang = 'en') => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(lang === 'si' ? 'si-LK' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export const fmtRelative = (iso: string | null | undefined, lang: Lang = 'en') => {
  if (!iso) return '—'
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return '—'
  const diff = Date.now() - then
  const mins = Math.round(diff / 60000)
  if (mins < 1) return lang === 'si' ? 'දැන්' : 'just now'
  if (mins < 60) return lang === 'si' ? `මිනිත්තු ${mins}ට පෙර` : `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return lang === 'si' ? `පැය ${hrs}ට පෙර` : `${hrs}h ago`
  const days = Math.round(hrs / 24)
  if (days < 30) return lang === 'si' ? `දින ${days}ට පෙර` : `${days}d ago`
  return fmtDate(iso, lang)
}

export const progressOf = (job: Job) => {
  const total = job.milestones.length || 1
  const done = job.milestones.filter((m) => m.done).length
  return { done, total, pct: Math.round((done / total) * 100) }
}

export const currentStep = (job: Job) => {
  const idx = job.milestones.findIndex((m) => !m.done)
  return idx === -1 ? job.milestones.length : idx
}

export const statusOrder: JobStatus[] = ['queued', 'in_progress', 'waiting', 'done']

export const statusLabelKey = (s: JobStatus) =>
  s === 'done' ? 'track.done' : s === 'in_progress' ? 'track.inProgress' : s === 'waiting' ? 'track.waiting' : 'track.pending'

export const stockState = (p: Product) => {
  if (p.stock <= 0) return 'out' as const
  if (p.stock <= 3) return 'low' as const
  return 'in' as const
}

export const priceBandOf = (price: number) => {
  if (price < 5000) return 'under' as const
  if (price < 15000) return 'mid' as const
  if (price < 40000) return 'high' as const
  return 'top' as const
}

/** Normalise a user-typed receipt number so "bt 1042" still finds "BT-1042". */
export const normaliseRef = (raw: string) => {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  const match = cleaned.match(/^([A-Z]{2,3})(\d{1,6})$/)
  if (match) return `${match[1]}-${match[2]}`
  return cleaned
}

export const ageDays = (iso: string) => {
  const d = new Date(iso).getTime()
  if (Number.isNaN(d)) return 0
  return Math.max(0, Math.floor((Date.now() - d) / 86_400_000))
}
