import { useState, type FormEvent } from 'react'
import { ArrowRight, Search } from 'lucide-react'
import { useApp } from '../lib/store'
import { normaliseRef } from '../lib/format'

export function TrackSearch({
  variant = 'hero',
  initial = '',
  autoFocus = false,
}: {
  variant?: 'hero' | 'page'
  initial?: string
  autoFocus?: boolean
}) {
  const { t, navigate } = useApp()
  const [value, setValue] = useState(initial)
  const [shake, setShake] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const ref = normaliseRef(value)
    if (!ref) {
      setShake(true)
      window.setTimeout(() => setShake(false), 420)
      return
    }
    navigate({ name: 'track', ref }, { replace: true })
  }

  return (
    <form
      onSubmit={submit}
      className={`group relative flex items-center gap-2 rounded-[20px] border bg-white p-1.5 transition-all duration-300 ${
        shake ? 'animate-[shake_.4s_ease]' : ''
      } ${
        variant === 'hero'
          ? 'border-line shadow-[0_18px_40px_-26px_rgba(19,34,31,.55)] focus-within:border-emerald/60 focus-within:shadow-[0_22px_50px_-24px_rgba(27,94,75,.45)]'
          : 'border-line shadow-[0_10px_28px_-22px_rgba(19,34,31,.5)] focus-within:border-emerald/60'
      }`}
      role="search"
    >
      <span
        className={`grid shrink-0 place-items-center text-muted ${variant === 'hero' ? 'h-9 w-9 sm:h-11 sm:w-11' : 'h-9 w-9 sm:h-10 sm:w-10'}`}
        aria-hidden="true"
      >
        <Search size={17} strokeWidth={2.2} />
      </span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.toUpperCase())}
        placeholder={t('track.quickPlaceholder')}
        aria-label={t('track.inputLabel')}
        autoFocus={autoFocus}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        inputMode="text"
        className="min-w-0 flex-1 border-0 bg-transparent py-2 font-tabular text-[13.5px] tracking-wide text-ink outline-none placeholder:font-sans placeholder:tracking-normal placeholder:text-[12px] placeholder:text-muted/80 sm:text-[15px] sm:placeholder:text-[13px]"
      />
      <button
        type="submit"
        className={`btn btn-primary shrink-0 gap-1.5 px-3.5 text-[12.5px] sm:px-4 sm:text-[13px] ${
          variant === 'hero' ? 'min-h-[42px]' : 'min-h-[40px]'
        }`}
      >
        <span className="hidden xs:inline">{t('track.quickButton')}</span>
        <ArrowRight size={15} />
      </button>
    </form>
  )
}
