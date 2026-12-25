/**
 * A sim worker without a thread (tests): the real `SimHost` behind a port that copies every
 * message the way `postMessage` does, so nothing can lean on sharing an object with the other side.
 */
import { createSimHost } from '../worker/simHost'
import type { WorkerPort } from '../worker/simClient'
import type { FromWorker, ToWorker } from '../worker/protocol'

export class FakeWorker implements WorkerPort {
  onmessage: WorkerPort['onmessage'] = null
  onerror: WorkerPort['onerror'] = null
  onmessageerror: WorkerPort['onmessageerror'] = null
  terminated = false
  readonly sent: ToWorker['type'][] = []
  readonly received: FromWorker[] = []
  private busy: Promise<unknown> = Promise.resolve()
  private readonly host = createSimHost((message, transfer = []) => {
    if (this.terminated) return
    const copy = structuredClone(message, { transfer })
    this.received.push(copy)
    this.onmessage?.({ data: copy } as MessageEvent<FromWorker>)
  })

  postMessage(message: ToWorker, transfer: Transferable[] = []): void {
    if (this.terminated) return
    this.sent.push(message.type)
    const copy = structuredClone(message, { transfer })
    // (delivered later, as a real one would, and without waiting for the one before: the host keeps the order)
    const handled = Promise.resolve().then(() => this.host.handle(copy))
    this.busy = Promise.all([this.busy, handled])
  }
  terminate(): void {
    this.terminated = true
  }
  /** Everything sent so far has been handled. */
  async idle(): Promise<void> {
    for (let was; was !== this.busy; ) await (was = this.busy)
  }
  crash(message: string): void {
    this.onerror?.({ message } as ErrorEvent)
  }
}
