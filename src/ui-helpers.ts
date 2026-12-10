import { useCallback, useRef, useState, type FormEvent } from 'react'

const currency = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const money = (value: unknown) => 'Rs. ' + currency.format(Number(value) || 0)
export const str = (value: unknown) => value == null ? '' : String(value)
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date())
export const dateTime = (value: unknown) => value ? new Intl.DateTimeFormat('en-LK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Colombo' }).format(new Date(str(value))) : '—'
export const dateOnly = (value: unknown) => value ? new Intl.DateTimeFormat('en-LK', { dateStyle: 'medium', timeZone: 'Asia/Colombo' }).format(new Date(str(value))) : '—'
export const messageOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': Error:\s*/, '')
export const formValues = (event: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget).entries())
export const manager = (role: string) => role === 'owner' || role === 'admin'

export function useWork() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const perform = useCallback(async (work: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setError('')
    setBusy(true)
    try { await work() } catch (reason) { setError(messageOf(reason)) }
    finally { running.current = false; setBusy(false) }
  }, [])
  return { error, busy, perform, clearError: () => setError('') }
}

export async function readPhoto(file: File, maxDimension = 1000) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1_800_000) throw new Error('Choose a PNG, JPEG or WebP photo smaller than 1.8 MB')
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, maxDimension/Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width*scale))
    canvas.height = Math.max(1, Math.round(bitmap.height*scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Unable to prepare the photo')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', .86)
  } finally { bitmap.close() }
}
