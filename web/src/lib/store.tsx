import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { dict } from './i18n'
import type { DictKey } from './i18n'
import {
  fetchJobs,
  fetchProducts,
  fetchProjects,
  isDemo,
  pulseFromJobs,
  subscribeDemoChange,
  supabase,
} from './api'
import type { Job, Lang, Product, Project, Pulse } from './types'

type Route =
  | { name: 'home' }
  | { name: 'track'; ref?: string }
  | { name: 'store' }
  | { name: 'repair' }
  | { name: 'software'; hash?: string }
  | { name: 'contact' }
  | { name: 'admin' }
  | { name: 'privacy' }
  | { name: 'terms' }
  | { name: 'notfound' }

const parsePath = (rawPath: string): Route => {
  const [pathname, search = ''] = rawPath.split('?')
  const ref = new URLSearchParams(search).get('ref') || undefined
  const hashIdx = pathname.indexOf('#')
  const hash = hashIdx >= 0 ? pathname.slice(hashIdx + 1) : undefined
  const clean = (hashIdx >= 0 ? pathname.slice(0, hashIdx) : pathname).replace(/\/+$/, '') || '/'
  if (clean === '/') return { name: 'home' }
  if (clean === '/track') return { name: 'track', ref }
  if (clean === '/store') return { name: 'store' }
  if (clean === '/repair') return { name: 'repair' }
  if (clean === '/software') return { name: 'software', hash }
  if (clean === '/contact') return { name: 'contact' }
  if (clean.startsWith('/admin')) return { name: 'admin' }
  if (clean === '/privacy') return { name: 'privacy' }
  if (clean === '/terms') return { name: 'terms' }
  return { name: 'notfound' }
}

export const routeToPath = (route: Route) => {
  switch (route.name) {
    case 'home': return '/'
    case 'track': return '/track'
    case 'store': return '/store'
    case 'repair': return '/repair'
    case 'software': return route.hash ? `/software#${route.hash}` : '/software'
    case 'contact': return '/contact'
    case 'admin': return '/admin'
    case 'privacy': return '/privacy'
    case 'terms': return '/terms'
    default: return '/404'
  }
}

interface AppContextValue {
  lang: Lang
  setLang: (l: Lang) => void
  toggleLang: () => void
  t: (key: DictKey, vars?: Record<string, string | number>) => string
  route: Route
  navigate: (route: Route | string, opts?: { replace?: boolean; ref?: string; hash?: string }) => void
  menuOpen: boolean
  setMenuOpen: (v: boolean) => void
  jobs: Job[]
  products: Product[]
  projects: Project[]
  pulse: Pulse
  loading: boolean
  error: string
  refresh: () => Promise<void>
  demo: boolean
}

const AppContext = createContext<AppContextValue | null>(null)

const detectLang = (): Lang => {
  const stored = localStorage.getItem('bishop-lang')
  if (stored === 'en' || stored === 'si') return stored
  const nav = navigator.language || 'en'
  return nav.toLowerCase().startsWith('si') ? 'si' : 'en'
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      return detectLang()
    } catch {
      return 'en'
    }
  })
  const currentPath = () => `${window.location.pathname}${window.location.search}`
  const [route, setRoute] = useState<Route>(() => parsePath(currentPath()))
  const [menuOpen, setMenuOpen] = useState(false)
  const [jobs, setJobs] = useState<Job[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadedOnce = useRef(false)

  const setLang = useCallback((l: Lang) => {
    setLangState(l)
    try {
      localStorage.setItem('bishop-lang', l)
    } catch {
      /* ignore */
    }
  }, [])

  const toggleLang = useCallback(() => setLang(lang === 'en' ? 'si' : 'en'), [lang, setLang])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const t = useCallback(
    (key: DictKey, vars?: Record<string, string | number>) => {
      const table = dict[lang] as Record<string, string>
      let value = table[key] ?? (dict.en as Record<string, string>)[key] ?? key
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          value = value.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v))
        }
      }
      return value
    },
    [lang],
  )

  const navigate = useCallback((next: Route | string, opts?: { replace?: boolean; ref?: string; hash?: string }) => {
    let target: Route = typeof next === 'string' ? parsePath(next) : next
    if (opts?.hash) target = { ...target, hash: opts.hash } as Route
    let path = routeToPath(target)
    if (opts?.ref && target.name === 'track') {
      target = { name: 'track', ref: opts.ref }
      path = `/track?ref=${encodeURIComponent(opts.ref)}`
    }
    if (opts?.replace) {
      window.history.replaceState({}, '', path)
    } else {
      window.history.pushState({}, '', path)
    }
    setRoute(target)
    setMenuOpen(false)
    const hash = (target as { hash?: string }).hash
    if (hash) {
      // the destination page may still be lazy-loading; retry briefly, then give up
      let tries = 0
      const seek = () => {
        const el = document.getElementById(hash)
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
          return
        }
        if (tries++ < 40) requestAnimationFrame(seek)
      }
      requestAnimationFrame(seek)
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    }
  }, [])

  useEffect(() => {
    const onPop = () => setRoute(parsePath(currentPath()))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const refresh = useCallback(async () => {
    if (!loadedOnce.current) setLoading(true)
    try {
      const [j, p, w] = await Promise.all([fetchJobs(), fetchProducts(), fetchProjects()])
      setJobs(j)
      setProducts(p)
      setProjects(w)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load data')
    } finally {
      loadedOnce.current = true
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Cross-tab sync for demo mode, and a light poll (for POS sync / other partners).
  useEffect(() => {
    if (!isDemo) return
    return subscribeDemoChange(() => void refresh())
  }, [refresh])

  // Realtime: job changes pushed from the shop POS land immediately.
  useEffect(() => {
    if (!supabase) return
    const channel = supabase
      .channel('bishop-public-jobs')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, () => {
        void refresh()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        void refresh()
      })
      .subscribe()
    return () => {
      void supabase?.removeChannel(channel)
    }
  }, [refresh])

  useEffect(() => {
    const id = window.setInterval(() => void refresh(), 45_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  useEffect(() => {
    const syncFromUrl = () => setRoute(parsePath(currentPath()))
    window.addEventListener('bishop:pathchange', syncFromUrl)
    return () => window.removeEventListener('bishop:pathchange', syncFromUrl)
  }, [])

  useEffect(() => {
    if (menuOpen) {
      const original = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = original
      }
    }
  }, [menuOpen])

  const pulse = useMemo(() => pulseFromJobs(jobs), [jobs])

  const value = useMemo<AppContextValue>(
    () => ({
      lang, setLang, toggleLang, t,
      route, navigate, menuOpen, setMenuOpen,
      jobs, products, projects, pulse,
      loading, error, refresh, demo: isDemo,
    }),
    [lang, setLang, toggleLang, t, route, navigate, menuOpen, jobs, products, projects, pulse, loading, error, refresh],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

/** Language-aware field picker for records that carry EN + SI copy. */
export function useLocalised() {
  const { lang } = useApp()
  return useCallback(
    (en: string | null | undefined, si: string | null | undefined) => {
      if (lang === 'si') return (si && si.trim()) || en || ''
      return (en && en.trim()) || si || ''
    },
    [lang],
  )
}
