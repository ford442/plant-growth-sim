/**
 * UI for the lytic sandbox: a timeline strip over the viewport and a sidebar
 * panel with the challenge flags. Both sample the store at ~5 Hz instead of
 * re-rendering on every fixed step.
 */

import { useEffect, useState } from 'react'
import { useLyticStore } from '../../stores/lyticStore'
import { EGRESS_PHASE_LABEL } from '../../simulation/parasite/egress'
import { MJ_PHASE_DEFS, MJ_FAILURE_LABEL } from '../../simulation/parasite/invasion'
import {
  LYTIC_ORDER,
  LYTIC_PHASE_DEFS,
  lyticProgress,
  SANDBOX_CAPACITY,
  SANDBOX_ROUNDS,
  type LyticPhase,
  type LyticState,
} from '../../simulation/parasite/lytic/sandbox'
import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'
import { pm } from '../../i18n/parasite'

function useLyticSnapshot(): LyticState {
  const [snap, setSnap] = useState(() => useLyticStore.getState().lytic)
  useEffect(() => {
    const id = setInterval(() => setSnap(useLyticStore.getState().lytic), 200)
    return () => clearInterval(id)
  }, [])
  return snap
}

/** One line on what is happening inside the current phase. */
function phaseDetail(s: LyticState): string {
  switch (s.phase) {
    case 'glide':
      if (!s.zoite.contact) return pm.lytic.sedimenting
      if (!s.zoite.conoid) return pm.lytic.immotile
      return pm.lytic.gliding(s.zoite.speed.toFixed(1), s.zoite.distance.toFixed(1))
    case 'attach':
    case 'invade':
      return s.mj ? `${MJ_PHASE_DEFS[s.mj.phase].name} — ${MJ_PHASE_DEFS[s.mj.phase].note}` : ''
    case 'vacuole':
      return pm.lytic.sealed
    case 'replicate':
      return s.pv
        ? pm.lytic.replicating(s.pv.round + 1, SANDBOX_ROUNDS, s.pv.parasites, Math.round(s.pv.division * 100))
        : ''
    case 'egress':
      return s.pv ? pm.lytic.egress(EGRESS_PHASE_LABEL[s.pv.egress.phase], s.pv.egress.ph.toFixed(2), Math.floor(s.pv.egress.pores)) : ''
    case 'lysed':
      return pm.lytic.released(s.released.length)
    case 'trapped':
      return pm.lytic.trapped(s.pv?.egress.ph.toFixed(2))
    case 'stalled':
      return pm.lytic.stalled
    case 'aborted':
      return s.mj?.failure ? MJ_FAILURE_LABEL[s.mj.failure] : pm.lytic.junctionFailed
  }
}

const FAILURE_SLOT: Partial<Record<LyticPhase, LyticPhase>> = {
  // where on the timeline each dead end happens
  stalled: 'glide',
  aborted: 'invade',
  trapped: 'egress',
}

/** Timeline strip along the foot of the viewport. */
export function LyticTimeline() {
  const s = useLyticSnapshot()
  const failedAt = FAILURE_SLOT[s.phase]
  const current = failedAt ?? s.phase
  const idx = LYTIC_ORDER.indexOf(current)
  const failed = !!failedAt

  return (
    <div className="lytic-hud">
      <div className="lytic-steps">
        {LYTIC_ORDER.map((p, i) => {
          const state = i < idx ? 'done' : i === idx ? (failed ? 'failed' : 'active') : ''
          return (
            <div key={p} className={`lytic-step ${state}`} title={LYTIC_PHASE_DEFS[p].note}>
              {i === idx && failed ? LYTIC_PHASE_DEFS[s.phase].name : LYTIC_PHASE_DEFS[p].name}
            </div>
          )
        })}
      </div>
      <div className="lytic-bar">
        <div className={`lytic-bar-fill ${failed ? 'failed' : ''}`} style={{ width: `${lyticProgress(s) * 100}%` }} />
      </div>
      <div className="lytic-detail">
        <span>{phaseDetail(s)}</span>
        <span className="muted">
          {pm.lytic.clocks(s.actionSeconds.toFixed(0), s.lesionHours.toFixed(1))}
        </span>
      </div>
    </div>
  )
}

/** Sidebar: flags, replay, and what the current phase means. */
export function LyticPanel() {
  const s = useLyticSnapshot()
  const flags = useLyticStore((st) => st.flags)
  const seed = useLyticStore((st) => st.seed)
  const setFlag = useLyticStore((st) => st.setFlag)
  const replay = useLyticStore((st) => st.replay)
  const reroll = useLyticStore((st) => st.reroll)

  return (
    <div className="panel parasite-info">
      <h3>
        {pm.lytic.heading} <span className="muted">{pm.lytic.seed(seed)}</span>
      </h3>
      <p className="gem-blurb">{pm.lytic.blurb(SANDBOX_CAPACITY)}</p>
      <p className="term-line">
        <Term term={PARASITE_GLOSSARY.glideosome} /> · <Term term={PARASITE_GLOSSARY.movingJunction} /> ·{' '}
        <Term term={PARASITE_GLOSSARY.endodyogeny} /> · <Term term={PARASITE_GLOSSARY.plp1} />
      </p>

      <div className="btn-row">
        <button className="btn" onClick={replay} title={pm.lytic.replayTitle}>
          {pm.lytic.replay}
        </button>
        <button className="btn" onClick={reroll} title={pm.lytic.newSeedTitle}>
          {pm.lytic.newSeed}
        </button>
      </div>

      <div className="status-label">{pm.lytic.now(LYTIC_PHASE_DEFS[s.phase].name)}</div>
      <p className="gem-note">{LYTIC_PHASE_DEFS[s.phase].note}</p>

      <div className="kv-grid">
        <span>{pm.lytic.glidePath}</span>
        <b>{s.zoite.distance.toFixed(1)} µm</b>
        <span>{pm.lytic.adhesion}</span>
        <b>{Math.round(s.zoite.adhesion * 100)}%</b>
        <span>{pm.lytic.conoid}</span>
        <b>{s.zoite.conoid ? pm.lytic.tethered : pm.lytic.detached}</b>
        {s.mj && (
          <>
            <span>{pm.lytic.junctionProteins}</span>
            <b>
              {Math.round(s.mj.ama1 * 100)}% / {Math.round(s.mj.ron2 * 100)}%
            </b>
          </>
        )}
        {s.pv && (
          <>
            <span>{pm.lytic.parasites}</span>
            <b>
              {s.pv.parasites} <span className="muted">{pm.lytic.round(s.pv.round)}</span>
            </b>
            <span>{pm.lytic.vacuolarPh}</span>
            <b>{s.pv.egress.ph.toFixed(2)}</b>
            <span>{pm.lytic.pores}</span>
            <b>{Math.floor(s.pv.egress.pores)}</b>
          </>
        )}
      </div>

      <div className="status-label">{pm.lytic.flags}</div>
      <div className="toggle-column">
        <label data-lesson="plp1" className="toggle" title={pm.lytic.plp1Title}>
          <input type="checkbox" checked={flags.deltaPlp1} onChange={(e) => setFlag('deltaPlp1', e.target.checked)} />
          {pm.lytic.plp1} <span className="muted">{pm.lytic.plp1Effect}</span>
        </label>
        <label className="toggle" title={pm.lytic.rng2Title}>
          <input type="checkbox" checked={flags.rng2Loss} onChange={(e) => setFlag('rng2Loss', e.target.checked)} />
          {pm.lytic.rng2} <span className="muted">{pm.lytic.rng2Effect}</span>
        </label>
      </div>
      <p className="gem-note">{pm.lytic.flagNote}</p>
    </div>
  )
}
