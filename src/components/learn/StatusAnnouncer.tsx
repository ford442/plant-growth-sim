/**
 * The screen reader's view of the run: a polite live region that says why things are as they are
 * and the key numbers, at most once every {@link ANNOUNCE_MS}, and only when that has changed.
 */
import { useEffect, useRef, useState } from 'react'

export const ANNOUNCE_MS = 5000

/** `read` must be a stable function (a module-level one). */
export function StatusAnnouncer({ read }: { read: () => string }) {
  const [text, setText] = useState('')
  const said = useRef('')
  useEffect(() => {
    const tick = () => {
      const now = read()
      if (now !== said.current) setText((said.current = now))
    }
    // not on mount: the region has to be in the page before its first words are heard
    const first = setTimeout(tick, 1000)
    const timer = setInterval(tick, ANNOUNCE_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [read])
  return (
    <p className="sr-only" role="status" aria-live="polite" data-status-line>
      {text}
    </p>
  )
}
