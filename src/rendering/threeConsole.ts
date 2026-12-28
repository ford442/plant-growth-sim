/**
 * React Three Fiber 9 gives every canvas a `THREE.Clock`, which three has deprecated since r183,
 * so every load warned about something no code here can change. three sends all of its logging
 * through one hook: this drops that single message and prints the rest as three would have.
 *
 * Delete this file when R3F stops using `Clock` (`threeConsole.test.ts` fails when it does).
 */
import { setConsoleFunction } from 'three'

export const SILENCED = 'THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.'

/** The trace three hands on with a node material (TSL) message, when it has one. */
interface NodeStackTrace {
  isStackTrace: true
  getError(message: string): unknown
}

const isStackTrace = (value: unknown): value is NodeStackTrace => (value as NodeStackTrace | undefined)?.isStackTrace === true

export function installThreeConsole(): void {
  setConsoleFunction((type, message, ...params) => {
    if (message === SILENCED) return
    const [trace] = params
    if (type !== 'log' && isStackTrace(trace)) console[type](trace.getError(message))
    else console[type](message, ...params)
  })
}
