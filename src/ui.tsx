import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, FileDown, Inbox, Printer, X } from 'lucide-react'
import type { Row } from './types'
import { str, useWork } from './ui-helpers'

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="field"><span>{label}{props.required && <i> *</i>}</span><input {...props} /></label>
}

export function Select({ label, name, options, value, defaultValue, required, onChange }: {
  label: string; name: string; options: (string | { value: string | number; label: string })[]
  value?: string; defaultValue?: string; required?: boolean; onChange?: (value: string) => void
}) {
  return <label className="field"><span>{label}{required && <i> *</i>}</span>
    <select name={name} value={value} defaultValue={defaultValue} required={required} onChange={event => onChange?.(event.target.value)}>
      {options.map(entry => typeof entry === 'string' ? <option key={entry}>{entry}</option> : <option key={entry.value} value={entry.value}>{entry.label}</option>)}
    </select>
  </label>
}

export function TextArea({ label, name, value, required }: { label: string; name: string; value?: string; required?: boolean }) {
  return <label className="field"><span>{label}{required && <i> *</i>}</span><textarea name={name} defaultValue={value} required={required} /></label>
}

export function Heading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</div>
}

export function Empty({ title, detail }: { title: string; detail?: string }) {
  return <div className="empty-state"><Inbox size={24} /><strong>{title}</strong>{detail && <span>{detail}</span>}</div>
}

export function Skeleton() {
  return <div className="skeleton-stack" role="status" aria-label="Loading">{Array.from({ length: 4 }, (_, index) => <span key={index} />)}</div>
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const element = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)
  const id = useId()
  useEffect(() => {
    const current = element.current
    current?.showModal()
    current?.querySelector<HTMLElement>('[data-initial-focus], .modal-search input, form input:not([type="hidden"]):not([type="checkbox"]):not([type="file"])')?.focus()
    return () => current?.close()
  }, [])
  const close = () => {
    if (!dirty.current || window.confirm('Discard unsaved changes?')) onClose()
  }
  return <dialog ref={element} aria-labelledby={id} className={`modal ${wide ? 'modal-wide' : ''}`}
    onCancel={event => { event.preventDefault(); close() }}
    onChange={event => {
      if ((event.target as HTMLElement).closest('form[data-dirty]')) {
        dirty.current = true
        element.current?.setAttribute('data-unsaved', '')
      }
    }}
    onReset={() => { dirty.current = false; element.current?.removeAttribute('data-unsaved') }}>
    <header className="modal-heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={close}><X size={20} /></button></header>
    {children}
  </dialog>
}

export function Table<T>({ columns, rows, empty = 'No records yet', pageSize = 16 }: {
  columns: { label: string; cell: (row: T) => ReactNode }[]; rows: T[]; empty?: string; pageSize?: number
}) {
  const [page, setPage] = useState(0)
  const last = Math.max(0, Math.ceil(rows.length/pageSize)-1)
  const current = Math.min(page, last)
  if (!rows.length) return <div className="panel"><Empty title={empty} /></div>
  return <div className="panel table-wrap">
    <table><thead><tr>{columns.map(column => <th scope="col" key={column.label}>{column.label}</th>)}</tr></thead>
      <tbody>{rows.slice(current*pageSize, (current+1)*pageSize).map((row, index) => <tr key={str((row as Row).id ?? index)}>
        {columns.map(column => <td key={column.label}>{column.cell(row)}</td>)}</tr>)}</tbody>
    </table>
    {last > 0 && <div className="pagination"><span>{current*pageSize+1}–{Math.min((current+1)*pageSize, rows.length)} of {rows.length}</span>
      <button aria-label="Previous page" className="icon-button" disabled={!current} onClick={() => setPage(current-1)}><ArrowLeft size={17} /></button>
      <button aria-label="Next page" className="icon-button" disabled={current === last} onClick={() => setPage(current+1)}><ArrowRight size={17} /></button></div>}
  </div>
}

export function Badge({ status }: { status: string }) {
  const tone = /active|pass|approved|converted|delivered|ready|completed|in stock|consumed/i.test(status) ? 'green'
    : /cancel|reject|fail|expired|out of stock/i.test(status) ? 'red' : /wait|low stock|reserved/i.test(status) ? 'amber' : 'blue'
  return <span className={`status-pill ${tone}`}>{status}</span>
}

export function InlineError({ message }: { message: string }) {
  return message ? <div className="inline-error" role="alert">{message}</div> : null
}

export function Output({ kind, id, extra, thermal }: { kind: string; id?: number; extra?: Row; thermal?: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const { error, busy, perform } = useWork()
  const output = (mode: string) => perform(() => window.bishop.request('documents:output', { kind, id, ...extra, mode }))
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p' && !event.repeat) {
        const scope = document.querySelector('dialog[open]') || document
        const visible = [...scope.querySelectorAll('.output-actions')].filter(element => element.getClientRects().length)
        if (visible.at(-1) !== container.current) return
        event.preventDefault()
        void output('print')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })
  return <div className="output-actions" ref={container}><div className="actions">
    <button className="button secondary" disabled={busy} onClick={() => void output('print')}><Printer size={15} /> Print</button>
    {thermal && <button className="button secondary" disabled={busy} onClick={() => void output('thermal')}>Thermal receipt</button>}
    <button className="button secondary" disabled={busy} onClick={() => void output('pdf')}><FileDown size={15} /> Save PDF</button>
  </div><InlineError message={error} /></div>
}

export function Save({ busy, children = 'Save' }: { busy: boolean; children?: ReactNode }) {
  return <button className="button primary" disabled={busy}><Check size={16} />{busy ? 'Saving…' : children}</button>
}

