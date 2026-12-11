import { Package, Star } from 'lucide-react'
import { useApp } from '../lib/store'
import { cardPrice, stockState } from '../lib/format'
import type { Product } from '../lib/types'
import { WhatsAppIcon, waLink } from './brand'

/** Deterministic gradient stand-in so the grid looks intentional without product photos. */
const swatchFor = (seed: string) => {
  const palettes = [
    ['#102a24', '#1b5e4b'],
    ['#16221f', '#2f6f5c'],
    ['#0f2b2a', '#127a63'],
    ['#1a2622', '#3a7d66'],
    ['#12251f', '#0d6b4b'],
    ['#1d2b28', '#55a98a'],
  ]
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 997
  return palettes[h % palettes.length]
}

export function StockBadge({ product, compact = false }: { product: Product; compact?: boolean }) {
  const { t } = useApp()
  const state = stockState(product)
  const base = compact ? 'pill text-[9.5px] px-2 py-[3px]' : 'pill'
  if (state === 'out')
    return <span className={`${base} bg-[#fdeceb] text-[#a63a2f]`}>{t('store.outStock')}</span>
  if (state === 'low')
    return <span className={`${base} bg-[#fdf3e0] text-[#8a5b12]`}>{t('store.lowStock', { n: product.stock })}</span>
  return (
    <span className={`${base} bg-mint text-emerald-deep`}>
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-bright" />
      {t('store.inStock')}
    </span>
  )
}

export function ProductThumb({ product, className = '' }: { product: Product; className?: string }) {
  const [from, to] = swatchFor(product.sku || product.name)
  const initials = (product.brand || product.name).replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'BT'
  if (product.image_url) {
    return (
      <div className={`overflow-hidden bg-white ${className}`}>
        <img
          src={product.image_url}
          alt={product.name}
          loading="lazy"
          className="h-full w-full object-contain p-3 transition-transform duration-500 group-hover:scale-[1.04]"
        />
      </div>
    )
  }
  return (
    <div
      className={`relative grid place-items-center overflow-hidden ${className}`}
      style={{ background: `linear-gradient(140deg, ${from}, ${to})` }}
      aria-hidden="true"
    >
      <div className="absolute inset-0 circuit-light opacity-30" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_18%,rgba(255,255,255,.16),transparent_60%)]" />
      <span className="relative text-[22px] tracking-[0.16em] text-white/30" style={{ fontWeight: 800 }}>
        {initials}
      </span>
      <Package className="absolute bottom-2.5 right-2.5 text-white/20" size={14} />
    </div>
  )
}

export function orderLink(
  product: Product,
  lang: 'en' | 'si',
  t: (key: never, vars?: Record<string, string | number>) => string,
) {
  const tr = t as unknown as (key: string, vars?: Record<string, string | number>) => string
  const inStock = product.stock > 0
  const message = inStock
    ? tr('store.waMessage', {
        name: product.name,
        sku: product.sku,
        price: new Intl.NumberFormat('en-LK').format(product.price),
      })
    : tr('store.waAskMessage', { name: product.name, sku: product.sku })
  void lang
  return { href: waLink(message), inStock }
}

export function ProductCard({ product }: { product: Product }) {
  const { t, lang } = useApp()
  const { href, inStock } = orderLink(product, lang, t as never)
  const name = lang === 'si' ? product.name_si || product.name : product.name

  return (
    <article className="card card-hover group flex h-full flex-col overflow-hidden">
      <div className="relative overflow-hidden">
        <ProductThumb product={product} className="aspect-[5/4] w-full" />
        <div className="absolute left-2 top-2">
          <StockBadge product={product} compact />
        </div>
        {product.featured && (
          <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-white/95 text-[#b07d1a] shadow-sm">
            <Star size={11} fill="currentColor" />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-3">
        <p className="text-[9px] uppercase tracking-[0.12em] text-muted" style={{ fontWeight: 650 }}>
          {product.brand || product.category}
        </p>
        <h3 className="mt-1 line-clamp-2 min-h-[34px] text-[12.5px] leading-[1.35] text-ink" style={{ fontWeight: 610 }}>
          {name}
        </h3>
        <div className="mt-auto flex items-end justify-between gap-1.5 pt-2.5">
          <p className="whitespace-nowrap font-tabular text-[15px] leading-none text-ink" style={{ fontWeight: 700 }}>
            <span className="text-[10px] text-muted">Rs </span>
            {cardPrice(product.price)}
          </p>
          <p className="pb-0.5 font-tabular text-[8.5px] leading-none text-muted/70">{product.sku}</p>
        </div>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={`mt-2.5 flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] transition-all duration-300 ${
            inStock
              ? 'bg-mint text-emerald-deep hover:bg-[#d8f0e6] active:scale-[0.98]'
              : 'bg-mist text-slate-body hover:bg-mist-deep active:scale-[0.98]'
          }`}
          style={{ fontWeight: 640 }}
        >
          <WhatsAppIcon size={12} className="shrink-0" />
          <span className="truncate">{inStock ? t('store.order') : t('store.notify')}</span>
        </a>
      </div>
    </article>
  )
}
