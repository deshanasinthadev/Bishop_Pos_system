import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ArrowRight, CheckCircle2, Clock3, Filter, RefreshCw, Search, ShieldCheck, Sparkles, Wrench } from 'lucide-react'
import { useApp } from '../lib/store'
import { lookupJob } from '../lib/api'
import { normaliseRef } from '../lib/format'
import type { Job } from '../lib/types'
import { Reveal, SectionHead } from '../components/layout'
import { WhatsAppIcon, waLink } from '../components/brand'
import { TrackSearch } from '../components/track-search'
import { JobCard, JobDetail, QueueRow } from '../components/job'

type Filter = 'all' | 'repair' | 'project'
const samples = ['BT-1042', 'SW-205', 'BT-1039']

export default function TrackPage({ initialRef }: { initialRef?: string }) {
  const { t, jobs, navigate, refresh } = useApp()
  const [ref, setRef] = useState(initialRef ? normaliseRef(initialRef) : '')
  const [result, setResult] = useState<Job | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'found' | 'missing'>(initialRef ? 'loading' : 'idle')
  const [queueFilter, setQueueFilter] = useState<Filter>('all')
  const [queueSearch, setQueueSearch] = useState('')
  const [showRecent, setShowRecent] = useState(false)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    setRef(initialRef ? normaliseRef(initialRef) : '')
    if (!initialRef) {
      setResult(null)
      setState('idle')
      return
    }
    let cancelled = false
    setState('loading')
    void lookupJob(initialRef)
      .then((hit) => {
        if (cancelled) return
        setResult(hit)
        setState(hit ? 'found' : 'missing')
      })
      .catch(() => {
        if (cancelled) return
        setResult(null)
        setState('missing')
      })
    return () => {
      cancelled = true
    }
  }, [initialRef, nonce])

  const openJob = useCallback(
    (target: string) => {
      const normalised = normaliseRef(target)
      if (normalised === ref && state === 'found') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      navigate({ name: 'track', ref: normalised }, { replace: true })
    },
    [navigate, ref, state],
  )

  // Latest version of the looked-up job, so the detail keeps live-updating.
  const liveResult = useMemo(() => {
    if (!result) return null
    return jobs.find((j) => j.id === result.id || normaliseRef(j.ref) === normaliseRef(result.ref)) || result
  }, [jobs, result])

  const queue = useMemo(() => {
    const active = jobs.filter((j) => j.status !== 'done')
    const done = jobs.filter((j) => j.status === 'done').slice(0, 4)
    const pool = showRecent ? [...active, ...done] : active
    return pool
      .filter((j) => (queueFilter === 'all' ? true : j.kind === queueFilter))
      .filter((j) => {
        if (!queueSearch.trim()) return true
        const q = queueSearch.trim().toLowerCase()
        return (
          j.ref.toLowerCase().includes(q) ||
          j.title.toLowerCase().includes(q) ||
          j.title_si.toLowerCase().includes(q) ||
          j.device.toLowerCase().includes(q)
        )
      })
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
  }, [jobs, queueFilter, queueSearch, showRecent])

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: t('track.filterAll') },
    { id: 'repair', label: t('track.filterRepair') },
    { id: 'project', label: t('track.filterProject') },
  ]

  return (
    <div className="page-enter">
      <section className="relative overflow-hidden border-b border-line bg-white">
        <div className="pointer-events-none absolute inset-0 circuit circuit-fade opacity-70" aria-hidden="true" />
        <div className="wrap relative pb-8 pt-9 sm:pb-12 sm:pt-14">
          <div className="max-w-[620px]">
            <p className="eyebrow">
              <ShieldCheck size={13} />
              {t('hero.trust2')}
            </p>
            <h1 className="mt-3 text-[30px] leading-[1.06] sm:text-[42px]">{t('track.pageTitle')}</h1>
            <p className="mt-3 text-[14px] leading-relaxed text-slate-body sm:text-[15.5px]">{t('track.pageLead')}</p>
          </div>

          <div className="mt-6 max-w-[620px]">
            <TrackSearch key={ref} variant="page" initial={ref} autoFocus={!initialRef} />
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <span>{t('track.demoHint')}</span>
              {samples.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => openJob(sample)}
                  className="rounded-full border border-line bg-white px-2 py-0.5 font-tabular text-[10.5px] text-ink transition hover:border-line-strong active:scale-95"
                  style={{ fontWeight: 650 }}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="bg-mist/40">
        <div className="wrap py-8 sm:py-10">
          {state === 'loading' && <LoadingCard />}

          {state === 'missing' && (
            <div className="mx-auto max-w-[560px] rounded-[22px] border border-line bg-white p-6 text-center shadow-[0_20px_50px_-40px_rgba(19,34,31,.6)] sm:p-8">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#fdf3e0] text-[#8a5b12]">
                <AlertCircle size={22} />
              </span>
              <h2 className="mt-4 text-[19px]">{t('track.notFoundTitle')}</h2>
              <p className="mx-auto mt-2 max-w-[380px] text-[13px] leading-relaxed text-slate-body">{t('track.notFoundBody')}</p>
              <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                  <WhatsAppIcon size={16} />
                  {t('common.whatsapp')}
                </a>
                <button type="button" onClick={() => { navigate('/track'); setNonce((n) => n + 1) }} className="btn btn-ghost btn-sm">
                  <Search size={15} />
                  {t('common.retry')}
                </button>
              </div>
            </div>
          )}

          {state === 'found' && liveResult && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] lg:items-start">
              <div className="min-w-0">
                <JobDetail job={liveResult} />
                <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
                  <Clock3 size={11} className="mt-0.5 shrink-0" />
                  {t('track.estimate')}: {t('track.estimateBody')}
                </p>
              </div>

              <aside className="lg:sticky lg:top-[90px]">
                <div className="rounded-[20px] border border-line bg-white p-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[13px]">{t('track.queueTitle')}</h2>
                    <button
                      type="button"
                      onClick={() => void refresh()}
                      className="grid h-7 w-7 place-items-center rounded-full text-muted transition hover:bg-mist hover:text-ink"
                      aria-label={t('common.retry')}
                    >
                      <RefreshCw size={13} />
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">{t('track.queueLead')}</p>
                  <div className="mt-3 space-y-2">
                    {queue.slice(0, 5).map((job) => (
                      <QueueRow key={job.id} job={job} onOpen={() => openJob(job.ref)} />
                    ))}
                    {queue.length === 0 && <p className="rounded-xl bg-mist px-3 py-3 text-[12px] text-muted">{t('track.queueEmpty')}</p>}
                  </div>
                </div>

                <div className="mt-3 rounded-[20px] border border-[#cbe8db] bg-[linear-gradient(180deg,#f1fbf6,#ffffff)] p-4">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-[#0f7c52] text-white">
                    <CheckCircle2 size={15} />
                  </span>
                  <p className="mt-2.5 text-[12.5px] text-ink" style={{ fontWeight: 640 }}>{t('track.estimate')}</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-slate-body">{t('track.estimateBody')}</p>
                </div>
              </aside>
            </div>
          )}

          {state === 'idle' && (
            <div className="rounded-[22px] border border-[#cbe8db] bg-[linear-gradient(120deg,#f1fbf6,#ffffff)] p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#0f7c52] text-white">
                    <CheckCircle2 size={18} />
                  </span>
                  <div>
                    <p className="text-[13.5px] text-ink" style={{ fontWeight: 650 }}>{t('track.estimate')}</p>
                    <p className="mt-0.5 max-w-[520px] text-[12.5px] leading-relaxed text-slate-body">{t('track.estimateBody')}</p>
                  </div>
                </div>
                <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm shrink-0">
                  <WhatsAppIcon size={16} />
                  {t('common.whatsapp')}
                </a>
              </div>
            </div>
          )}
        </div>

        <section className="mt-2 pb-14 sm:pb-20">
          <div className="wrap">
            <SectionHead
              eyebrow={t('common.live')}
              title={t('track.queueTitle')}
              lead={t('track.queueLead')}
              action={
                <span className="pill pill-live">
                  <span className="dot-live" />
                  {queue.length} {t('track.count')}
                </span>
              }
            />

            <div className="mb-4 flex flex-col gap-2.5">
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  placeholder={t('track.searchLabel')}
                  aria-label={t('track.searchLabel')}
                  className="field pl-10 text-[13.5px]"
                  style={{ minHeight: 44 }}
                />
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <Filter size={14} className="shrink-0 text-muted" />
                {filters.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setQueueFilter(f.id)}
                    aria-pressed={queueFilter === f.id}
                    className="chip h-8 text-[12px]"
                  >
                    {f.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowRecent((v) => !v)}
                  aria-pressed={showRecent}
                  className="chip h-8 text-[12px]"
                >
                  {t('track.recentlyDone')}
                </button>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {queue.map((job, i) => (
                <Reveal key={job.id} delay={Math.min(i * 40, 240)}>
                  <JobCard job={job} onOpen={() => openJob(job.ref)} />
                </Reveal>
              ))}
            </div>
            {queue.length === 0 && (
              <div className="rounded-[20px] border border-line bg-white px-5 py-10 text-center">
                {queueFilter === 'project' ? <Sparkles size={22} className="mx-auto text-muted/60" /> : <Wrench size={22} className="mx-auto text-muted/60" />}
                <p className="mt-2 text-[13.5px] text-slate-body">{t('track.queueEmpty')}</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function LoadingCard() {
  const { t } = useApp()
  return (
    <div className="mx-auto max-w-[640px] overflow-hidden rounded-[22px] border border-line bg-white">
      <div className="flex items-center gap-2.5 border-b border-line/70 px-5 py-3.5">
        <RefreshCw size={14} className="animate-spin text-emerald-deep" />
        <span className="text-[12.5px] text-slate-body">{t('track.searching')}</span>
      </div>
      <div className="space-y-3 p-5">
        <div className="h-6 w-1/3 animate-pulse rounded-md bg-mist" />
        <div className="h-4 w-2/3 animate-pulse rounded-md bg-mist" />
        <div className="mt-6 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="h-7 w-7 animate-pulse rounded-full bg-mist" />
              <span className="h-3.5 animate-pulse rounded-md bg-mist" style={{ width: `${70 - i * 12}%` }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
