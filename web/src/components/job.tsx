import { Check, ChevronRight, Clock, Laptop, MessageSquare, Sparkles, Wrench } from 'lucide-react'
import { useApp } from '../lib/store'
import { fmtDate, fmtRelative, progressOf, statusLabelKey } from '../lib/format'
import type { Job } from '../lib/types'
import { WhatsAppIcon, waLink } from './brand'

export function StatusPill({ job, compact = false }: { job: Job; compact?: boolean }) {
  const { t } = useApp()
  const isDone = job.status === 'done'
  const tone = isDone
    ? 'bg-[#0f7c52] text-white shadow-[0_6px_16px_-8px_rgba(15,124,82,.9)]'
    : job.status === 'waiting'
      ? 'bg-[#fdf3e0] text-[#8a5b12]'
      : job.status === 'in_progress'
        ? 'bg-mint text-emerald-deep'
        : 'bg-[#eef1f0] text-[#3d4c49]'
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 ${compact ? 'py-1 text-[10.5px]' : 'py-1.5 text-[11.5px]'} ${tone}`}
      style={{ fontWeight: 620 }}
    >
      {isDone ? (
        <Check size={compact ? 11 : 13} strokeWidth={3} />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${job.status === 'in_progress' ? 'bg-emerald-bright dot-live' : 'bg-current opacity-60'}`} />
      )}
      {t(statusLabelKey(job.status))}
    </span>
  )
}

export function ProgressRing({ pct, size = 46, done = false }: { pct: number; size?: number; done?: boolean }) {
  const stroke = size >= 46 ? 4 : 3
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <span className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={done ? '#d6f0e4' : '#e9eeec'} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={done ? '#0f7c52' : '#10b981'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (pct / 100) * c}
          style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)' }}
        />
      </svg>
      <span className="absolute text-[10.5px] text-ink" style={{ fontWeight: 680 }}>
        {pct}%
      </span>
    </span>
  )
}

export function JobCard({ job, onOpen }: { job: Job; onOpen?: () => void }) {
  const { t, lang } = useApp()
  const { pct, done, total } = progressOf(job)
  const isDone = job.status === 'done'

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group w-full rounded-[18px] border p-4 text-left transition-all duration-300 ${
        isDone
          ? 'border-[#cbe8db] bg-[linear-gradient(180deg,#f3fbf7,#ffffff)] hover:border-[#a9d8c5]'
          : 'border-line bg-white hover:border-line-strong'
      } hover:shadow-[0_16px_36px_-26px_rgba(19,34,31,.55)] active:scale-[0.99]`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted" style={{ fontWeight: 600 }}>
            <span className="inline-flex items-center gap-1">
              {job.kind === 'repair' ? <Wrench size={11} /> : <Sparkles size={11} />}
              {job.kind === 'repair' ? t('track.repair') : t('track.project')}
            </span>
            <span className="text-line-strong">·</span>
            <span className="font-tabular text-ink">{job.ref}</span>
          </div>
          <h3 className="mt-1.5 line-clamp-1 text-[14.5px] text-ink" style={{ fontWeight: 620 }}>
            {lang === 'si' ? job.title_si || job.title : job.title}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-[12px] text-muted">
            {job.device} · {job.customer_name}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusPill job={job} compact />
          <span className="font-tabular text-[10.5px] text-muted">{done}/{total}</span>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <div className="h-[5px] flex-1 overflow-hidden rounded-full bg-[#eef2f1]">
          <div
            className={`h-full rounded-full transition-[width] duration-700 ease-[cubic-bezier(.22,1,.36,1)] ${
              isDone ? 'bg-[#0f7c52]' : 'bg-emerald-bright'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-[10.5px] text-muted" style={{ fontWeight: 600 }}>
          {isDone ? t('track.done') : `${pct}%`}
        </span>
        {onOpen && <ChevronRight size={14} className="text-muted/50 transition-transform group-hover:translate-x-0.5" />}
      </div>
    </button>
  )
}

export function QueueRow({ job, onOpen }: { job: Job; onOpen?: () => void }) {
  const { t, lang } = useApp()
  const { pct, done, total } = progressOf(job)
  const isDone = job.status === 'done'

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-center gap-3 rounded-2xl border border-line bg-white px-3.5 py-3 text-left transition-all duration-300 hover:border-line-strong hover:shadow-[0_14px_30px_-24px_rgba(19,34,31,.5)] active:scale-[0.995]"
    >
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
          isDone ? 'bg-[#e7f6ef] text-[#0f7c52]' : job.status === 'waiting' ? 'bg-[#fdf3e0] text-[#8a5b12]' : 'bg-mist text-ink'
        }`}
      >
        {isDone ? <Check size={16} strokeWidth={2.6} /> : job.kind === 'repair' ? <Laptop size={16} /> : <Sparkles size={16} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="shrink-0 font-tabular text-[10.5px] text-muted" style={{ fontWeight: 650 }}>{job.ref}</span>
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink" style={{ fontWeight: 580 }}>
            {lang === 'si' ? job.title_si || job.title : job.title}
          </span>
        </span>
        <span className="mt-1 flex min-w-0 items-center gap-2">
          <span className="h-1 w-full max-w-[110px] shrink overflow-hidden rounded-full bg-[#eef2f1]">
            <span
              className={`block h-full rounded-full ${isDone ? 'bg-[#0f7c52]' : 'bg-emerald-bright'}`}
              style={{ width: `${pct}%`, transition: 'width .6s cubic-bezier(.22,1,.36,1)' }}
            />
          </span>
          <span className="shrink-0 font-tabular text-[10px] text-muted">{done}/{total}</span>
          <span className="hidden truncate text-[10px] text-muted/80 sm:inline">· {fmtRelative(job.updated_at, lang)}</span>
        </span>
      </span>
      <span className="hidden shrink-0 sm:block">
        <StatusPill job={job} compact />
      </span>
      <span className={`shrink-0 rounded-full px-2 py-[3px] text-[9.5px] sm:hidden ${
        isDone ? 'bg-[#e7f6ef] text-[#0f7c52]' : job.status === 'waiting' ? 'bg-[#fdf3e0] text-[#8a5b12]' : 'bg-mist text-ink'
      }`} style={{ fontWeight: 620 }}>
        {isDone ? <Check size={10} strokeWidth={3} /> : `${pct}%`}
      </span>
    </button>
  )
}

function StepIcon({ state }: { state: 'done' | 'current' | 'pending' }) {
  if (state === 'done')
    return (
      <span className="grid h-7 w-7 place-items-center rounded-full bg-[#0f7c52] text-white shadow-[0_4px_10px_-4px_rgba(15,124,82,.9)]">
        <Check size={14} strokeWidth={3} />
      </span>
    )
  if (state === 'current')
    return (
      <span className="relative grid h-7 w-7 place-items-center rounded-full border-2 border-emerald-bright bg-white">
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-bright dot-live" />
      </span>
    )
  return <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-[#e2e8e6] bg-white" />
}

export function JobDetail({ job }: { job: Job }) {
  const { t, lang } = useApp()
  const { pct, done, total } = progressOf(job)
  const isDone = job.status === 'done'
  const currentIdx = job.milestones.findIndex((m) => !m.done)
  const waMessage =
    lang === 'si'
      ? `ආයුබෝවන් Bishop Technologies, මගේ ${job.ref} වැඩේ ගැන අසන්න අවශ්‍යයි.`
      : `Hi Bishop Technologies, I'd like to ask about my job ${job.ref}.`

  return (
    <div
      className={`overflow-hidden rounded-[24px] border transition-colors duration-500 ${
        isDone ? 'border-[#bfe7d5] bg-[linear-gradient(180deg,#f1fbf6,#ffffff_58%)]' : 'border-line bg-white'
      }`}
    >
      {/* header */}
      <div className={`relative px-5 pb-5 pt-5 sm:px-7 ${isDone ? '' : ''}`}>
        {isDone && <div className="pointer-events-none absolute inset-0 circuit-fade opacity-[0.5]" aria-hidden="true" />}
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-ink px-2 py-1 font-tabular text-[10.5px] tracking-wide text-white" style={{ fontWeight: 700 }}>
                {job.ref}
              </span>
              <span className="text-[11px] text-muted" style={{ fontWeight: 580 }}>
                {job.kind === 'repair' ? t('track.repair') : t('track.project')}
              </span>
            </div>
            <h2 className="mt-2.5 text-[19px] leading-tight sm:text-[23px]">
              {lang === 'si' ? job.title_si || job.title : job.title}
            </h2>
            <p className="mt-1.5 text-[12.5px] text-slate-body">
              {job.device}
              {job.customer_name ? ` · ${t('track.customer')} ${job.customer_name}` : ''}
            </p>
          </div>
          <ProgressRing pct={pct} size={54} done={isDone} />
        </div>

        {isDone && (
          <div className="relative mt-4 flex items-center gap-3 rounded-2xl bg-[#0f7c52] px-4 py-3 text-white shadow-[0_16px_30px_-18px_rgba(15,124,82,.9)]">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/15">
              <Check size={16} strokeWidth={3} />
            </span>
            <div>
              <p className="text-[13.5px]" style={{ fontWeight: 680 }}>{t('track.done')}</p>
              <p className="text-[11.5px] text-white/75">{t('track.doneBody')}</p>
            </div>
          </div>
        )}

        <div className="relative mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Meta label={t('track.received')} value={fmtDate(job.received_at, lang)} />
          <Meta label={t('track.due')} value={job.due_at ? fmtDate(job.due_at, lang) : '—'} />
          <Meta label={t('track.progress')} value={`${done}/${total} · ${pct}%`} className="col-span-2 sm:col-span-1" />
        </div>
      </div>

      {/* milestones */}
      <div className="border-t border-line/80 px-5 py-5 sm:px-7">
        <h3 className="mb-4 text-[11px] uppercase tracking-[0.14em] text-muted" style={{ fontWeight: 650 }}>
          {t('track.progress')}
        </h3>
        <ol className="relative space-y-0.5">
          {job.milestones.map((m, i) => {
            const state = m.done ? 'done' : i === currentIdx ? 'current' : 'pending'
            return (
              <li key={`${m.title}-${i}`} className="relative flex gap-3.5 pb-4 last:pb-0">
                {i < job.milestones.length - 1 && (
                  <span
                    className={`absolute left-[13px] top-7 h-[calc(100%-20px)] w-[2px] rounded-full ${
                      m.done ? 'bg-[#0f7c52]/30' : 'bg-[#eef2f1]'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <StepIcon state={state} />
                <div className="min-w-0 flex-1 pt-0.5">
                  <p
                    className={`text-[13.5px] leading-snug ${state === 'pending' ? 'text-muted' : 'text-ink'}`}
                    style={{ fontWeight: state === 'current' ? 640 : 560 }}
                  >
                    {lang === 'si' ? m.title_si || m.title : m.title}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted">
                    {state === 'done'
                      ? m.at
                        ? `${t('track.stepDone')} · ${fmtDate(m.at, lang)}`
                        : t('track.stepDone')
                      : state === 'current'
                        ? t('track.stepCurrent')
                        : t('track.stepPending')}
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      </div>

      {/* notes */}
      <div className="border-t border-line/80 bg-mist/50 px-5 py-5 sm:px-7">
        <h3 className="mb-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-muted" style={{ fontWeight: 650 }}>
          <MessageSquare size={12} />
          {t('track.notes')}
        </h3>
        {job.notes.length === 0 ? (
          <p className="rounded-xl bg-white px-3.5 py-3 text-[12.5px] text-muted">{t('track.noNotes')}</p>
        ) : (
          <ul className="space-y-2.5">
            {[...job.notes]
              .sort((a, b) => (a.at < b.at ? 1 : -1))
              .map((note, i) => (
                <li key={`${note.at}-${i}`} className="rounded-2xl border border-line/80 bg-white px-3.5 py-3">
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] text-muted">
                    <Clock size={10} />
                    {fmtRelative(note.at, lang)}
                  </div>
                  <p className="text-[12.5px] leading-relaxed text-slate-body">
                    {lang === 'si' ? note.body_si || note.body : note.body}
                  </p>
                </li>
              ))}
          </ul>
        )}
        <a
          href={waLink(waMessage)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-whatsapp mt-4 w-full sm:w-auto"
        >
          <WhatsAppIcon size={17} />
          {t('track.contactForJob')}
        </a>
      </div>
    </div>
  )
}

function Meta({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <div className={`rounded-xl bg-mist px-3 py-2 ${className}`}>
      <p className="text-[9.5px] uppercase tracking-[0.1em] text-muted" style={{ fontWeight: 620 }}>{label}</p>
      <p className="mt-0.5 font-tabular text-[12.5px] text-ink" style={{ fontWeight: 600 }}>{value}</p>
    </div>
  )
}
