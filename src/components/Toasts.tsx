import { useEffect } from 'react'
import { useToastStore, type Toast } from '../stores/toastStore'
import { m } from '../i18n'

/** How long a message stays: errors longer, they usually need reading. */
const LIFETIME_MS = { info: 6000, error: 10000 }

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToastStore((s) => s.dismiss)
  useEffect(() => {
    const t = setTimeout(() => dismiss(toast.id), LIFETIME_MS[toast.kind])
    return () => clearTimeout(t)
  }, [toast, dismiss])
  return (
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      <span>{toast.text}</span>
      <button className="toast-close" onClick={() => dismiss(toast.id)} aria-label={m.session.dismiss}>
        ×
      </button>
    </div>
  )
}

/** Short messages over the viewport (`stores/toastStore.ts`). Mode-agnostic: part of the shell. */
export function Toasts() {
  const toasts = useToastStore((s) => s.toasts)
  if (toasts.length === 0) return null
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  )
}
