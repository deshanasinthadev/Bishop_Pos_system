import { ArrowUpRight, Check, Code2, Globe2, Layers, MonitorSmartphone, Sparkles } from 'lucide-react'
import { useApp, useLocalised } from '../lib/store'
import { site } from '../lib/i18n'
import { Reveal, SectionHead } from '../components/layout'
import { WhatsAppIcon, waLink } from '../components/brand'
import { WhatsAppBand } from './home'

export default function SoftwarePage() {
  const { t, projects, navigate } = useApp()
  const pick = useLocalised()

  const services = [
    {
      icon: Globe2,
      title: t('software.s1Title'),
      body: t('software.s1Body'),
      points: [t('software.s1Point1'), t('software.s1Point2'), t('software.s1Point3')],
    },
    {
      icon: MonitorSmartphone,
      title: t('software.s2Title'),
      body: t('software.s2Body'),
      points: [t('software.s2Point1'), t('software.s2Point2'), t('software.s2Point3')],
    },
    {
      icon: Code2,
      title: t('software.s3Title'),
      body: t('software.s3Body'),
      points: [t('software.s3Point1'), t('software.s3Point2'), t('software.s3Point3')],
    },
  ]

  const steps = [
    { title: t('software.p1Title'), body: t('software.p1Body') },
    { title: t('software.p2Title'), body: t('software.p2Body') },
    { title: t('software.p3Title'), body: t('software.p3Body') },
    { title: t('software.p4Title'), body: t('software.p4Body') },
    { title: t('software.p5Title'), body: t('software.p5Body') },
  ]

  return (
    <div className="page-enter">
      {/* hero */}
      <section className="relative overflow-hidden bg-ink text-white">
        <div className="pointer-events-none absolute inset-0 circuit-light opacity-[0.35]" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-20 top-0 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(16,185,129,.24),transparent_62%)] blur-2xl"
          aria-hidden="true"
        />
        <div className="wrap relative pb-12 pt-11 sm:pb-20 sm:pt-16">
          <div className="grid grid-cols-1 items-center gap-9 lg:grid-cols-[1.15fr_.85fr]">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[10.5px] uppercase tracking-[0.16em] text-emerald-bright" style={{ fontWeight: 650 }}>
                <Sparkles size={12} />
                {t('nav.software')}
              </span>
              <h1 className="mt-4 max-w-[560px] text-[32px] leading-[1.06] sm:text-[46px]">{t('software.pageTitle')}</h1>
              <p className="mt-4 max-w-[520px] text-[14px] leading-[1.7] text-white/60 sm:text-[15.5px]">{t('software.pageLead')}</p>
              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <a href={waLink(t('software.ctaButton'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-lg">
                  <WhatsAppIcon size={18} />
                  {t('software.ctaButton')}
                </a>
                <button
                  type="button"
                  onClick={() => navigate('/track')}
                  className="btn btn-lg border-white/15 bg-white/[0.07] text-white hover:bg-white/[0.12]"
                >
                  <Layers size={17} />
                  {t('nav.track')}
                </button>
              </div>
            </div>

            {/* code-ish visual */}
            <div className="relative hidden lg:block">
              <div className="rounded-[20px] border border-white/10 bg-[#0b1513]/80 p-4 shadow-[0_30px_60px_-30px_rgba(0,0,0,.8)] backdrop-blur">
                <div className="mb-3 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                  <span className="h-2 w-2 rounded-full bg-emerald-bright/60" />
                  <span className="ml-2 font-mono text-[10px] text-white/25">track.tsx</span>
                </div>
                <pre className="overflow-hidden font-mono text-[11px] leading-[1.85] text-white/45">
{`export const milestone = {
  step: "Parts replaced",
  done: `}<span className="text-emerald-bright">true</span>{`,
  pushedBy: "shop-pos",
}

`}<span className="text-white/20">{'// customers see it instantly'}</span>{`
await push(job, {
  status: `}<span className="text-emerald-bright">"in_progress"</span>{`,
})`}
                </pre>
              </div>
              <div className="absolute -bottom-5 -left-5 flex items-center gap-2 rounded-full border border-white/12 bg-[#0d1a17] px-3.5 py-2 shadow-lg">
                <span className="dot-live" />
                <span className="text-[10.5px] text-white/70" style={{ fontWeight: 600 }}>{t('pulse.updated')}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* services */}
      <section className="bg-white py-14 sm:py-20">
        <div className="wrap">
          <SectionHead eyebrow={t('footer.services')} title={t('software.serviceTitle')} align="center" />
          <div className="grid gap-3.5 md:grid-cols-3">
            {services.map((service, i) => (
              <Reveal key={service.title} delay={i * 90}>
                <div className="group relative flex h-full flex-col overflow-hidden rounded-[22px] border border-line bg-white p-5 transition-all duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:border-[#cfe0da] hover:shadow-[0_28px_60px_-38px_rgba(19,34,31,.7)] sm:p-6">
                  <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-mint opacity-0 blur-xl transition-opacity duration-500 group-hover:opacity-100" aria-hidden="true" />
                  <span className="relative grid h-12 w-12 place-items-center rounded-[14px] bg-ink text-white shadow-[0_12px_24px_-14px_rgba(19,34,31,.9)]">
                    <service.icon size={21} strokeWidth={1.9} />
                  </span>
                  <h3 className="relative mt-4 text-[18px]">{service.title}</h3>
                  <p className="relative mt-2 text-[13px] leading-relaxed text-slate-body">{service.body}</p>
                  <ul className="relative mt-4 space-y-1.5 border-t border-line/70 pt-3.5">
                    {service.points.map((point) => (
                      <li key={point} className="flex items-center gap-2 text-[12px] text-slate-body">
                        <span className="grid h-4 w-4 place-items-center rounded-full bg-mint text-emerald-deep">
                          <Check size={10} strokeWidth={3.4} />
                        </span>
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* portfolio */}
      <section id="work" className="relative scroll-mt-20 overflow-hidden bg-mist py-14 sm:py-20">
        <div className="pointer-events-none absolute inset-0 circuit opacity-50" aria-hidden="true" />
        <div className="wrap relative">
          <SectionHead eyebrow={t('work.view')} title={t('software.portfolioTitle')} lead={t('software.portfolioLead')} />
          <div className="grid gap-3.5 sm:grid-cols-2">
            {projects.map((project, i) => (
              <Reveal key={project.id} delay={i * 80}>
                <article className="group flex h-full flex-col overflow-hidden rounded-[22px] border border-line bg-white transition-all duration-[420ms] hover:-translate-y-1 hover:shadow-[0_28px_56px_-38px_rgba(19,34,31,.7)]">
                  <div className={`relative h-[130px] w-full bg-gradient-to-br ${project.gradient}`}>
                    <div className="pointer-events-none absolute inset-0 circuit-light opacity-30" aria-hidden="true" />
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_22%_18%,rgba(255,255,255,.16),transparent_58%)]" />
                    <span className="absolute left-4 top-4 rounded-full bg-white/15 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.14em] text-white/80 backdrop-blur-sm" style={{ fontWeight: 650 }}>
                      {project.year}
                    </span>
                    <span className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full bg-white/15 text-white/85 backdrop-blur-sm transition-transform duration-500 group-hover:rotate-45">
                      <ArrowUpRight size={14} />
                    </span>
                    <span className="absolute bottom-3.5 left-4 text-[15px] text-white/90" style={{ fontWeight: 650 }}>
                      {pick(project.title, project.title_si)}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-4 sm:p-5">
                    <p className="text-[10.5px] uppercase tracking-[0.12em] text-muted" style={{ fontWeight: 650 }}>{project.client}</p>
                    <p className="mt-2 flex-1 text-[13px] leading-relaxed text-slate-body">
                      {pick(project.summary, project.summary_si)}
                    </p>
                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {project.tags.map((tag) => (
                          <span key={tag} className="rounded-full bg-mist px-2 py-0.5 text-[9.5px] text-slate-body" style={{ fontWeight: 600 }}>
                            {tag}
                          </span>
                        ))}
                      </div>
                      <span className="pill pill-mint">
                        <Check size={10} strokeWidth={3} />
                        {t('software.delivered')}
                      </span>
                    </div>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* process */}
      <section className="bg-white py-14 sm:py-20">
        <div className="wrap">
          <SectionHead eyebrow={t('pulse.title')} title={t('software.processTitle')} lead={t('software.processLead')} />
          <div className="relative">
            <div className="absolute left-[19px] top-2 hidden h-[calc(100%-16px)] w-px bg-line sm:block" aria-hidden="true" />
            <div className="space-y-0">
              {steps.map((step, i) => (
                <Reveal key={step.title} delay={i * 70}>
                  <div className="relative flex gap-4 pb-6 last:pb-0 sm:gap-5">
                    <span className="relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-white font-tabular text-[12px] text-ink shadow-sm" style={{ fontWeight: 700 }}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="flex-1 rounded-[18px] border border-line bg-white p-4 transition-all duration-300 hover:border-line-strong hover:shadow-[0_18px_36px_-30px_rgba(19,34,31,.6)]">
                      <h3 className="text-[14.5px]">{step.title}</h3>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-slate-body">{step.body}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          <Reveal>
            <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-[20px] border border-[#cbe8db] bg-[linear-gradient(120deg,#f1fbf6,#ffffff)] p-5 sm:flex-row sm:items-center">
              <div>
                <p className="text-[13px] text-ink" style={{ fontWeight: 650 }}>{t('software.stackTitle')}</p>
                <p className="mt-1 text-[12.5px] text-slate-body">{t('software.stackBody')}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['React', 'TypeScript', 'Supabase', 'Cloudflare', 'Node'].map((tech) => (
                  <span key={tech} className="rounded-full border border-line bg-white px-2.5 py-1 text-[10.5px] text-slate-body" style={{ fontWeight: 600 }}>
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <WhatsAppBand />
      <div className="border-t border-line bg-mist/60">
        <div className="wrap py-4 text-center text-[11.5px] text-slate-body">
          {site.phoneDisplay} · {site.email}
        </div>
      </div>
    </div>
  )
}
