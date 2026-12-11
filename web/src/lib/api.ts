import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { demoJobs, demoProducts, demoProjects } from './demo-data'
import { normaliseRef } from './format'
import type { Job, Product, Project, Pulse } from './types'

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim()
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const supabaseConfigured = Boolean(url && key && /^https?:\/\//.test(url))

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      global: { headers: { 'x-application-name': 'bishop-technologies-web' } },
    })
  : null

/* ------------------------------------------------------------------ *
 * Local demo store
 * Keeps the whole product explorable (including the admin panel) when
 * Supabase credentials are not supplied. Writes persist in localStorage.
 * ------------------------------------------------------------------ */
const LS_JOBS = 'bishop-web-jobs-v1'
const LS_PRODUCTS = 'bishop-web-products-v1'
const LS_PROJECTS = 'bishop-web-projects-v1'

const read = <T,>(keyName: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(keyName)
    if (!raw) return structuredClone(fallback)
    return JSON.parse(raw) as T
  } catch {
    return structuredClone(fallback)
  }
}
const write = (keyName: string, value: unknown) => {
  try {
    localStorage.setItem(keyName, JSON.stringify(value))
  } catch {
    /* quota — demo only, ignore */
  }
}

let demoAuthUser: { email: string } | null = null
const LS_AUTH = 'bishop-web-demo-auth'

const readDemoAuth = () => {
  try {
    const raw = localStorage.getItem(LS_AUTH)
    demoAuthUser = raw ? (JSON.parse(raw) as { email: string }) : null
  } catch {
    demoAuthUser = null
  }
  return demoAuthUser
}
readDemoAuth()

export const isDemo = !supabaseConfigured

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (value: string) => UUID_RE.test(value)

/* ---------------------------- public reads ------------------------- */

const maskName = (name: string) => {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0) return 'Customer'
  const first = parts[0]
  const lastInitial = parts.length > 1 ? `${parts[parts.length - 1][0]}.` : ''
  return `${first} ${lastInitial}`.trim()
}

export const maskJob = (job: Job): Job => ({
  ...job,
  customer_name: maskName(job.customer_name),
})

export async function fetchJobs(): Promise<Job[]> {
  if (!supabase) {
    const local = read<Job[]>(LS_JOBS, demoJobs)
    return local.filter((j) => !j.hidden)
  }
  const { data, error } = await supabase.rpc('public_queue', { p_limit: 80 })
  if (error) throw error
  const rows = Array.isArray(data) ? data : []
  return rows.map((row) => normaliseJobRow(row as Record<string, unknown>))
}

function normaliseJobRow(row: Record<string, unknown>): Job {
  return {
    id: String(row.id ?? ''),
    kind: (row.kind as Job['kind']) || 'repair',
    ref: String(row.ref || ''),
    title: String(row.title || ''),
    title_si: String(row.title_si || row.title || ''),
    customer_name: String(row.customer_name || 'Customer'),
    device: String(row.device || ''),
    status: (row.status as Job['status']) || 'queued',
    milestones: Array.isArray(row.milestones) ? (row.milestones as Job['milestones']) : [],
    notes: Array.isArray(row.notes) ? (row.notes as Job['notes']) : [],
    received_at: String(row.received_at || new Date().toISOString()),
    due_at: row.due_at ? String(row.due_at) : null,
    completed_at: row.completed_at ? String(row.completed_at) : null,
    hidden: Boolean(row.hidden),
    updated_at: String(row.updated_at || new Date().toISOString()),
  }
}

export async function fetchProducts(): Promise<Product[]> {
  if (!supabase) {
    return read<Product[]>(LS_PRODUCTS, demoProducts).filter((p) => p.published)
  }
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('published', true)
    .order('featured', { ascending: false })
    .order('updated_at', { ascending: false })
  if (error) throw error
  return (data || []) as Product[]
}

export async function fetchProjects(): Promise<Project[]> {
  if (!supabase) {
    return read<Project[]>(LS_PROJECTS, demoProjects)
      .filter((p) => p.published)
      .sort((a, b) => a.sort - b.sort)
  }
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .eq('published', true)
    .order('sort', { ascending: true })
  if (error) throw error
  return (data || []) as Project[]
}

export function pulseFromJobs(jobs: Job[]): Pulse {
  const weekAgo = Date.now() - 7 * 86_400_000
  return {
    repairsOpen: jobs.filter((j) => j.kind === 'repair' && j.status !== 'done').length,
    buildsOpen: jobs.filter((j) => j.kind === 'project' && j.status !== 'done').length,
    doneThisWeek: jobs.filter((j) => j.status === 'done' && new Date(j.completed_at || j.updated_at).getTime() >= weekAgo)
      .length,
    updatedAt: jobs.reduce((latest, j) => (j.updated_at > latest ? j.updated_at : latest), ''),
  }
}

/**
 * Public receipt lookup. Goes through a security-definer RPC in Supabase so the
 * anon key never gets table access, and rate limiting can be applied server-side.
 */
export async function lookupJob(rawRef: string): Promise<Job | null> {
  const ref = normaliseRef(rawRef)
  if (!ref) return null
  if (!supabase) {
    const local = read<Job[]>(LS_JOBS, demoJobs)
    const hit = local.find((j) => normaliseRef(j.ref) === ref && !j.hidden)
    return hit ? maskJob(hit) : null
  }
  const { data, error } = await supabase.rpc('track_job', { p_ref: ref })
  if (error) {
    // Offline / unconfigured schema: degrade to the cached demo record so the
    // page still explains itself instead of throwing.
    const local = read<Job[]>(LS_JOBS, demoJobs)
    const hit = local.find((j) => normaliseRef(j.ref) === ref && !j.hidden)
    return hit ? maskJob(hit) : null
  }
  const row = Array.isArray(data) ? data[0] : data
  if (!row) return null
  return normaliseJobRow(row as Record<string, unknown>)
}

/* ------------------------------- admin ----------------------------- */

export const demoCredentials = { email: 'partner@bishoptechnologies.lk', password: 'bishop2026' }

export async function getSessionEmail(): Promise<string | null> {
  if (!supabase) return readDemoAuth()?.email ?? null
  const { data } = await supabase.auth.getSession()
  return data.session?.user.email ?? null
}

export async function signIn(email: string, password: string) {
  if (!supabase) {
    if (
      email.trim().toLowerCase() === demoCredentials.email &&
      password === demoCredentials.password
    ) {
      demoAuthUser = { email: demoCredentials.email }
      write(LS_AUTH, demoAuthUser)
      return { email: demoCredentials.email }
    }
    throw new Error('invalid')
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
  return { email: data.user?.email ?? null }
}

export async function signOut() {
  if (!supabase) {
    demoAuthUser = null
    try {
      localStorage.removeItem(LS_AUTH)
    } catch {
      /* ignore */
    }
    return
  }
  await supabase.auth.signOut()
}

export async function adminListJobs(): Promise<Job[]> {
  if (!supabase) return read<Job[]>(LS_JOBS, demoJobs)
  const { data, error } = await supabase.from('jobs').select('*').order('updated_at', { ascending: false })
  if (error) throw error
  return (data || []).map(normaliseJobRow)
}

export async function adminSaveJob(job: Job): Promise<Job> {
  const payload = {
    kind: job.kind,
    ref: job.ref,
    title: job.title,
    title_si: job.title_si,
    customer_name: job.customer_name,
    device: job.device,
    status: job.status,
    milestones: job.milestones,
    notes: job.notes,
    received_at: job.received_at,
    due_at: job.due_at,
    completed_at: job.completed_at,
    hidden: job.hidden,
    updated_at: new Date().toISOString(),
  }
  if (!supabase) {
    const all = read<Job[]>(LS_JOBS, demoJobs)
    const idx = all.findIndex((j) => j.id === job.id)
    const saved: Job = { ...job, updated_at: payload.updated_at }
    if (idx >= 0) all[idx] = saved
    else all.unshift(saved)
    write(LS_JOBS, all)
    return saved
  }
  const isNew = !isUuid(job.id)
  const query = isNew
    ? supabase.from('jobs').insert(payload).select().single()
    : supabase.from('jobs').update(payload).eq('id', job.id).select().single()
  const { data, error } = await query
  if (error) throw error
  return normaliseJobRow(data as Record<string, unknown>)
}

export async function adminDeleteJob(id: string) {
  if (!supabase) {
    const all = read<Job[]>(LS_JOBS, demoJobs).filter((j) => j.id !== id)
    write(LS_JOBS, all)
    return
  }
  const { error } = await supabase.from('jobs').delete().eq('id', id)
  if (error) throw error
}

export async function adminListProducts(): Promise<Product[]> {
  if (!supabase) return read<Product[]>(LS_PRODUCTS, demoProducts)
  const { data, error } = await supabase.from('products').select('*').order('updated_at', { ascending: false })
  if (error) throw error
  return (data || []) as Product[]
}

export async function adminSaveProduct(product: Product): Promise<Product> {
  const payload = {
    name: product.name,
    name_si: product.name_si,
    sku: product.sku,
    category: product.category,
    brand: product.brand,
    price: Math.max(0, Math.round(product.price)),
    stock: Math.max(0, Math.round(product.stock)),
    image_url: product.image_url,
    warranty: product.warranty,
    featured: product.featured,
    published: product.published,
    updated_at: new Date().toISOString(),
  }
  if (!supabase) {
    const all = read<Product[]>(LS_PRODUCTS, demoProducts)
    const idx = all.findIndex((p) => p.id === product.id)
    const saved: Product = { ...product, ...payload }
    if (idx >= 0) all[idx] = saved
    else all.unshift(saved)
    write(LS_PRODUCTS, all)
    return saved
  }
  const isNew = !isUuid(product.id)
  const query = isNew
    ? supabase.from('products').insert(payload).select().single()
    : supabase.from('products').update(payload).eq('id', product.id).select().single()
  const { data, error } = await query
  if (error) throw error
  return data as Product
}

export async function adminDeleteProduct(id: string) {
  if (!supabase) {
    write(LS_PRODUCTS, read<Product[]>(LS_PRODUCTS, demoProducts).filter((p) => p.id !== id))
    return
  }
  const { error } = await supabase.from('products').delete().eq('id', id)
  if (error) throw error
}

export async function adminSaveProject(project: Project): Promise<Project> {
  if (!supabase) {
    const all = read<Project[]>(LS_PROJECTS, demoProjects)
    const idx = all.findIndex((p) => p.id === project.id)
    if (idx >= 0) all[idx] = project
    else all.unshift(project)
    write(LS_PROJECTS, all)
    return project
  }
  const isNew = !isUuid(project.id)
  const payload = { ...project }
  delete (payload as Record<string, unknown>).id
  const query = isNew
    ? supabase.from('projects').insert(payload).select().single()
    : supabase.from('projects').update(payload).eq('id', project.id).select().single()
  const { data, error } = await query
  if (error) throw error
  return data as Project
}

export async function adminDeleteProject(id: string) {
  if (!supabase) {
    write(LS_PROJECTS, read<Project[]>(LS_PROJECTS, demoProjects).filter((p) => p.id !== id))
    return
  }
  const { error } = await supabase.from('projects').delete().eq('id', id)
  if (error) throw error
}

/** Keeps multiple open tabs / the shop POS in sync for demo mode. */
export const subscribeDemoChange = (cb: () => void) => {
  const handler = (e: StorageEvent) => {
    if (e.key && e.key.startsWith('bishop-web-')) cb()
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}

export const resetDemoData = () => {
  ;[LS_JOBS, LS_PRODUCTS, LS_PROJECTS].forEach((k) => {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  })
}
