import { useMemo, useState } from 'react'
import { ArrowUpDown, PackageSearch, Search, SlidersHorizontal, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { priceBandOf, stockState } from '../lib/format'
import type { PriceBand, StoreQuery } from '../lib/types'
import { Reveal, SectionHead } from '../components/layout'
import { WhatsAppIcon, waLink } from '../components/brand'
import { ProductCard } from '../components/store-card'

const bands: { id: PriceBand | 'any'; key: string }[] = [
  { id: 'any', key: 'store.priceAny' },
  { id: 'under', key: 'store.priceUnder' },
  { id: 'mid', key: 'store.priceMid' },
  { id: 'high', key: 'store.priceHigh' },
  { id: 'top', key: 'store.priceTop' },
]

export default function StorePage() {
  const { t, products, loading } = useApp()
  const [query, setQuery] = useState<StoreQuery>({ search: '', category: 'all', band: 'any', sort: 'new' })
  const [sheetOpen, setSheetOpen] = useState(false)

  const categories = useMemo(() => {
    const set = new Map<string, number>()
    products.forEach((p) => set.set(p.category, (set.get(p.category) || 0) + 1))
    return [{ id: 'all', count: products.length }, ...Array.from(set.entries()).map(([id, count]) => ({ id, count }))]
  }, [products])

  const results = useMemo(() => {
    const q = query.search.trim().toLowerCase()
    const list = products.filter((p) => {
      if (query.category !== 'all' && p.category !== query.category) return false
      if (query.band !== 'any' && priceBandOf(p.price) !== query.band) return false
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.name_si.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      )
    })
    switch (query.sort) {
      case 'low': return [...list].sort((a, b) => a.price - b.price)
      case 'high': return [...list].sort((a, b) => b.price - a.price)
      case 'name': return [...list].sort((a, b) => a.name.localeCompare(b.name))
      default: return [...list].sort((a, b) => Number(b.featured) - Number(a.featured) || (a.updated_at < b.updated_at ? 1 : -1))
    }
  }, [products, query])

  const activeFilters =
    (query.category !== 'all' ? 1 : 0) + (query.band !== 'any' ? 1 : 0) + (query.search.trim() ? 1 : 0)

  const inStockCount = results.filter((p) => stockState(p) !== 'out').length

  return (
    <div className="page-enter">
      <section className="relative overflow-hidden border-b border-line bg-white">
        <div className="pointer-events-none absolute inset-0 circuit circuit-fade opacity-70" aria-hidden="true" />
        <div className="wrap relative pb-7 pt-9 sm:pb-10 sm:pt-14">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-[600px]">
              <p className="eyebrow">
                <span className="dot-live" />
                {t('store.stockNote')}
              </p>
              <h1 className="mt-3 text-[30px] leading-[1.06] sm:text-[42px]">{t('store.pageTitle')}</h1>
              <p className="mt-3 text-[14px] leading-relaxed text-slate-body sm:text-[15.5px]">{t('store.pageLead')}</p>
            </div>
            <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm self-start">
              <WhatsAppIcon size={16} />
              {t('common.whatsapp')}
            </a>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-2 sm:max-w-[440px]">
            {[
              { label: t('store.statInStock'), value: products.filter((p) => p.stock > 3).length, tone: 'text-emerald-deep' },
              { label: t('store.statLow'), value: products.filter((p) => p.stock > 0 && p.stock <= 3).length, tone: 'text-[#8a5b12]' },
              { label: t('store.statCategories'), value: categories.length - 1, tone: 'text-ink' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-line bg-white/70 px-3 py-2.5 backdrop-blur-sm">
                <p className={`font-tabular text-[18px] leading-none ${stat.tone}`} style={{ fontWeight: 700 }}>
                  {String(stat.value).padStart(2, '0')}
                </p>
                <p className="mt-1 text-[9.5px] uppercase tracking-[0.08em] text-muted" style={{ fontWeight: 620 }}>{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="sticky top-[66px] z-30 border-b border-line bg-white/90 glass sm:top-[74px]">
        <div className="wrap py-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={query.search}
                onChange={(e) => setQuery((q) => ({ ...q, search: e.target.value }))}
                placeholder={t('store.searchPlaceholder')}
                aria-label={t('store.searchPlaceholder')}
                className="field pl-10 pr-9 text-[13.5px]"
                style={{ minHeight: 44 }}
              />
              {query.search && (
                <button
                  type="button"
                  onClick={() => setQuery((q) => ({ ...q, search: '' }))}
                  className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-mist text-muted"
                  aria-label={t('common.clear')}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="relative grid h-11 shrink-0 place-items-center gap-1.5 rounded-[14px] border border-line bg-white px-3.5 text-[12.5px] text-ink transition hover:border-line-strong active:scale-95 sm:hidden"
              style={{ fontWeight: 620 }}
            >
              <SlidersHorizontal size={16} />
              {activeFilters > 0 && (
                <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-emerald-bright text-[9px] text-white" style={{ fontWeight: 700 }}>
                  {activeFilters}
                </span>
              )}
            </button>
            <select
              value={query.sort}
              onChange={(e) => setQuery((q) => ({ ...q, sort: e.target.value as StoreQuery['sort'] }))}
              className="hidden h-11 shrink-0 rounded-[14px] border border-line bg-white px-3 text-[12.5px] text-ink outline-none transition hover:border-line-strong sm:block"
              aria-label={t('store.sort')}
              style={{ fontWeight: 600 }}
            >
              <option value="new">{t('store.sortNew')}</option>
              <option value="low">{t('store.sortLow')}</option>
              <option value="high">{t('store.sortHigh')}</option>
              <option value="name">{t('store.sortName')}</option>
            </select>
          </div>

          {/* category pills */}
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {categories.map((cat) => {
              const active = query.category === cat.id
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setQuery((q) => ({ ...q, category: cat.id }))}
                  aria-pressed={active}
                  className="chip h-8 shrink-0 gap-1.5 text-[12px]"
                >
                  {cat.id === 'all' ? t('common.all') : cat.id}
                  <span className={`font-tabular text-[10px] ${active ? 'text-white/60' : 'text-muted'}`}>{cat.count}</span>
                </button>
              )
            })}
          </div>

          {/* price bands (desktop) */}
          <div className="mt-2 hidden gap-1.5 sm:flex">
            {bands.map((band) => (
              <button
                key={band.id}
                type="button"
                onClick={() => setQuery((q) => ({ ...q, band: band.id }))}
                aria-pressed={query.band === band.id}
                className="chip h-7 border-none bg-mist text-[11.5px] data-[on=true]:bg-ink data-[on=true]:text-white"
                data-on={query.band === band.id}
              >
                {t(band.key as never)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-mist/40 pb-14 pt-5 sm:pb-20">
        <div className="wrap">
          <div className="mb-3.5 flex items-center justify-between">
            <p className="text-[12px] text-slate-body" style={{ fontWeight: 600 }}>
              {t('store.itemCount', { n: results.length })}
              <span className="text-muted"> · {inStockCount} {t('store.inStock').toLowerCase()}</span>
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] text-muted">
              <ArrowUpDown size={11} />
              {query.sort === 'new' ? t('store.sortNew') : query.sort === 'low' ? t('store.sortLow') : query.sort === 'high' ? t('store.sortHigh') : t('store.sortName')}
            </span>
          </div>

          {loading && products.length === 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="card overflow-hidden">
                  <div className="aspect-[4/3] animate-pulse bg-mist" />
                  <div className="space-y-2 p-3.5">
                    <div className="h-2.5 w-1/3 animate-pulse rounded bg-mist" />
                    <div className="h-3.5 w-full animate-pulse rounded bg-mist" />
                    <div className="h-5 w-1/2 animate-pulse rounded bg-mist" />
                  </div>
                </div>
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-[22px] border border-line bg-white px-5 py-14 text-center">
              <PackageSearch size={26} className="mx-auto text-muted/60" />
              <h2 className="mt-3 text-[17px]">{t('store.emptyTitle')}</h2>
              <p className="mt-1.5 text-[13px] text-slate-body">{t('store.emptyBody')}</p>
              <button
                type="button"
                onClick={() => setQuery({ search: '', category: 'all', band: 'any', sort: 'new' })}
                className="btn btn-quiet btn-sm mt-4"
              >
                {t('store.reset')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {results.map((product, i) => (
                <Reveal key={product.id} delay={Math.min(i * 35, 280)}>
                  <ProductCard product={product} />
                </Reveal>
              ))}
            </div>
          )}

          <div className="mt-8 overflow-hidden rounded-[22px] gradient-ink px-5 py-6 text-white sm:px-8 sm:py-8">
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="pointer-events-none absolute inset-0 circuit-light opacity-25" aria-hidden="true" />
              <div className="relative">
                <h2 className="text-[19px] leading-snug sm:text-[23px]">{t('cta.title')}</h2>
                <p className="mt-1.5 max-w-[460px] text-[12.5px] leading-relaxed text-white/60">{t('store.stockNote')}</p>
              </div>
              <a href={waLink(t('cta.button'))} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp relative shrink-0">
                <WhatsAppIcon size={17} />
                {t('cta.button')}
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* mobile filter sheet */}
      <div className={`fixed inset-0 z-[60] sm:hidden ${sheetOpen ? '' : 'pointer-events-none'}`} aria-hidden={!sheetOpen}>
        <div
          onClick={() => setSheetOpen(false)}
          className={`absolute inset-0 bg-ink/45 transition-opacity duration-300 ${sheetOpen ? 'opacity-100' : 'opacity-0'}`}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('store.category')}
          className={`absolute inset-x-0 bottom-0 rounded-t-[24px] bg-white p-5 pb-8 transition-transform duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            sheetOpen ? 'translate-y-0' : 'translate-y-full'
          }`}
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[15px]">{t('store.category')}</h2>
            <button type="button" onClick={() => setSheetOpen(false)} className="grid h-9 w-9 place-items-center rounded-full bg-mist" aria-label={t('common.close')}>
              <X size={16} />
            </button>
          </div>

          <p className="label">{t('store.category')}</p>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setQuery((q) => ({ ...q, category: cat.id }))}
                aria-pressed={query.category === cat.id}
                className="chip h-9 text-[12.5px]"
              >
                {cat.id === 'all' ? t('common.all') : cat.id}
              </button>
            ))}
          </div>

          <p className="label mt-5">{t('store.price')}</p>
          <div className="flex flex-wrap gap-1.5">
            {bands.map((band) => (
              <button
                key={band.id}
                type="button"
                onClick={() => setQuery((q) => ({ ...q, band: band.id }))}
                aria-pressed={query.band === band.id}
                className="chip h-9 text-[12.5px]"
              >
                {t(band.key as never)}
              </button>
            ))}
          </div>

          <p className="label mt-5">{t('store.sort')}</p>
          <div className="flex flex-wrap gap-1.5">
            {([
              ['new', 'store.sortNew'],
              ['low', 'store.sortLow'],
              ['high', 'store.sortHigh'],
              ['name', 'store.sortName'],
            ] as const).map(([id, key]) => (
              <button
                key={id}
                type="button"
                onClick={() => setQuery((q) => ({ ...q, sort: id }))}
                aria-pressed={query.sort === id}
                className="chip h-9 text-[12.5px]"
              >
                {t(key)}
              </button>
            ))}
          </div>

          <div className="mt-6 flex gap-2">
            <button
              type="button"
              onClick={() => setQuery({ search: '', category: 'all', band: 'any', sort: 'new' })}
              className="btn btn-ghost flex-1"
            >
              {t('store.reset')}
            </button>
            <button type="button" onClick={() => setSheetOpen(false)} className="btn btn-primary flex-1">
              {t('store.itemCount', { n: results.length })}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
