import { lazy, Suspense, useEffect } from 'react'
import { AppProvider, useApp } from './lib/store'
import { Footer, Header } from './components/layout'
import { BottomNav } from './components/bottom-nav'
import { WhatsAppIcon, waLink } from './components/brand'
import HomePage from './pages/home'

const TrackPage = lazy(() => import('./pages/track'))
const StorePage = lazy(() => import('./pages/store'))
const RepairPage = lazy(() => import('./pages/repair'))
const SoftwarePage = lazy(() => import('./pages/software'))
const ContactPage = lazy(() => import('./pages/contact'))
const AdminPage = lazy(() => import('./pages/admin'))
const LegalPage = lazy(() => import('./pages/legal'))

function PageFallback() {
  const { t } = useApp()
  return (
    <div className="grid min-h-[52vh] place-items-center">
      <div className="flex flex-col items-center gap-3">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-emerald-bright" />
        <span className="text-[12px] text-muted">{t('common.loading')}</span>
      </div>
    </div>
  )
}

function NotFound() {
  const { t, navigate } = useApp()
  return (
    <div className="wrap grid min-h-[62vh] place-items-center py-16">
      <div className="text-center">
        <p className="font-tabular text-[64px] leading-none text-line-strong" style={{ fontWeight: 800 }}>404</p>
        <h1 className="mt-3 text-[24px]">{t('notFound.title')}</h1>
        <p className="mt-2 text-[13.5px] text-slate-body">{t('notFound.body')}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => navigate('/')} className="btn btn-primary btn-sm">{t('nav.home')}</button>
          <button type="button" onClick={() => navigate('/track')} className="btn btn-ghost btn-sm">{t('nav.track')}</button>
          <button type="button" onClick={() => navigate('/store')} className="btn btn-ghost btn-sm">{t('nav.store')}</button>
        </div>
      </div>
    </div>
  )
}

function Router() {
  const { route } = useApp()

  useEffect(() => {
    const titles: Record<string, string> = {
      home: 'Bishop Technologies · PC Repairs, Hardware & Custom Software',
      track: 'Track a job · Bishop Technologies',
      store: 'Hardware store · Bishop Technologies',
      repair: 'PC & laptop repair · Bishop Technologies',
      software: 'Software & web studio · Bishop Technologies',
      contact: 'Contact · Bishop Technologies',
      admin: 'Control room · Bishop Technologies',
      privacy: 'Privacy · Bishop Technologies',
      terms: 'Terms · Bishop Technologies',
    }
    document.title = titles[route.name] || 'Bishop Technologies'
  }, [route.name])

  const page = (() => {
    switch (route.name) {
      case 'home':
        return <HomePage />
      case 'track':
        return <TrackPage initialRef={route.ref} />
      case 'store':
        return <StorePage />
      case 'repair':
        return <RepairPage />
      case 'software':
        return <SoftwarePage />
      case 'contact':
        return <ContactPage />
      case 'admin':
        return <AdminPage />
      case 'privacy':
      case 'terms':
        return <LegalPage kind={route.name} />
      default:
        return <NotFound />
    }
  })()

  return (
    <Suspense fallback={<PageFallback />}>
      <main key={route.name} className="page-enter pb-[62px] md:pb-0">{page}</main>
    </Suspense>
  )
}

function FloatingWhatsApp() {
  const { t, route } = useApp()
  if (route.name === 'admin') return null
  return (
    <a
      href={waLink(t('cta.button'))}
      target="_blank"
      rel="noopener noreferrer"
      className="fixed bottom-6 right-6 z-40 hidden place-items-center rounded-full bg-[#128c4a] text-white shadow-[0_16px_32px_-12px_rgba(18,140,74,.85)] transition-transform duration-300 hover:scale-105 active:scale-95 md:grid"
      style={{ width: 52, height: 52 }}
      aria-label={t('common.whatsapp')}
    >
      <span className="absolute inset-0 animate-ping rounded-full bg-[#128c4a]/25" aria-hidden="true" />
      <WhatsAppIcon size={24} />
    </a>
  )
}

export default function App() {
  return (
    <AppProvider>
      <div className="flex min-h-dvh flex-col bg-white">
        <Header />
        <Router />
        <Footer className="pb-[62px] md:pb-0" />
        <FloatingWhatsApp />
        <BottomNav />
      </div>
    </AppProvider>
  )
}
