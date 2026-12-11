import { Home, Menu as MenuIcon, Search, ShoppingBag, Sparkles } from 'lucide-react'
import { useApp } from '../lib/store'

const tabs = [
  { key: 'home', path: '/', labelKey: 'nav.home', icon: Home },
  { key: 'track', path: '/track', labelKey: 'nav.track', icon: Search },
  { key: 'store', path: '/store', labelKey: 'nav.store', icon: ShoppingBag },
  { key: 'software', path: '/software', labelKey: 'nav.software', icon: Sparkles },
] as const

/** Thumb-zone navigation for phones. Hidden on tablets and up. */
export function BottomNav() {
  const { route, navigate, t, setMenuOpen, menuOpen } = useApp()
  if (route.name === 'admin') return null

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line/90 glass pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="Quick navigation"
    >
      <div className="mx-auto flex max-w-[520px] items-stretch justify-between px-2 py-1">
        {tabs.map((tab) => {
          const active = (route.name === 'home' && tab.path === '/') || (tab.path !== '/' && route.name === tab.path.slice(1))
          const Icon = tab.icon
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => navigate(tab.path)}
              aria-current={active ? 'page' : undefined}
              className="relative flex flex-1 flex-col items-center gap-1 rounded-xl py-2 transition-colors active:bg-mist/80"
            >
              <span
                className={`absolute inset-x-3 top-0 h-[2.5px] rounded-full bg-emerald-bright transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  active ? 'scale-x-100' : 'scale-x-0'
                }`}
                aria-hidden="true"
              />
              <Icon
                size={20}
                strokeWidth={active ? 2.4 : 1.9}
                className={active ? 'text-ink' : 'text-muted'}
              />
              <span
                className={`max-w-full truncate px-1 text-[9.5px] leading-none ${active ? 'text-ink' : 'text-muted'}`}
                style={{ fontWeight: active ? 650 : 550 }}
              >
                {t(tab.labelKey)}
              </span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-expanded={menuOpen}
          className="relative flex flex-1 flex-col items-center gap-1 rounded-xl py-2 transition-colors active:bg-mist/80"
        >
          <MenuIcon size={20} strokeWidth={1.9} className="text-muted" />
          <span className="text-[9.5px] leading-none text-muted" style={{ fontWeight: 550 }}>
            {t('nav.menu')}
          </span>
        </button>
      </div>
    </nav>
  )
}
