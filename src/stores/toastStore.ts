import { create } from 'zustand'

/**
 * Short messages over the viewport (`components/Toasts.tsx`): a save that could not be
 * read, a link copied. Mode-agnostic, so the shell may show it.
 */
export type ToastKind = 'info' | 'error'

export interface Toast {
  id: number
  kind: ToastKind
  text: string
}

export interface ToastState {
  toasts: Toast[]
  push: (kind: ToastKind, text: string) => number
  dismiss: (id: number) => void
}

let nextId = 1
/** At most this many at once; the oldest goes first. */
const MAX_TOASTS = 4

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (kind, text) => {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }].slice(-MAX_TOASTS) }))
    return id
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

export const toastError = (text: string) => useToastStore.getState().push('error', text)
export const toastInfo = (text: string) => useToastStore.getState().push('info', text)
