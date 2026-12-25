/** The sim worker's entry: `simHost.ts` on a worker's own message port. */
import type { FromWorker, ToWorker } from './protocol'
import { createSimHost } from './simHost'

/** What this file uses of a dedicated worker's global scope (the app's types are the page's). */
const scope = self as unknown as {
  postMessage: (message: FromWorker, transfer: Transferable[]) => void
  onmessage: (e: MessageEvent<ToWorker>) => void
}
const host = createSimHost((message, transfer = []) => scope.postMessage(message, transfer))
scope.onmessage = (e) => void host.handle(e.data)
