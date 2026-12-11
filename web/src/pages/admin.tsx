import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react'
import { useApp } from '../lib/store'
import {
  adminDeleteJob,
  adminDeleteProduct,
  adminListJobs,
  adminListProducts,
  adminSaveJob,
  adminSaveProduct,
  demoCredentials,
  getSessionEmail,
  signIn,
  signOut,
} from '../lib/api'
import { fmtDate, normaliseRef, progressOf } from '../lib/format'
import type { Job, JobStatus, Product } from '../lib/types'
import { WhatsAppIcon, waLink } from '../components/brand'
import { StatusPill } from '../components/job'

type Tab = 'repairs' | 'store' | 'pulse'

const emptyJob = (kind: 'repair' | 'project'): Job => ({
  id: `new-${Date.now()}`,
  kind,
  ref: '',
  title: '',
  title_si: '',
  customer_name: '',
  device: '',
  status: 'queued',
  milestones: (kind === 'repair'
    ? ['Device received', 'Diagnosis complete', 'Quote approved', 'Parts replaced', 'Stress tested', 'Ready for pickup']
    : ['Discovery call', 'Scope approved', 'Design signed off', 'Development', 'Client review', 'Live launch']
  ).map((title) => ({ title, title_si: '', done: false, at: null })),
  notes: [],
  received_at: new Date().toISOString(),
  due_at: null,
  completed_at: null,
  hidden: false,
  updated_at: new Date().toISOString(),
})

const emptyProduct = (): Product => ({
  id: `new-${Date.now()}`,
  name: '',
  name_si: '',
  sku: '',
  category: 'Accessories',
  brand: '',
  price: 0,
  stock: 0,
  image_url: null,
  warranty: '',
  featured: false,
  published: true,
  updated_at: new Date().toISOString(),
})

export default function AdminPage() {
  const { t, demo, refresh, jobs: publicJobs } = useApp()
  const [email, setEmail] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)
  const [tab, setTab] = useState<Tab>('repairs')
  const [jobs, setJobs] = useState<Job[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [search, setSearch] = useState('')
  const [editingJob, setEditingJob] = useState<Job | null>(null)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [j, p] = await Promise.all([adminListJobs(), adminListProducts()])
      setJobs(j)
      setProducts(p)
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : t('admin.saveFailed') })
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void (async () => {
      const current = await getSessionEmail()
      setEmail(current)
      setChecking(false)
      if (current) await loadAll()
    })()
  }, [loadAll])

  const flash = (kind: 'ok' | 'error', text: string) => {
    setNotice({ kind, text })
    window.setTimeout(() => setNotice(null), 3200)
  }

  const handleSignOut = async () => {
    await signOut()
    setEmail(null)
    setJobs([])
    setProducts([])
  }

  const persistJob = async (job: Job, options?: { closeEditor?: boolean; silent?: boolean }) => {
    setBusy(true)
    try {
      const saved = await adminSaveJob({
        ...job,
        completed_at: job.status === 'done' ? job.completed_at || new Date().toISOString() : null,
      })
      setJobs((prev) => {
        const exists = prev.some((j) => j.id === saved.id)
        return exists ? prev.map((j) => (j.id === saved.id ? saved : j)) : [saved, ...prev]
      })
      if (options?.closeEditor !== false) setEditingJob(null)
      await refresh()
      if (!options?.silent) flash('ok', t('common.saved'))
    } catch (e) {
      flash('error', e instanceof Error ? e.message : t('admin.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const persistProduct = async (product: Product) => {
    setBusy(true)
    try {
      const saved = await adminSaveProduct(product)
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === saved.id)
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev]
      })
      setEditingProduct(null)
      await refresh()
      flash('ok', t('common.saved'))
    } catch (e) {
      flash('error', e instanceof Error ? e.message : t('admin.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const quickStatus = async (job: Job, status: JobStatus) => {
    await persistJob({ ...job, status }, { closeEditor: false })
  }

  const removeJob = async (job: Job) => {
    if (!window.confirm(t('admin.deleteConfirm'))) return
    try {
      await adminDeleteJob(job.id)
      setJobs((prev) => prev.filter((j) => j.id !== job.id))
      await refresh()
      flash('ok', t('common.saved'))
    } catch (e) {
      flash('error', e instanceof Error ? e.message : t('admin.saveFailed'))
    }
  }

  const removeProduct = async (product: Product) => {
    if (!window.confirm(t('admin.deleteConfirm'))) return
    try {
      await adminDeleteProduct(product.id)
      setProducts((prev) => prev.filter((p) => p.id !== product.id))
      await refresh()
      flash('ok', t('common.saved'))
    } catch (e) {
      flash('error', e instanceof Error ? e.message : t('admin.saveFailed'))
    }
  }

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return jobs
      .filter((j) => (tab === 'repairs' ? j.kind === 'repair' : tab === 'store' ? false : true))
      .filter((j) =>
        !q
          ? true
          : j.ref.toLowerCase().includes(q) ||
            j.title.toLowerCase().includes(q) ||
            j.customer_name.toLowerCase().includes(q) ||
            j.device.toLowerCase().includes(q),
      )
  }, [jobs, search, tab])

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((p) =>
      !q ? true : p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q),
    )
  }, [products, search])

  if (checking) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <RefreshCw className="animate-spin text-emerald-deep" size={22} />
      </div>
    )
  }

  if (!email) {
    return <SignInCard onSignedIn={(value) => { setEmail(value); void loadAll() }} />
  }

  const openRepairs = jobs.filter((j) => j.kind === 'repair' && j.status !== 'done').length
  const openProjects = jobs.filter((j) => j.kind === 'project' && j.status !== 'done').length

  return (
    <div className="page-enter min-h-[80vh] bg-mist/40 pb-16">
      <div className="border-b border-line bg-white">
        <div className="wrap py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">{t('nav.admin')}</p>
              <h1 className="mt-1.5 text-[24px] sm:text-[28px]">{t('admin.title')}</h1>
              <p className="mt-1 text-[12.5px] text-slate-body">{t('admin.lead')}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-line bg-mist px-3 py-1.5 text-[11px] text-slate-body sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-bright" />
                {t('admin.session')} {email}
              </span>
              <button type="button" onClick={() => void loadAll()} className="btn btn-ghost btn-sm" aria-label={t('common.retry')}>
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>
              <button type="button" onClick={() => void handleSignOut()} className="btn btn-ghost btn-sm">
                <LogOut size={14} />
                {t('admin.signOut')}
              </button>
            </div>
          </div>

          {demo && (
            <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-[#fde7c1] bg-[#fffcf6] px-3 py-2.5 text-[11.5px] text-[#8a5b12]">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>{t('admin.demoMode')}</span>
            </div>
          )}

          <div className="mt-4 flex gap-1 overflow-x-auto no-scrollbar">
            {([
              ['repairs', t('admin.tabRepairs'), Wrench],
              ['store', t('admin.tabStore'), Package],
              ['pulse', t('admin.tabPulse'), Sparkles],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setTab(id); setSearch('') }}
                aria-pressed={tab === id}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] transition-all duration-200 ${
                  tab === id ? 'bg-ink text-white' : 'bg-mist text-slate-body hover:bg-mist-deep'
                }`}
                style={{ fontWeight: 620 }}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="wrap py-6">
        {notice && (
          <div
            className={`mb-4 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px] ${
              notice.kind === 'ok' ? 'bg-mint text-emerald-deep' : 'bg-[#fdeceb] text-[#a63a2f]'
            }`}
          >
            {notice.kind === 'ok' ? <Check size={14} /> : <AlertTriangle size={14} />}
            {notice.text}
          </div>
        )}

        {tab === 'pulse' ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label={t('admin.pulseCount')} value={openRepairs} />
            <StatCard label={t('admin.pulseBuilds')} value={openProjects} />
            <StatCard label={t('pulse.doneWeek')} value={jobs.filter((j) => j.status === 'done').length} />
            <div className="rounded-[18px] border border-line bg-white p-4 sm:col-span-3">
              <p className="text-[12.5px] text-slate-body">{t('admin.pulseAuto')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                  <WhatsAppIcon size={15} />
                  {t('common.whatsapp')}
                </a>
                <button type="button" onClick={() => void refresh()} className="btn btn-quiet btn-sm">
                  <RefreshCw size={14} />
                  {t('common.retry')}
                </button>
              </div>
            </div>
            <div className="rounded-[18px] border border-line bg-white p-4 sm:col-span-3">
              <p className="text-[12.5px] text-ink" style={{ fontWeight: 640 }}>{t('admin.tipTitle')}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-slate-body">{t('admin.tipBody')}</p>
              <pre className="mt-3 overflow-x-auto rounded-xl bg-ink px-3.5 py-3 font-mono text-[10.5px] leading-relaxed text-emerald-bright/90">
{`update public.jobs
set status = 'done',
    milestones = jsonb_set(milestones, '{5,done}', 'true')
where ref = 'BT-1042';`}
              </pre>
              <p className="mt-2 text-[10.5px] text-muted">{publicJobs.length} public records · {jobs.length} total</p>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('admin.search')}
                  aria-label={t('admin.search')}
                  className="field pl-10 text-[13.5px]"
                  style={{ minHeight: 44 }}
                />
              </div>
              {tab === 'repairs' && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => setEditingJob(emptyJob('repair'))} className="btn btn-primary btn-sm flex-1 sm:flex-none">
                    <Plus size={14} />
                    {t('admin.newRepair')}
                  </button>
                  <button type="button" onClick={() => setEditingJob(emptyJob('project'))} className="btn btn-ghost btn-sm flex-1 sm:flex-none">
                    <Plus size={14} />
                    {t('admin.newProject')}
                  </button>
                </div>
              )}
              {tab === 'store' && (
                <button type="button" onClick={() => setEditingProduct(emptyProduct())} className="btn btn-primary btn-sm">
                  <Plus size={14} />
                  {t('admin.newItem')}
                </button>
              )}
            </div>

            {tab === 'repairs' ? (
              <div className="space-y-2">
                {filteredJobs.map((job) => (
                  <JobAdminRow
                    key={job.id}
                    job={job}
                    busy={busy}
                    onEdit={() => setEditingJob(job)}
                    onDelete={() => void removeJob(job)}
                    onQuick={(status) => void quickStatus(job, status)}
                  />
                ))}
                {filteredJobs.length === 0 && <EmptyState text={t('admin.empty')} onCreate={() => setEditingJob(emptyJob('repair'))} />}
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.map((product) => (
                  <div key={product.id} className="rounded-[16px] border border-line bg-white p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-tabular text-[10px] text-muted">{product.sku}</p>
                        <p className="mt-0.5 line-clamp-2 text-[13px] text-ink" style={{ fontWeight: 610 }}>{product.name || '—'}</p>
                        <p className="mt-0.5 text-[10.5px] text-muted">{product.category} · {product.brand}</p>
                      </div>
                      <span className={`pill shrink-0 ${product.stock > 3 ? 'pill-mint' : product.stock > 0 ? 'pill-amber' : 'bg-[#fdeceb] text-[#a63a2f]'}`}>
                        {product.stock}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between">
                      <p className="font-tabular text-[14px] text-ink" style={{ fontWeight: 680 }}>Rs {product.price.toLocaleString('en-LK')}</p>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => setEditingProduct(product)} className="rounded-lg bg-mist px-2.5 py-1.5 text-[11px] text-ink" style={{ fontWeight: 600 }}>
                          {t('admin.edit')}
                        </button>
                        <button type="button" onClick={() => void removeProduct(product)} className="grid h-7 w-7 place-items-center rounded-lg bg-[#fdeceb] text-[#a63a2f]" aria-label={t('admin.delete')}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {filteredProducts.length === 0 && <div className="sm:col-span-2 lg:col-span-3"><EmptyState text={t('admin.empty')} onCreate={() => setEditingProduct(emptyProduct())} /></div>}
              </div>
            )}
          </>
        )}
      </div>

      {editingJob && (
        <JobEditor
          job={editingJob}
          busy={busy}
          onClose={() => setEditingJob(null)}
          onSave={(job) => void persistJob(job, { closeEditor: true })}
        />
      )}
      {editingProduct && (
        <ProductEditor
          product={editingProduct}
          busy={busy}
          onClose={() => setEditingProduct(null)}
          onSave={(product) => void persistProduct(product)}
        />
      )}
    </div>
  )
}

/* ------------------------------ sign in -------------------------------- */

function SignInCard({ onSignedIn }: { onSignedIn: (email: string) => void }) {
  const { t, demo } = useApp()
  const [email, setEmail] = useState(demo ? demoCredentials.email : '')
  const [password, setPassword] = useState(demo ? demoCredentials.password : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await signIn(email, password)
      onSignedIn(result.email || email)
    } catch {
      setError(t('admin.signInFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative grid min-h-[78vh] place-items-center overflow-hidden bg-mist/50 px-4 py-12">
      <div className="pointer-events-none absolute inset-0 circuit circuit-fade opacity-70" aria-hidden="true" />
      <div className="relative w-full max-w-[400px] rounded-[24px] border border-line bg-white p-6 shadow-[0_30px_70px_-50px_rgba(19,34,31,.8)] sm:p-7">
        <span className="grid h-11 w-11 place-items-center rounded-[13px] bg-ink text-white">
          <Wrench size={19} />
        </span>
        <h1 className="mt-4 text-[22px]">{t('admin.signIn')}</h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-body">{t('admin.signInBody')}</p>

        <form onSubmit={submit} className="mt-5 space-y-3">
          <div>
            <label htmlFor="admin-email" className="label">{t('admin.email')}</label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="field text-[14px]"
              placeholder="partner@bishoptechnologies.lk"
            />
          </div>
          <div>
            <label htmlFor="admin-password" className="label">{t('admin.password')}</label>
            <input
              id="admin-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field text-[14px]"
              placeholder="••••••••"
            />
          </div>
          {error && <p className="rounded-lg bg-[#fdeceb] px-3 py-2 text-[12px] text-[#a63a2f]">{error}</p>}
          <button type="submit" disabled={busy} className="btn btn-primary w-full">
            {busy ? t('admin.saving') : t('admin.signInButton')}
          </button>
        </form>

        {demo && (
          <p className="mt-4 rounded-xl border border-[#fde7c1] bg-[#fffcf6] px-3 py-2.5 text-[11px] leading-relaxed text-[#8a5b12]">
            {t('admin.demoMode')}
            <br />
            <span className="font-mono">{demoCredentials.email}</span> / <span className="font-mono">{demoCredentials.password}</span>
          </p>
        )}
      </div>
    </div>
  )
}

/* ------------------------------ widgets -------------------------------- */

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-[18px] border border-line bg-white p-4">
      <p className="text-[10.5px] uppercase tracking-[0.12em] text-muted" style={{ fontWeight: 650 }}>{label}</p>
      <p className="mt-2 font-tabular text-[30px] leading-none text-ink" style={{ fontWeight: 700 }}>
        {String(value).padStart(2, '0')}
      </p>
    </div>
  )
}

function EmptyState({ text, onCreate }: { text: string; onCreate: () => void }) {
  const { t } = useApp()
  return (
    <div className="rounded-[18px] border border-dashed border-line-strong bg-white px-5 py-10 text-center">
      <p className="text-[13px] text-slate-body">{text}</p>
      <button type="button" onClick={onCreate} className="btn btn-quiet btn-sm mt-3">
        <Plus size={14} />
        {t('admin.create')}
      </button>
    </div>
  )
}

function JobAdminRow({
  job,
  busy,
  onEdit,
  onDelete,
  onQuick,
}: {
  job: Job
  busy: boolean
  onEdit: () => void
  onDelete: () => void
  onQuick: (status: JobStatus) => void
}) {
  const { t, lang } = useApp()
  const [open, setOpen] = useState(false)
  const { done, total, pct } = progressOf(job)

  return (
    <div className="overflow-hidden rounded-[16px] border border-line bg-white">
      <div className="flex items-center gap-3 p-3.5">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${job.kind === 'repair' ? 'bg-mist text-ink' : 'bg-mint text-emerald-deep'}`}>
          {job.kind === 'repair' ? <Wrench size={16} /> : <Sparkles size={16} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-tabular text-[10.5px] text-muted" style={{ fontWeight: 650 }}>{job.ref || 'NEW'}</span>
            <StatusPill job={job} compact />
          </div>
          <p className="mt-0.5 truncate text-[13px] text-ink" style={{ fontWeight: 600 }}>
            {lang === 'si' ? job.title_si || job.title : job.title || '—'}
          </p>
          <p className="mt-0.5 truncate text-[10.5px] text-muted">
            {job.customer_name || '—'} · {job.device || '—'} · {done}/{total} ({pct}%) · {fmtDate(job.due_at, lang)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={onEdit} className="rounded-lg bg-mist px-2.5 py-1.5 text-[11px] text-ink" style={{ fontWeight: 600 }}>
            {t('admin.edit')}
          </button>
          <button type="button" onClick={onDelete} className="grid h-7 w-7 place-items-center rounded-lg bg-[#fdeceb] text-[#a63a2f]" aria-label={t('admin.delete')}>
            <Trash2 size={12} />
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-mist"
            aria-expanded={open}
            aria-label={t('admin.steps')}
          >
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-line/70 bg-mist/40 px-3.5 py-3">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {(['queued', 'in_progress', 'waiting', 'done'] as JobStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                disabled={busy}
                onClick={() => onQuick(status)}
                aria-pressed={job.status === status}
                className={`rounded-full px-2.5 py-1 text-[10.5px] transition ${
                  job.status === status ? 'bg-ink text-white' : 'bg-white text-slate-body hover:bg-mist'
                }`}
                style={{ fontWeight: 620 }}
              >
                {status === 'queued' ? t('admin.quickPending') : status === 'in_progress' ? t('admin.quickProgress') : status === 'waiting' ? t('admin.quickWaiting') : t('admin.quickDone')}
              </button>
            ))}
          </div>
          <ol className="space-y-1">
            {job.milestones.map((m, i) => (
              <li key={`${m.title}-${i}`} className="flex items-center gap-2 text-[11.5px]">
                <span className={`grid h-4 w-4 place-items-center rounded-full ${m.done ? 'bg-[#0f7c52] text-white' : 'border border-line-strong bg-white'}`}>
                  {m.done && <Check size={9} strokeWidth={3.5} />}
                </span>
                <span className={m.done ? 'text-slate-body line-through decoration-line-strong' : 'text-ink'}>
                  {lang === 'si' ? m.title_si || m.title : m.title}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

/* ------------------------------ editors -------------------------------- */

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useApp()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[92dvh] w-full max-w-[560px] overflow-y-auto rounded-t-[24px] bg-white p-5 pb-8 sm:rounded-[24px] sm:pb-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px]">{title}</h2>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full bg-mist text-ink" aria-label={t('common.close')}>
            <X size={15} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function JobEditor({ job, busy, onClose, onSave }: { job: Job; busy: boolean; onClose: () => void; onSave: (job: Job) => void }) {
  const { t } = useApp()
  const [draft, setDraft] = useState<Job>(job)
  const [note, setNote] = useState('')

  const toggleStep = (index: number) => {
    setDraft((d) => ({
      ...d,
      milestones: d.milestones.map((m, i) =>
        i === index ? { ...m, done: !m.done, at: !m.done ? new Date().toISOString() : null } : m,
      ),
    }))
  }

  const addNote = () => {
    if (!note.trim()) return
    setDraft((d) => ({
      ...d,
      notes: [{ body: note.trim(), body_si: '', at: new Date().toISOString() }, ...d.notes],
    }))
    setNote('')
  }

  return (
    <Modal title={draft.kind === 'repair' ? t('admin.newRepair') : t('admin.newProject')} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="job-ref">{t('admin.receipt')}</label>
            <input
              id="job-ref"
              className="field font-tabular text-[13.5px]"
              value={draft.ref}
              placeholder={draft.kind === 'repair' ? 'BT-1045' : 'SW-207'}
              onChange={(e) => setDraft({ ...draft, ref: e.target.value.toUpperCase() })}
              onBlur={(e) => setDraft({ ...draft, ref: normaliseRef(e.target.value) })}
            />
          </div>
          <div>
            <label className="label" htmlFor="job-status">{t('admin.status')}</label>
            <select id="job-status" className="field text-[13.5px]" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as JobStatus })}>
              <option value="queued">{t('admin.quickPending')}</option>
              <option value="in_progress">{t('admin.quickProgress')}</option>
              <option value="waiting">{t('admin.quickWaiting')}</option>
              <option value="done">{t('admin.quickDone')}</option>
            </select>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="job-title">Title (EN)</label>
          <input id="job-title" className="field text-[13.5px]" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Dell Inspiron 15 — no power" />
        </div>
        <div>
          <label className="label" htmlFor="job-title-si">Title (සිංහල)</label>
          <input id="job-title-si" className="field text-[13.5px]" value={draft.title_si} onChange={(e) => setDraft({ ...draft, title_si: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="job-customer">{t('admin.name')}</label>
            <input id="job-customer" className="field text-[13.5px]" value={draft.customer_name} onChange={(e) => setDraft({ ...draft, customer_name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="job-due">{t('admin.due')}</label>
            <input
              id="job-due"
              type="date"
              className="field text-[13.5px]"
              value={draft.due_at ? draft.due_at.slice(0, 10) : ''}
              onChange={(e) => setDraft({ ...draft, due_at: e.target.value ? new Date(e.target.value).toISOString() : null })}
            />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="job-device">{t('admin.device')}</label>
          <input id="job-device" className="field text-[13.5px]" value={draft.device} onChange={(e) => setDraft({ ...draft, device: e.target.value })} />
        </div>

        <div>
          <p className="label">{t('admin.steps')}</p>
          <div className="space-y-1.5">
            {draft.milestones.map((m, i) => (
              <div key={`${m.title}-${i}`} className="flex items-center gap-2 rounded-xl border border-line px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => toggleStep(i)}
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full transition ${
                    m.done ? 'bg-[#0f7c52] text-white' : 'border border-line-strong bg-white text-transparent'
                  }`}
                  aria-pressed={m.done}
                  aria-label={`${t('admin.stepDone')} ${m.title}`}
                >
                  <Check size={11} strokeWidth={3.5} />
                </button>
                <input
                  className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-ink outline-none"
                  value={m.title}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      milestones: d.milestones.map((mm, ii) => (ii === i ? { ...mm, title: e.target.value } : mm)),
                    }))
                  }
                />
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="label">{t('track.notes')}</p>
          <textarea
            className="field text-[13px]"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('admin.notePlaceholder')}
          />
          <button type="button" onClick={addNote} className="btn btn-quiet btn-sm mt-2">
            <Plus size={13} />
            {t('admin.addNote')}
          </button>
          {draft.notes.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {draft.notes.slice(0, 4).map((n, i) => (
                <li key={`${n.at}-${i}`} className="rounded-lg bg-mist px-2.5 py-1.5 text-[11.5px] text-slate-body">
                  {n.body}
                </li>
              ))}
            </ul>
          )}
        </div>

        <label className="flex items-center gap-2 text-[12.5px] text-slate-body">
          <input type="checkbox" checked={draft.hidden} onChange={(e) => setDraft({ ...draft, hidden: e.target.checked })} className="h-4 w-4 accent-[#1B5E4B]" />
          Hide from public queue
        </label>

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn btn-ghost flex-1">{t('common.close')}</button>
          <button type="button" disabled={busy} onClick={() => onSave(draft)} className="btn btn-primary flex-1">
            <Save size={15} />
            {busy ? t('admin.saving') : t('admin.save')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function ProductEditor({
  product,
  busy,
  onClose,
  onSave,
}: {
  product: Product
  busy: boolean
  onClose: () => void
  onSave: (product: Product) => void
}) {
  const { t } = useApp()
  const [draft, setDraft] = useState<Product>(product)

  return (
    <Modal title={t('admin.newItem')} onClose={onClose}>
      <div className="space-y-3">
        <div>
          <label className="label" htmlFor="p-name">Name (EN)</label>
          <input id="p-name" className="field text-[13.5px]" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="p-name-si">Name (සිංහල)</label>
          <input id="p-name-si" className="field text-[13.5px]" value={draft.name_si} onChange={(e) => setDraft({ ...draft, name_si: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="p-sku">{t('admin.sku')}</label>
            <input id="p-sku" className="field font-tabular text-[13px]" value={draft.sku} onChange={(e) => setDraft({ ...draft, sku: e.target.value.toUpperCase() })} />
          </div>
          <div>
            <label className="label" htmlFor="p-brand">{t('store.brand')}</label>
            <input id="p-brand" className="field text-[13.5px]" value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="label" htmlFor="p-price">{t('admin.price')}</label>
            <input
              id="p-price"
              type="number"
              min={0}
              className="field font-tabular text-[13px]"
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })}
            />
          </div>
          <div>
            <label className="label" htmlFor="p-stock">{t('admin.stock')}</label>
            <input
              id="p-stock"
              type="number"
              min={0}
              className="field font-tabular text-[13px]"
              value={draft.stock}
              onChange={(e) => setDraft({ ...draft, stock: Number(e.target.value) })}
            />
          </div>
          <div>
            <label className="label" htmlFor="p-cat">{t('admin.category')}</label>
            <input id="p-cat" className="field text-[13px]" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="p-warranty">{t('store.warranty')}</label>
            <input id="p-warranty" className="field text-[13px]" value={draft.warranty} onChange={(e) => setDraft({ ...draft, warranty: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="p-image">{t('admin.image')}</label>
            <input
              id="p-image"
              className="field text-[12px]"
              placeholder="https://…"
              value={draft.image_url || ''}
              onChange={(e) => setDraft({ ...draft, image_url: e.target.value || null })}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="flex items-center gap-2 text-[12.5px] text-slate-body">
            <input type="checkbox" checked={draft.featured} onChange={(e) => setDraft({ ...draft, featured: e.target.checked })} className="h-4 w-4 accent-[#1B5E4B]" />
            Featured pick
          </label>
          <label className="flex items-center gap-2 text-[12.5px] text-slate-body">
            <input type="checkbox" checked={draft.published} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} className="h-4 w-4 accent-[#1B5E4B]" />
            {t('admin.published')}
          </label>
        </div>

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn btn-ghost flex-1">{t('common.close')}</button>
          <button type="button" disabled={busy} onClick={() => onSave(draft)} className="btn btn-primary flex-1">
            <Save size={15} />
            {busy ? t('admin.saving') : t('admin.save')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
