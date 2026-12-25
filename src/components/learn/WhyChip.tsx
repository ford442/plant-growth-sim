/** The "Why?" chip next to a readout: opens one to three sentences about the state right now. */
import { useEffect, useId, useState } from 'react'
import { m } from '../../i18n'

/** `explain` must be a stable function (a module-level one): it is sampled while the answer is open. */
export function WhyChip({ explain }: { explain: () => string[] }) {
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState<string[]>([])
  const id = useId()

  useEffect(() => {
    if (!open) return
    const read = () => {
      const now = explain()
      setLines((was) => (now.join('\n') === was.join('\n') ? was : now))
    }
    read()
    const timer = setInterval(read, 500)
    return () => clearInterval(timer)
  }, [open, explain])

  return (
    <div className="why">
      <button
        type="button"
        className="why-chip"
        aria-expanded={open}
        aria-controls={id}
        title={m.explain.chipTitle}
        data-why
        onClick={() => setOpen(!open)}
      >
        {m.explain.chip}
      </button>
      <div className="why-answer" id={id} hidden={!open}>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  )
}
