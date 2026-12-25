/**
 * The Field view's own HUD: how far the carrier's aversion has gone, what it is
 * carrying and where, and how close a cat is.
 *
 * Sampled on a 200 ms timer like `GameHud` and `TissueHud`, for the same reason:
 * rodent positions and the cyst load move on every one of the 60 fixed steps a
 * second, and a person needs a few readings a second, not sixty.
 */

import { useEffect, useState } from 'react'
import { NICHE_DEFS, type NicheId } from '../../simulation/parasite/hostImmunity'
import { ATTRACTION_FLOOR, cystLoadOf, fearLabel, weightedCnsLoad } from '../../simulation/parasite/behaviour/manipulation'
import { focalRodent } from '../../simulation/parasite/behaviour/state'
import { CAPTURE_RADIUS, PURSUIT_RADIUS } from '../../simulation/parasite/behaviour/felid'
import { inBurrow } from '../../simulation/parasite/behaviour/rodent'
import { useParasiteStore } from '../../stores/parasiteStore'

interface Snap {
  /** No arena at all: the layer is off. */
  off: boolean
  /** The carrier has been eaten or has died. */
  gone: boolean
  /** A cat took the carrier. */
  eaten: boolean
  /** ...and the cysts in it actually reached a felid gut. */
  transmitted: boolean
  aversion: number
  label: string
  weighted: number
  byNiche: { id: NicheId; name: string; count: number }[]
  /** Metres to the nearest cat, or null when none is in the arena. */
  catDistance: number | null
  sheltering: boolean
  predations: number
}

const EMPTY: Snap = {
  off: true,
  gone: false,
  eaten: false,
  transmitted: false,
  aversion: 1,
  label: '',
  weighted: 0,
  byNiche: [],
  catDistance: null,
  sheltering: false,
  predations: 0,
}

function read(): Snap {
  const { world } = useParasiteStore.getState()
  const b = world.behaviour
  if (b === null) return EMPTY
  const focal = focalRodent(b)
  const load = cystLoadOf(world.cysts)

  // the whole breakdown, not just the CNS: part of the point is that a cyst in
  // muscle is a fine reservoir and does nothing at all for the behaviour
  const counts = new Map<NicheId, number>()
  for (const c of world.cysts) {
    if (c.intact) counts.set(c.niche, (counts.get(c.niche) ?? 0) + 1)
  }

  return {
    off: false,
    gone: focal === null || !focal.alive,
    eaten: b.firstPredationHour !== null,
    transmitted: b.transmitted && world.compartment === 'felidGut',
    aversion: focal?.fearGain ?? 1,
    label: fearLabel(focal?.fearGain ?? 1),
    weighted: weightedCnsLoad(load),
    byNiche: [...counts.entries()]
      .map(([id, count]) => ({ id, name: NICHE_DEFS[id].name, count }))
      .sort((a, b2) => b2.count - a.count),
    catDistance:
      focal === null || b.cats.length === 0
        ? null
        : Math.min(...b.cats.map((c) => Math.hypot(c.pos.x - focal.pos.x, c.pos.z - focal.pos.z))),
    sheltering: focal !== null && inBurrow(focal),
    predations: b.predations,
  }
}

function useSnapshot(): Snap {
  const [snap, setSnap] = useState(read)
  useEffect(() => {
    const id = setInterval(() => setSnap(read()), 200)
    return () => clearInterval(id)
  }, [])
  return snap
}

/** How close the cat is, in words — a bar of metres would read as precision the sim does not have. */
function proximity(metres: number | null, sheltering: boolean): string {
  if (metres === null) return 'no cats'
  if (sheltering) return 'sheltering'
  if (metres <= CAPTURE_RADIUS) return 'in reach'
  if (metres <= PURSUIT_RADIUS) return 'being stalked'
  if (metres <= PURSUIT_RADIUS * 2.5) return 'nearby'
  return 'far off'
}

export function FieldHud() {
  const snap = useSnapshot()
  if (snap.off) {
    return (
      <div className="hud">
        <div className="hud-item">
          <span className="label">Arena</span>
          <span className="value">behavioural layer off</span>
        </div>
      </div>
    )
  }

  // aversion runs 1 → −ATTRACTION_FLOOR, so normalise it onto the meter
  const fill = Math.max(0, Math.min(1, 1 - (snap.aversion + ATTRACTION_FLOOR) / (1 + ATTRACTION_FLOOR)))

  return (
    <div className="hud field-hud">
      <div className="hud-item">
        <span className="label">Cat-odour aversion</span>
        <span className="value" title="1.00 is an intact, stereotyped avoidance of cat odour. Below 0 the rodent steers toward it.">
          {snap.aversion.toFixed(2)} — {snap.label}
        </span>
        <span className="bar-track">
          <span className="bar-fill" style={{ width: `${fill * 100}%`, background: 'var(--accent)' }} />
        </span>
      </div>

      <div className="hud-item">
        <span className="label">CNS burden</span>
        <span
          className="value"
          title="Amygdala cysts weighted 1.6× against the rest of the CNS, the ratio Vyas et al. (2007) measured. Cysts in muscle and retina do not count here."
        >
          {snap.weighted.toFixed(1)} weighted
        </span>
      </div>

      <div className="hud-item">
        <span className="label">Cysts by niche</span>
        <span className="value">
          {snap.byNiche.length === 0 ? 'none yet' : snap.byNiche.map((n) => `${n.name} ${n.count}`).join(' · ')}
        </span>
      </div>

      <div className="hud-item">
        <span className="label">Nearest cat</span>
        <span className={`value ${snap.catDistance !== null && snap.catDistance <= PURSUIT_RADIUS ? 'playing' : ''}`}>
          {snap.gone ? 'done' : proximity(snap.catDistance, snap.sheltering)}
        </span>
      </div>

      <div className="hud-item">
        <span className="label">Carrier</span>
        <span className="value">
          {/* being eaten and transmitting are different endings: a carrier taken
              before any cyst was infectious is a dead end, not a passage */}
          {snap.transmitted
            ? 'eaten — the cysts are in a felid gut'
            : snap.eaten
              ? 'eaten — but nothing was transmitted'
              : snap.gone
                ? 'dead, unpredated'
                : `alive · ${snap.predations} taken nearby`}
        </span>
      </div>
    </div>
  )
}
