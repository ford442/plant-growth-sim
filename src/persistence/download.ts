/** Handing the visitor a file. */

/** `2026-04-01-09-30-00`, for a file name. */
export const fileStamp = (now: Date) => now.toISOString().slice(0, 19).replace(/[:T]/g, '-')

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
