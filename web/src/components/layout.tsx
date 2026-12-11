import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, Mail, MapPin, Menu, Phone, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { site } from '../lib/i18n'
import { LangToggle, Logo, WhatsAppIcon, waLink } from './brand'
export { Section, SectionHead } from './brand'

const navItems = [
  { labelKey: 'nav.home', path: '/' },
  { labelKey: 'nav.repair', path: '/repair' },
  { labelKey: 'nav.track', path: '/track' },
  { labelKey: 'nav.store', path: '/store' },
  { labelKey: 'nav.software', path: '/software' },
  { labelKey: 'nav.contact', path: '/contact' },
] as const

export function Header() {
  const { route, navigate, t, menuOpen, setMenuOpen } = useApp()
  const navClass = 'hidden items-center gap-1 xl:flex'
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const isActive = (path: string) =>
    (route.name === 'home' && path === '/') || (path !== '/' && route.name === path.slice(1))

  return (
    <>
      <header
        className={`sticky top-0 z-50 transition-[box-shadow,background-color,border-color] duration-300 ${
          scrolled ? 'border-b border-line/90 glass shadow-[0_8px_30px_-24px_rgba(19,34,31,.5)]' : 'border-b border-transparent bg-white'
        }`}
      >
        <div className="wrap flex h-[66px] items-center justify-between gap-3 sm:h-[74px]">
          <button
            type="button"
            onClick={() => navigate({ name: 'home' })}
            className="rounded-lg transition-transform active:scale-95"
            aria-label={site.brand}
          >
            <Logo size={36} />
          </button>

          <nav className={navClass} aria-label="Primary">
            {navItems.map((item) => {
              const active = isActive(item.path)
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative whitespace-nowrap rounded-full px-2.5 py-2 text-[13px] transition-colors duration-200 2xl:px-4 2xl:text-[13.5px] ${
                    active ? 'text-ink' : 'text-slate-body hover:text-ink'
                  }`}
                  style={{ fontWeight: active ? 650 : 500 }}
                >
                  {t(item.labelKey)}
                  <span
                    className={`absolute inset-x-4 -bottom-0.5 h-[2px] rounded-full bg-emerald-bright transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      active ? 'scale-x-100' : 'scale-x-0'
                    }`}
                  />
                </button>
              )
            })}
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={waLink(t('cta.button'))}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm hidden sm:inline-flex"
            >
              <WhatsAppIcon size={16} />
              <span className="hidden lg:inline">{t('common.whatsapp')}</span>
              <span className="lg:hidden">{t('common.whatsapp')}</span>
            </a>
            <LangToggle className="hidden sm:inline-flex xl:inline-flex" />
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-full border border-line bg-white text-ink transition-transform active:scale-95 xl:hidden"
              aria-label="Open menu"
              aria-expanded={menuOpen}
            >
              <Menu size={19} strokeWidth={2.1} />
            </button>
          </div>
        </div>
      </header>
      <MobileMenu />
    </>
  )
}

function MobileMenu() {
  const { menuOpen, setMenuOpen, navigate, route, t, toggleLang, lang } = useApp()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setMenuOpen])

  return (
    <div
      className={`fixed inset-0 z-[70] xl:hidden ${menuOpen ? '' : 'pointer-events-none'}`}
      aria-hidden={!menuOpen}
    >
      <div
        onClick={() => setMenuOpen(false)}
        className={`absolute inset-0 bg-ink/45 backdrop-blur-[2px] transition-opacity duration-300 ${
          menuOpen ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className={`absolute inset-x-0 top-0 origin-top rounded-b-[26px] bg-white p-5 pb-7 shadow-2xl transition-transform duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          menuOpen ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="mb-6 flex items-center justify-between">
          <Logo size={34} />
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            className="grid h-10 w-10 place-items-center rounded-full bg-mist text-ink active:scale-95"
            aria-label={t('common.close')}
          >
            <X size={19} />
          </button>
        </div>

        <nav className="flex flex-col" aria-label="Mobile">
          {navItems.map((item, i) => {
            const active =
              (route.name === 'home' && item.path === '/') || (item.path !== '/' && route.name === item.path.slice(1))
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                style={{ transitionDelay: menuOpen ? `${60 + i * 40}ms` : '0ms' }}
                className={`flex items-center justify-between border-b border-line/70 py-3.5 text-left text-[17px] transition-all duration-300 ${
                  menuOpen ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
                } ${active ? 'text-ink' : 'text-slate-body'}`}
              >
                <span style={{ fontWeight: active ? 650 : 500 }}>{t(item.labelKey)}</span>
                {active ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-bright" />
                ) : (
                  <ArrowUpRight size={16} className="text-muted/60" />
                )}
              </button>
            )
          })}
        </nav>

        <div className="mt-6 flex items-center justify-between gap-3">
          <span className="text-[12px] text-muted">{t('lang.switch')}</span>
          <button
            type="button"
            onClick={toggleLang}
            className="chip"
            aria-label={t('lang.switch')}
          >
            <span className="text-[13px]">{lang === 'en' ? 'සිංහල' : 'English'}</span>
          </button>
        </div>

        <div className="mt-5 grid gap-2.5">
          <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp">
            <WhatsAppIcon size={18} />
            {t('common.whatsapp')}
          </a>
          <a href={`tel:${site.whatsapp}`} className="btn btn-ghost">
            <Phone size={16} />
            {site.phoneDisplay}
          </a>
        </div>
      </div>
    </div>
  )
}

export function Footer({ className = '' }: { className?: string }) {
  const { navigate, t, lang } = useApp()
  const year = new Date().getFullYear()

  return (
    <footer className={`relative overflow-hidden gradient-ink text-white ${className}`}>
      <div className="pointer-events-none absolute inset-0 circuit-light opacity-[0.28]" aria-hidden="true" />
      <div className="wrap relative py-12 sm:py-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
          <div>
            <Logo size={38} light />
            <p className="mt-4 max-w-[260px] text-[13px] leading-relaxed text-white/55">{t('footer.tagline')}</p>
            <div className="mt-5 flex items-center gap-2">
              <a
                href={waLink(t('cta.button'))}
                target="_blank"
                rel="noopener noreferrer"
                className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20"
                aria-label="WhatsApp"
              >
                <WhatsAppIcon size={16} />
              </a>
              <a
                href={`tel:${site.whatsapp}`}
                className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20"
                aria-label={t('common.call')}
              >
                <Phone size={15} />
              </a>
              <a
                href={`mailto:${site.email}`}
                className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20"
                aria-label="Email"
              >
                <Mail size={15} />
              </a>
            </div>
          </div>

          <div>
            <h3 className="mb-3.5 text-[11px] uppercase tracking-[0.16em] text-white/45">{t('footer.explore')}</h3>
            <ul className="space-y-2.5 text-[13.5px] text-white/70">
              {navItems.map((item) => (
                <li key={item.path}>
                  <button type="button" onClick={() => navigate(item.path)} className="transition hover:text-white">
                    {t(item.labelKey)}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="mb-3.5 text-[11px] uppercase tracking-[0.16em] text-white/45">{t('footer.services')}</h3>
            <ul className="space-y-2.5 text-[13.5px] text-white/70">
              <li><button type="button" onClick={() => navigate('/repair')} className="transition hover:text-white">{t('footer.pcRepair')}</button></li>
              <li><button type="button" onClick={() => navigate('/store')} className="transition hover:text-white">{t('footer.hardware')}</button></li>
              <li><button type="button" onClick={() => navigate('/software')} className="transition hover:text-white">{t('footer.websites')}</button></li>
              <li><button type="button" onClick={() => navigate('/software')} className="transition hover:text-white">{t('footer.pos')}</button></li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3.5 text-[11px] uppercase tracking-[0.16em] text-white/45">{t('footer.contact')}</h3>
            <ul className="space-y-3 text-[13.5px] text-white/70">
              <li className="flex gap-2.5">
                <MapPin size={15} className="mt-0.5 shrink-0 text-emerald-bright" />
                <span>{lang === 'si' ? site.addressSi : site.addressEn}</span>
              </li>
              <li className="flex gap-2.5">
                <Phone size={15} className="mt-0.5 shrink-0 text-emerald-bright" />
                <a href={`tel:${site.whatsapp}`} className="hover:text-white">{site.phoneDisplay}</a>
              </li>
              <li className="flex gap-2.5">
                <Mail size={15} className="mt-0.5 shrink-0 text-emerald-bright" />
                <a href={`mailto:${site.email}`} className="break-all hover:text-white">{site.email}</a>
              </li>
            </ul>
            <p className="mt-4 rounded-xl bg-white/[0.06] px-3 py-2.5 text-[11.5px] leading-relaxed text-white/55">
              {t('footer.noAccount')}
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/10 pt-5 text-[11.5px] text-white/40 sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} {site.brand}. {t('footer.rights')}</p>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => navigate('/privacy')} className="hover:text-white/70">{t('footer.privacy')}</button>
            <button type="button" onClick={() => navigate('/terms')} className="hover:text-white/70">{t('footer.terms')}</button>
            <button type="button" onClick={() => navigate('/admin')} className="hover:text-white/70">{t('nav.admin')}</button>
          </div>
        </div>
      </div>
    </footer>
  )
}

/** Reveals children once they scroll into view. Respects reduced motion via CSS. */
export function Reveal({
  children,
  delay = 0,
  className = '',
  as: Tag = 'div',
}: {
  children: ReactNode
  delay?: number
  className?: string
  as?: 'div' | 'li' | 'section'
}) {
  const [ref, setRef] = useState<HTMLElement | null>(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (!ref) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setInView(true)
            io.unobserve(entry.target)
          }
        })
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    )
    io.observe(ref)
    return () => io.disconnect()
  }, [ref])

  return (
    <Tag
      ref={setRef as never}
      className={`reveal ${inView ? 'is-in' : ''} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </Tag>
  )
}
