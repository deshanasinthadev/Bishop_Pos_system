import type { ReactNode } from 'react'
import { useApp } from '../lib/store'
import { site } from '../lib/i18n'

const digits = site.whatsapp.replace(/\D/g, '')

/** Build a wa.me link with a pre-filled, properly encoded message. */
export const waLink = (message: string) => `https://wa.me/${digits}?text=${encodeURIComponent(message)}`

export function Logo({
  size = 34,
  showWordmark = true,
  light = false,
  compact = false,
}: {
  size?: number
  showWordmark?: boolean
  light?: boolean
  compact?: boolean
}) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className="grid shrink-0 place-items-center overflow-hidden rounded-[10px] bg-ink"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 120 120" width={size} height={size}>
          <path
            d="M32 30h44a5 5 0 0 1 5 5v38l-54 14V35a5 5 0 0 1 5-5z"
            fill="none"
            stroke="#7EE0B4"
            strokeOpacity=".55"
            strokeWidth="3.4"
            strokeLinejoin="round"
          />
          <path d="M27 87l34-9 32 12-34 9-32-12z" fill="none" stroke="#7EE0B4" strokeOpacity=".4" strokeWidth="3.4" strokeLinejoin="round" />
          <g stroke="#10B981" strokeWidth="2.4" strokeOpacity=".8" fill="none" strokeLinecap="round">
            <path d="M40 42h14v10" />
            <path d="M70 44h-8v12h-6" />
            <path d="M40 66h10l6 6" />
          </g>
          <path
            d="M60 33.5c2.6 0 4.6 2 4.6 4.5 0 2-1.2 3.6-2.9 4.3 3.3 2.6 5 6.2 5 10.2 0 3.4-1.1 6.2-3 8.3h6.9c1 0 1.7.8 1.7 1.8s-.7 1.8-1.7 1.8H57.8c-1 0-1.8-.8-1.8-1.8s.8-1.8 1.8-1.8h4.4c-2.3-2.3-3.6-5.4-3.6-8.9 0-4.1 1.9-7.7 5.1-10.2a4.5 4.5 0 0 1-2.8-4.2c0-2.5 2-4.5 4.5-4.5z"
            fill="#F4F6F6"
          />
          <path d="M52 74h16l3 8H49l3-8z" fill="#F4F6F6" />
        </svg>
      </span>
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={`text-[15px] tracking-[0.14em] ${light ? 'text-white' : 'text-ink'} ${compact ? 'text-[13px]' : ''}`}
            style={{ fontWeight: 700 }}
          >
            BISHOP
          </span>
          <span
            className={`mt-[3px] text-[8.5px] tracking-[0.3em] ${light ? 'text-white/55' : 'text-muted'}`}
            style={{ fontWeight: 600 }}
          >
            TECHNOLOGIES
          </span>
        </span>
      )}
    </span>
  )
}

export function LangToggle({ className = '' }: { className?: string }) {
  const { lang, setLang, t } = useApp()
  return (
    <div
      className={`relative inline-flex items-center rounded-full border border-line bg-mist p-0.5 ${className}`}
      role="group"
      aria-label={t('lang.switch')}
      style={
        {
          '--en-w': '38px',
          '--si-w': '64px',
          '--pill-w': lang === 'en' ? 'var(--en-w)' : 'var(--si-w)',
        } as React.CSSProperties
      }
    >
      <span
        aria-hidden="true"
        className="absolute top-0.5 bottom-0.5 bg-ink shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          width: 'var(--pill-w)',
          left: '2px',
          borderRadius: 999,
          transform: lang === 'si' ? 'translateX(var(--en-w))' : 'translateX(0)',
        }}
      />
      {(['en', 'si'] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          aria-pressed={lang === code}
          className={`relative z-10 whitespace-nowrap rounded-full py-1.5 transition-colors duration-200 ${
            code === 'en' ? 'text-[12px]' : 'text-[11px]'
          } ${lang === code ? 'text-white' : 'text-slate-body hover:text-ink'}`}
          style={
            {
              fontWeight: 600,
              width: code === 'en' ? 'var(--en-w)' : 'var(--si-w)',
            } as React.CSSProperties
          }
        >
          {code === 'en' ? 'EN' : 'සිංහල'}
        </button>
      ))}
    </div>
  )
}

export function WhatsAppIcon({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15s-.77.96-.94 1.16c-.17.2-.35.22-.65.07-.3-.15-1.27-.47-2.42-1.49-.9-.8-1.5-1.79-1.67-2.09-.17-.3-.02-.47.13-.62.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.6-.92-2.19-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.01-1.04 2.47 0 1.46 1.06 2.87 1.21 3.07.15.2 2.08 3.32 5.05 4.53.71.3 1.26.48 1.69.62.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.42-.07-.13-.27-.2-.57-.35z" />
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.32 4.96L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.84 9.84 0 0 0 12.04 2zm0 18.13h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24 2.2 0 4.27.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.23 8.23z" />
    </svg>
  )
}

export function Section({
  children,
  className = '',
  id,
}: {
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section id={id} className={`py-14 sm:py-20 ${className}`}>
      {children}
    </section>
  )
}

export function SectionHead({
  eyebrow,
  title,
  lead,
  align = 'left',
  action,
}: {
  eyebrow?: string
  title: string
  lead?: string
  align?: 'left' | 'center'
  action?: ReactNode
}) {
  return (
    <div
      className={`mb-8 flex flex-col gap-4 sm:mb-10 ${
        align === 'center' ? 'items-center text-center' : 'sm:flex-row sm:items-end sm:justify-between'
      }`}
    >
      <div className={align === 'center' ? 'max-w-2xl' : 'max-w-2xl'}>
        {eyebrow && <p className="eyebrow mb-2.5">{eyebrow}</p>}
        <h2 className="text-[26px] sm:text-[34px] leading-[1.1]">{title}</h2>
        {lead && <p className="mt-3 text-[14.5px] leading-relaxed text-slate-body sm:text-[15.5px]">{lead}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
