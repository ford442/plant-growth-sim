import { useEffect, useState } from 'react'
import { targetKind } from '../../../a11y/shortcuts'
import { plantFactors } from '../../../explain/plantNow'
import { m } from '../../../i18n'
import { toolsText as t } from '../../../i18n/tools'
import { grownReach, sowProblem } from '../../../simulation/ecosystem/gardening'
import { focusFields } from '../../../simulation/plot'
import { SPECIES_IDS } from '../../../simulation/species'
import { useSimStore } from '../../../stores/simStore'
import { TOOL_IDS, useToolStore, type Aim, type ToolId } from '../../../stores/toolStore'
import { SPECIES_EMOJI } from '../speciesEmoji'
import { dayOf, sownSpecies, toolKey, undoLast } from './act'
import './tools.css'

const ICON: Record<ToolId, string> = { look: '👆', plant: '🌱', water: '💧', fell: '🪓' }
const KEY: Record<ToolId, string> = { look: 'L', plant: 'P', water: 'W', fell: 'F' }

/** The tools over the bed: which one is in hand, what it sows, what it last did, and undo. */
export function ToolPalette() {
  const tool = useToolStore((s) => s.tool)
  const setTool = useToolStore((s) => s.setTool)
  const said = useToolStore((s) => s.said)
  const shared = useSimStore((s) => s.ecosystem !== null)
  const setEcosystem = useSimStore((s) => s.setEcosystem)
  const undoable = useSimStore((s) => s.undoable)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
      const el = e.target instanceof HTMLElement ? e.target : document.body
      if (targetKind({ tagName: el.tagName, type: (el as HTMLInputElement).type, isContentEditable: el.isContentEditable, role: el.getAttribute('role') }) === 'typing') return
      const what = toolKey(e.key)
      if (what === 'undo') undoLast()
      else if (what) useToolStore.getState().setTool(what)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const apart = tool !== 'look' && !shared
  const day = undoable && dayOf(undoable.step)
  return (
    <>
      <div className="tools">
        <div className="tool-strip" role="group" aria-label={t.palette}>
          {TOOL_IDS.map((id) => (
            <button key={id} type="button" className={`tool ${id === tool ? 'active' : ''}`} aria-pressed={id === tool} data-lesson={`tool-${id}`} aria-keyshortcuts={KEY[id]} title={`${t.tool[id].title} (${KEY[id]})`} onClick={() => setTool(id)}>
              <span aria-hidden>{ICON[id]}</span>
              <span className="tool-name">{t.tool[id].name}</span>
            </button>
          ))}
          <button
            type="button"
            className="tool tool-undo"
            data-lesson="tool-undo"
            aria-keyshortcuts="U"
            disabled={!undoable}
            title={undoable ? `${t.undoTitle[undoable.kind](day!)} (U)` : t.undoTitle.none}
            onClick={undoLast}
          >
            <span aria-hidden>↶</span>
            <span className="tool-name">{t.undo}</span>
            {undoable && <span className="tool-day">{t.toDay(day!)}</span>}
          </button>
        </div>
        <div className="tool-side">
          {apart && (
            <div className="tool-box">
              <p>{t.apart}</p>
              <button type="button" className="btn" onClick={() => setEcosystem(true)}>
                {t.share}
              </button>
            </div>
          )}
          {tool === 'plant' && shared && <SpeciesPicker />}
          <p className="tool-said" role="status">
            {/* a new element each time, so that the same words twice are read out twice */}
            {said.text ? <span key={said.n}>{said.text}</span> : tool !== 'look' && shared ? t.hint[tool] : ''}
          </p>
        </div>
      </div>
      <ToolCard />
    </>
  )
}

function SpeciesPicker() {
  const picked = useToolStore((s) => s.species)
  const setSpecies = useToolStore((s) => s.setSpecies)
  const species = useSimStore((s) => sownSpecies(picked, s.species))
  return (
    <div className="tool-box tool-species" role="group" aria-label={t.sows}>
      {SPECIES_IDS.map((id) => (
        <button key={id} type="button" className={`tool ${id === species ? 'active' : ''}`} aria-pressed={id === species} aria-label={m.species[id]} title={m.species[id]} onClick={() => setSpecies(id)}>
          {SPECIES_EMOJI[id]}
        </button>
      ))}
    </div>
  )
}

/** How often the card reads the plant again while the pointer rests, ms. */
const SAMPLE_MS = 250

/** Beside the pointer: the plant under it, or what sowing there would come to. */
function ToolCard() {
  const aim = useToolStore((s) => s.aim)
  const tool = useToolStore((s) => s.tool)
  const picked = useToolStore((s) => s.species)
  const [, sample] = useState(0)
  const shown = aim !== null
  useEffect(() => {
    if (!shown) return
    const id = setInterval(() => sample((n) => n + 1), SAMPLE_MS)
    return () => clearInterval(id)
  }, [shown])
  const lines = aim && linesFor(aim, tool, picked)
  if (!aim || !lines) return null
  return (
    // (the status line and the bed list say the same to those who do not point)
    <div className="tool-card" aria-hidden style={{ left: `clamp(6px, ${aim.px + 16}px, 100% - 206px)`, top: `clamp(6px, ${aim.py - 76}px, 100% - 84px)` }}>
      <b>{lines[0]}</b>
      {lines.slice(1).map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  )
}

function linesFor({ spot, over }: Aim, tool: ToolId, picked: Parameters<typeof sownSpecies>[0]): string[] | null {
  const s = useSimStore.getState()
  if (tool === 'plant') {
    if (!spot || !s.ecosystem) return null
    const species = sownSpecies(picked, s.species)
    const problem = sowProblem(s.plot, spot.x, spot.z)
    const { roots, crown } = grownReach(species)
    return [m.species[species], problem ? t.problem[problem] : t.reach(roots.toFixed(1), crown.toFixed(1))]
  }
  const p = tool === 'water' ? undefined : s.plot.find((q) => q.id === over)
  if (!p || (tool === 'fell' && !s.ecosystem)) return null
  const { limiting } = plantFactors(p.id === s.focusId ? s : { ...s, ...focusFields(p), focusId: p.id })
  const held = p.phenology.stage === 'dead' ? t.card.dead : limiting === 'none' ? t.card.free : t.card.limit(m.plantPanel.limit[limiting])
  return [tool === 'fell' ? t.card.fell(m.explain.plant.name[p.species]) : m.species[p.species], t.card.age(p.age.toFixed(0), p.height.toFixed(2)), held]
}
