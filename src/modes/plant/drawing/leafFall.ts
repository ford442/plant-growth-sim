import { hash01 } from '../../../simulation/LSystem'
import { hasFallen, leafTurn, writeLeafPigment, type SeasonLook } from './leafAppearance'
import { LEAF_DRAWS } from './leafDraws'
import { writeLeafMatrix } from './leafMatrix'

/**
 * Leaves on their way down, and the litter they make (view layer, no three.js).
 *
 * The simulation only says what fraction of a plant's leaves has fallen; the plant's own draw
 * buffer drops them (`PlantLayers`). This is what happens to them next: each leaf that lets go
 * is picked up here where it hung, tumbles for a few seconds, and lies on the ground until it
 * has rotted. One buffer per plant, instance `i` for life: falling, then lying, then reused.
 *
 * Falling runs on the frame's time (0 while paused) and litter ages in simulated days, so a year
 * at any speed shows the same leaves. Chance comes from counters, as everywhere on the plant path.
 */

/** Leaves one plant can have in the air and on the ground. */
export const FALL_CAPACITY = 320
/** Most that let go in one frame: a gust, not an avalanche, after a hitch or a jump. */
const RELEASE_PER_FRAME = 24
/** A jump in the fallen fraction bigger than this did not happen on screen (a load, the timeline): lay the litter down at once. */
const JUMP = 0.12
/** Simulated days litter takes to rot away. */
export const LITTER_DAYS = 130

/** Everything about the plant a falling leaf needs. */
export interface LeafSource {
  leafCount: number
  /** Instance matrices of its leaves, plant units. */
  matrices: ArrayLike<number>
  /** `LEAF_DRAWS` per leaf. */
  draws: Float32Array
  /** The plant's world matrix (column-major). */
  world: ArrayLike<number>
}

export interface Air {
  /** Wind, m/s. */
  wind: number
  /** The way it blows, a unit vector on the ground. */
  windX: number
  windZ: number
}

const GONE = 0
const FALLING = 1
const LYING = 2

export class LeafFall {
  /** Column-major instance matrices, and linear rgb per instance. */
  readonly matrices = new Float32Array(FALL_CAPACITY * 16)
  readonly colors = new Float32Array(FALL_CAPACITY * 3)
  /** Instances in use: draw the first `count`. */
  count = 0
  falling = 0

  private readonly state = new Uint8Array(FALL_CAPACITY)
  /** Position, and the point it circles down around. */
  private readonly pos = new Float32Array(FALL_CAPACITY * 3)
  private readonly size = new Float32Array(FALL_CAPACITY)
  private readonly phase = new Float32Array(FALL_CAPACITY)
  /** Seconds in the air, or the simulated day it landed. */
  private readonly clock = new Float64Array(FALL_CAPACITY)
  private next = 0
  private serial = 0
  /** Fallen fraction every leaf has been checked up to, and the one the pass under way is checking for. */
  private shed = NaN
  private target = 0
  /** Fallen fraction at the last look: a jump is judged from here, not from how far the passes have got. */
  private seen = NaN
  private cursor = 0
  private readonly pigment = new Float32Array(4)

  /** Forget everything (another plant, or a new run). */
  clear(): void {
    this.state.fill(GONE)
    this.matrices.fill(0)
    this.count = this.falling = this.next = 0
    this.shed = this.seen = NaN
    this.cursor = 0
  }

  /** One frame of `dt` seconds on simulated day `day`. Returns whether the buffers changed. */
  update(dt: number, day: number, source: LeafSource, look: SeasonLook, air: Air): boolean {
    let changed = false
    const before = this.shed
    const { shed } = look
    const first = Number.isNaN(before)
    const jumped = first || shed < this.seen || shed - this.seen > JUMP
    this.seen = shed
    if (jumped) {
      // first look, a new spring (litter stays and rots), or a jump
      if (first || shed > before) changed = this.lay(source, look, first ? 0 : before, day)
      this.shed = shed
      this.cursor = 0
    } else if (shed > before && dt > 0) {
      changed = this.release(source, look, before)
    }
    if (dt > 0 && this.falling > 0) {
      this.fall(dt, day, air)
      changed = true
    }
    return this.rot(day) || changed
  }

  /** Let go of the leaves whose turn came since `before`, a few a frame: a pass may take several, all to one target. */
  private release(source: LeafSource, look: SeasonLook, before: number): boolean {
    let released = 0
    let j = this.cursor
    if (j === 0) this.target = look.shed
    const { target } = this
    for (; j < source.leafCount && released < RELEASE_PER_FRAME; j++) {
      const order = source.draws[j * LEAF_DRAWS]
      if (hasFallen(order, before) || !hasFallen(order, target)) continue
      // a big plant drops more than the buffer holds: thin them out evenly
      if (hash01(j * 7 + 3) * source.leafCount > FALL_CAPACITY * 1.2) continue
      if (this.take(source, look, j)) released++
    }
    if (j >= source.leafCount) {
      this.cursor = 0
      this.shed = target
    } else this.cursor = j
    return released > 0
  }

  /** Pick leaf `j` up where it hangs. */
  private take(source: LeafSource, look: SeasonLook, j: number): boolean {
    const m = source.matrices
    const w = source.world
    const o = j * 16
    const scale = Math.hypot(w[0], w[1], w[2])
    const size = Math.hypot(m[o + 4], m[o + 5], m[o + 6]) * scale
    if (!(size > 1e-6)) return false
    const i = this.slot()
    for (let k = 0; k < 3; k++) this.pos[i * 3 + k] = w[k] * m[o + 12] + w[4 + k] * m[o + 13] + w[8 + k] * m[o + 14] + w[12 + k]
    this.size[i] = size
    this.phase[i] = hash01(this.serial) * 2 * Math.PI
    this.clock[i] = 0
    this.state[i] = FALLING
    this.falling++
    this.color(i, source, look, j)
    return true
  }

  private color(i: number, source: LeafSource, look: SeasonLook, j: number): void {
    const d = j * LEAF_DRAWS
    // a leaf that let go had turned
    const turn = Math.max(0.75, leafTurn(source.draws[d], look.senescence))
    writeLeafPigment(this.pigment, 0, look, turn, 1, source.draws[d + 1], source.draws[d + 2])
    for (let k = 0; k < 3; k++) this.colors[i * 3 + k] = this.pigment[k]
  }

  /** The next instance: the oldest one is the first to be reused. */
  private slot(): number {
    const i = this.next
    this.next = (i + 1) % FALL_CAPACITY
    this.serial++
    if (this.state[i] === FALLING) this.falling--
    if (this.count < FALL_CAPACITY) this.count = Math.max(this.count, i + 1)
    return i
  }

  private fall(dt: number, day: number, air: Air): void {
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== FALLING) continue
      const p = i * 3
      const size = this.size[i]
      const t = (this.clock[i] += dt)
      const phase = this.phase[i]
      // a leaf falls slowly and by its size: a couple of seconds from a seedling, several from a tree
      const drop = (0.16 + 1.1 * Math.sqrt(size)) * (0.7 + 0.3 * Math.sin(3.1 * t + phase)) * Math.min(1, 0.3 + 2 * t)
      this.pos[p + 1] -= drop * dt
      const swing = 1.4 * size * Math.cos(2.3 * t + phase)
      const drift = 0.05 * Math.min(air.wind, 8) * Math.sqrt(size)
      this.pos[p] += (Math.cos(phase) * swing + air.windX * drift) * dt
      this.pos[p + 2] += (Math.sin(phase) * swing + air.windZ * drift) * dt
      if (this.pos[p + 1] <= 0) {
        this.land(i, day)
        continue
      }
      // tumbling: the blade swings about the way it is going
      const a = phase + 2.6 * t
      const b = 0.9 * Math.sin(2.3 * t + phase)
      writeLeafMatrix(this.matrices, i * 16, this.pos[p], this.pos[p + 1], this.pos[p + 2], Math.cos(a), b, Math.sin(a), size, 0.3 * Math.sin(4 * t), 1, 0.3 * Math.cos(3.3 * t))
    }
  }

  private land(i: number, day: number): void {
    if (this.state[i] === FALLING) this.falling--
    this.state[i] = LYING
    this.clock[i] = day
    this.pos[i * 3 + 1] = 0
    this.flat(i, 1)
  }

  /** Flat on the ground at `scale` of its size, each a hair higher than the last so they do not flicker. */
  private flat(i: number, scale: number): void {
    const a = this.phase[i] * 7
    const p = i * 3
    const size = this.size[i] * scale
    writeLeafMatrix(this.matrices, i * 16, this.pos[p], 0.004 + 0.02 * size + 0.00002 * i, this.pos[p + 2], Math.cos(a), 0.06 * Math.sin(a * 3), Math.sin(a), size, 0.1 * Math.cos(a), 1, 0.1 * Math.sin(a))
  }

  /** The leaves that fell between `before` and now while nobody was watching: straight onto the ground. */
  private lay(source: LeafSource, look: SeasonLook, before: number, day: number): boolean {
    if (!(look.shed > before)) return false
    const w = source.world
    const m = source.matrices
    let laid = 0
    for (let j = 0; j < source.leafCount && laid < FALL_CAPACITY * 0.8; j++) {
      const order = source.draws[j * LEAF_DRAWS]
      if (hasFallen(order, before) || !hasFallen(order, look.shed)) continue
      if (j < this.cursor && hasFallen(order, this.target)) continue // the pass this cuts short let it go already
      if (hash01(j * 7 + 3) * source.leafCount > FALL_CAPACITY * 0.9) continue
      if (!this.take(source, look, j)) continue
      laid++
      const i = (this.next + FALL_CAPACITY - 1) % FALL_CAPACITY
      // scattered about the foot of the plant rather than plumb under the twig
      const height = w[5] * m[j * 16 + 13]
      const reach = (0.15 + 0.35 * hash01(this.serial * 3 + 1)) * height
      this.pos[i * 3] += Math.cos(this.phase[i]) * reach
      this.pos[i * 3 + 2] += Math.sin(this.phase[i]) * reach
      this.land(i, day - hash01(this.serial * 3 + 2) * LITTER_DAYS * 0.4)
    }
    return laid > 0
  }

  private rotDay = NaN

  /** Litter browns away: it shrinks into the ground over {@link LITTER_DAYS}. */
  private rot(day: number): boolean {
    if (Math.abs(day - this.rotDay) < 0.5) return false
    this.rotDay = day
    let changed = false
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== LYING) continue
      const age = (day - this.clock[i]) / LITTER_DAYS
      if (age >= 0 && age < 0.35) continue
      changed = true
      if (age < 0 || age >= 1) {
        this.state[i] = GONE
        this.matrices.fill(0, i * 16, i * 16 + 16)
      } else {
        const k = 1 - (age - 0.35) / 0.65
        this.flat(i, 0.35 + 0.65 * k)
        for (let c = 0; c < 3; c++) this.colors[i * 3 + c] *= 0.996
      }
    }
    return changed
  }
}
