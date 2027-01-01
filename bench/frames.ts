/**
 * What a frame costs on this machine, for every view and quality tier, before and after the
 * rendering pipeline of `docs/design/rendering-pipeline.md`: `npm run dev`, then
 * `/bench/frames.html`. The tables it prints are Markdown, for that document.
 */
import type { LabHook } from '../src/labHookTypes'
import { QUALITY_TIERS, type QualityTier } from '../src/rendering/quality'
import type { SimMode } from '../src/stores/modeStore'
import type { FrameCost } from './framesProbe'

type Probe = typeof import('./framesProbe')
interface View {
  name: string
  mode: SimMode
  scale: string
  /** On top of the plain view, once it is open. */
  prepare?: (probe: Probe, lab: LabHook) => void | Promise<void>
}

const plain = (mode: SimMode, scales: string[]): View[] => scales.map((scale) => ({ name: `${mode}/${scale}`, mode, scale }))

/** In this order: the heavy variants come last in their mode, because they change its state. */
const VIEWS: View[] = [
  ...plain('plant', ['macro', 'garden', 'architecture', 'leaf', 'cellular', 'roots']),
  { name: 'plant/garden, 32 plants', mode: 'plant', scale: 'garden', prepare: (p) => p.fillGarden(32) },
  ...plain('gem', ['formation', 'crystal', 'cut', 'lattice']),
  { name: 'gem/cut, ruby', mode: 'gem', scale: 'cut', prepare: (p, lab) => (p.setGem('ruby'), lab.run(30)) },
  ...plain('parasite', ['environment', 'field', 'tissue', 'slice', 'cell', 'organelle', 'sandbox']),
  { name: 'parasite/slice, 200 cysts', mode: 'parasite', scale: 'slice', prepare: (p) => p.stressCysts(200) },
]

const VARIANTS = [
  { name: 'before', query: 'depth=log&post=off&msaa=canvas' },
  { name: 'after', query: '' },
]
/** Questions about one choice, asked at `high` of a few views only. */
const CHOICES = [
  // (`ultra` has them; the other tiers only with this switch)
  { name: 'plants receive shadows', query: 'shadows=plants', views: ['plant/macro', 'plant/garden', 'plant/architecture', 'plant/garden, 32 plants'] },
  // the canvas's own multisampled buffer as well as the post pass's (roots have no pass, so there it is that one or ours)
  { name: 'the canvas is multisampled too', query: 'msaa=canvas', views: ['plant/garden', 'plant/architecture', 'plant/roots', 'gem/formation'] },
]

/** Days of growth before anything is timed, and seconds a mode's own simulation gets once it is open. */
const GROWN = 60
const STARTED = 20

const params = new URLSearchParams(location.search)
const budget = Number(params.get('budget') ?? 600)
const wanted = params.get('views')?.split(',')
const [width, height] = (params.get('size') ?? '1500x900').split('x').map(Number) as [number, number]
const views = VIEWS.filter((v) => !wanted || wanted.includes(v.name.split(',')[0]!))

const out = document.getElementById('out')!
const lines: string[] = []
const print = (line = '') => {
  lines.push(line)
  out.textContent = lines.join('\n')
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type AppWindow = Window & { __lab?: LabHook; eval: typeof eval }

/** Open the app in the frame and import the probe from inside it. */
async function open(query: string): Promise<{ lab: LabHook; probe: Probe }> {
  const frame = document.getElementById('app') as HTMLIFrameElement
  frame.width = String(width)
  frame.height = String(height)
  await new Promise((resolve) => {
    frame.onload = resolve
    frame.src = `/?e2e=1&fresh&worker=off&lod=high&quality=high&${query}`
  })
  const app = frame.contentWindow as AppWindow
  while (!app.__lab?.renderer() || app.__lab.frames() === 0) await pause(100)
  const probe = (await app.eval("import('/bench/framesProbe.ts')")) as Probe
  app.__lab.run(GROWN)
  return { lab: app.__lab, probe }
}

/** The scene has settled: the loop is asleep and no frame has come for a while. */
async function settle(lab: LabHook): Promise<void> {
  for (let quiet = 0, last = -1; quiet < 3; ) {
    await pause(250)
    quiet = lab.idle() && lab.frames() === last ? quiet + 1 : 0
    last = lab.frames()
  }
}

const cost = (c: FrameCost | undefined) => (c ? (c.gpu ?? c.total).toFixed(2) : '')

async function main() {
  const results = new Map<string, FrameCost>()
  const key = (view: string, tier: QualityTier, variant: string) => `${view}|${tier}|${variant}`
  const sizes = new Map<QualityTier, string>()
  let machine: ReturnType<Probe['machine']> | null = null

  const time = async (variant: string, query: string, only: View[], tiers: readonly QualityTier[]) => {
    if (only.length === 0) return
    const { lab, probe } = await open(query)
    machine ??= probe.machine()
    let mode: SimMode = 'plant'
    for (const view of only) {
      for (const tier of tiers) {
        probe.show(view.mode, view.scale, tier)
        if (tier === tiers[0]) {
          if (view.mode !== mode) {
            await pause(1500) // its chunk
            lab.run(STARTED)
            mode = view.mode
          }
          await view.prepare?.(probe, lab)
        }
        await settle(lab)
        results.set(key(view.name, tier, variant), await probe.measure(budget))
        sizes.set(tier, probe.buffer())
        out.textContent = `${lines.join('\n')}\n${variant}: ${view.name}, ${tier}`
      }
    }
  }

  for (const { name, query } of VARIANTS) await time(name, query, views, QUALITY_TIERS)
  for (const { name, query, views: only } of CHOICES) await time(name, query, views.filter((v) => only.includes(v.name)), ['high'])

  const { gpu, size, timer } = machine!
  print(`GPU: ${gpu}`)
  print(`Browser: ${navigator.userAgent}`)
  print(`View: ${size} CSS px; drawing buffer ${QUALITY_TIERS.map((t) => `${sizes.get(t)} (${t})`).join(', ')}`)
  print(timer ? 'ms of GPU time per frame (timer query, median)' : 'ms per frame from first call to last pixel (no timer query in this browser: JS and driver are in it), median')
  print()
  print(`| view | ${QUALITY_TIERS.map((t) => `${t} before | ${t} after`).join(' | ')} | calls | triangles |`)
  print(`| --- | ${QUALITY_TIERS.map(() => '-: | -:').join(' | ')} | -: | -: |`)
  for (const { name } of views) {
    const at = (tier: QualityTier, variant: string) => results.get(key(name, tier, variant))
    const high = at('high', 'after')!
    print(`| ${name} | ${QUALITY_TIERS.map((t) => `${cost(at(t, 'before'))} | ${cost(at(t, 'after'))}`).join(' | ')} | ${high.calls} | ${high.triangles.toLocaleString('en')} |`)
  }
  for (const choice of CHOICES) {
    const asked = views.filter((v) => choice.views.includes(v.name))
    if (asked.length === 0) continue
    print()
    print(`| at \`high\` | as it is | ${choice.name} |`)
    print('| --- | -: | -: |')
    for (const { name } of asked) print(`| ${name} | ${cost(results.get(key(name, 'high', 'after')))} | ${cost(results.get(key(name, 'high', choice.name)))} |`)
  }
  document.title = 'done: frame cost'
}

main().catch((err: unknown) => print(`failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`))
