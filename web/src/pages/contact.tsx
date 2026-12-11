import { Clock, Mail, MapPin, MessageSquare, Phone, Wrench } from 'lucide-react'
import { useApp } from '../lib/store'
import { site } from '../lib/i18n'
import { Reveal, SectionHead } from '../components/layout'
import { WhatsAppIcon, waLink } from '../components/brand'

export default function ContactPage() {
  const { t, lang } = useApp()

  const channels = [
    {
      icon: MessageSquare,
      title: 'WhatsApp',
      value: site.phoneDisplay,
      note: lang === 'si' ? 'වේගවත්ම මාර්ගය — ඡායාරූප යැවිය හැක' : 'Fastest route — send photos of the fault',
      href: waLink(t('cta.button')),
      accent: true,
    },
    {
      icon: Phone,
      title: t('common.call'),
      value: site.phoneDisplay,
      note: lang === 'si' ? 'සඳුදා–සෙනසුරාදා, පෙ.ව. 9–ප.ව. 7' : 'Mon–Sat, 9:00 AM – 7:00 PM',
      href: `tel:${site.whatsapp}`,
    },
    {
      icon: Mail,
      title: 'Email',
      value: site.email,
      note: lang === 'si' ? 'ව්‍යාපාරික විමසුම් සහ ලේඛන' : 'Business enquiries and documents',
      href: `mailto:${site.email}`,
    },
  ]

  return (
    <div className="page-enter">
      <section className="relative overflow-hidden border-b border-line bg-white">
        <div className="pointer-events-none absolute inset-0 circuit circuit-fade opacity-70" aria-hidden="true" />
        <div className="wrap relative pb-9 pt-9 sm:pb-12 sm:pt-14">
          <p className="eyebrow">{t('nav.contact')}</p>
          <h1 className="mt-3 max-w-[640px] text-[30px] leading-[1.06] sm:text-[42px]">{t('cta.title')}</h1>
          <p className="mt-3 max-w-[560px] text-[14px] leading-relaxed text-slate-body sm:text-[15.5px]">{t('cta.body')}</p>
        </div>
      </section>

      <div className="bg-mist/40 pb-14 pt-8 sm:pb-20 sm:pt-10">
        <div className="wrap">
          <div className="grid gap-3.5 sm:grid-cols-3">
            {channels.map((channel, i) => {
              const inner = (
                <>
                  <span
                    className={`grid h-11 w-11 place-items-center rounded-[13px] ${
                      channel.accent ? 'bg-[#128c4a] text-white' : 'bg-ink text-white'
                    }`}
                  >
                    <channel.icon size={19} strokeWidth={1.9} />
                  </span>
                  <div className="mt-3.5">
                    <p className="text-[10.5px] uppercase tracking-[0.13em] text-muted" style={{ fontWeight: 650 }}>{channel.title}</p>
                    <p className="mt-1 break-all text-[14.5px] text-ink" style={{ fontWeight: 620 }}>{channel.value}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-slate-body">{channel.note}</p>
                  </div>
                </>
              )
              const cls =
                'group flex h-full w-full flex-col rounded-[22px] border border-line bg-white p-5 text-left transition-all duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-[0_26px_54px_-36px_rgba(19,34,31,.7)] active:scale-[0.99]'
              return (
                <Reveal key={channel.title} delay={i * 80}>
                  {channel.href.startsWith('http') ? (
                    <a href={channel.href} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a>
                  ) : (
                    <a href={channel.href} className={cls}>{inner}</a>
                  )}
                </Reveal>
              )
            })}
          </div>

          <div className="mt-3.5 grid gap-3.5 lg:grid-cols-[1.1fr_.9fr]">
            <Reveal>
              <div className="card overflow-hidden">
                <div className="relative h-[220px] w-full overflow-hidden bg-[linear-gradient(140deg,#13221F,#1B5E4B_70%,#10B981)] sm:h-[300px]">
                  <div className="pointer-events-none absolute inset-0 circuit-light opacity-40" aria-hidden="true" />
                  <div className="absolute inset-0 grid place-items-center">
                    <span className="relative grid h-14 w-14 place-items-center">
                      <span className="absolute inset-0 animate-ping rounded-full bg-white/15" />
                      <span className="relative grid h-11 w-11 place-items-center rounded-full bg-white text-ink shadow-lg">
                        <MapPin size={19} />
                      </span>
                    </span>
                  </div>
                  <span className="absolute bottom-4 left-5 text-[13px] text-white/85" style={{ fontWeight: 620 }}>
                    {lang === 'si' ? site.addressSi : site.addressEn}
                  </span>
                </div>
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <Clock size={15} className="mt-0.5 shrink-0 text-emerald-deep" />
                    <div>
                      <p className="text-[12.5px] text-ink" style={{ fontWeight: 620 }}>{t('common.open')}</p>
                      <p className="mt-0.5 text-[12px] text-slate-body">{lang === 'si' ? site.hoursSi : site.hoursEn}</p>
                    </div>
                  </div>
                  <a href={site.mapUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm self-start sm:self-auto">
                    <MapPin size={14} />
                    Google Maps
                  </a>
                </div>
              </div>
            </Reveal>

            <Reveal delay={80}>
              <div className="card flex h-full flex-col p-5">
                <SectionHead eyebrow={t('home.processTitle')} title={t('pillars.trackerTitle')} />
                <p className="-mt-4 flex-1 text-[12.5px] leading-relaxed text-slate-body">{t('pillars.trackerBody')}</p>
                <div className="mt-4 flex flex-col gap-2">
                  <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp">
                    <WhatsAppIcon size={17} />
                    {t('cta.button')}
                  </a>
                  <a href={site.mapUrl} target="_blank" rel="noopener noreferrer" className="btn btn-quiet">
                    <Wrench size={15} />
                    {t('home.step1Title')}
                  </a>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </div>
  )
}
