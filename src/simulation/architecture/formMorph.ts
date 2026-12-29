/**
 * Smooth growth of a plant grown from its form: the `LSystemMorph` between two whole stages.
 *
 * Both stages are built, and their parts paired by name (`Segment.src`, `Leaf.src`). A part that is
 * there in both moves from one place to the other. A new one starts folded up at the end of the
 * segment it grows from, so `t = 0` is exactly the earlier stage and nothing ever comes loose.
 */
import { LEAF_STRIDE, MAX_ITERATIONS, type LSystemMorph, type MorphBuilder } from '../LSystemMorph'
import type { SpeciesForm } from './form'
import { growArchitecture } from './grow'

/** One stage, packed. */
function pose(form: SpeciesForm, seed: number, stage: number) {
  const { segments, leaves } = growArchitecture(form, seed, stage)
  return {
    segments,
    leaves,
    points: Float32Array.from(segments.flatMap((s) => [...s.start, ...s.end])),
    thickness: Float32Array.from(segments, (s) => s.thickness),
    endThickness: Float32Array.from(segments, (s) => s.endThickness),
    blades: Float32Array.from(leaves.flatMap((l) => [...l.position, ...l.direction, l.size])),
  }
}

const byName = (parts: readonly { src: number }[]) => new Map(parts.map((p, i) => [p.src, i]))

export function createFormMorphBuilder(form: SpeciesForm, seed: number): MorphBuilder {
  return {
    morph(iterations): LSystemMorph {
      const n = Math.max(0, Math.min(MAX_ITERATIONS, Math.floor(iterations)))
      const isStatic = n === MAX_ITERATIONS
      const a = pose(form, seed, n)
      const b = isStatic ? a : pose(form, seed, n + 1)
      const { segments, leaves } = b
      const points = new Float32Array(b.points.length)
      const thickness = new Float32Array(segments.length)
      const endThickness = new Float32Array(segments.length)
      const blades = new Float32Array(b.blades.length)
      const leafIsNew = new Uint8Array(leaves.length)

      const segmentWas = byName(a.segments)
      segments.forEach(({ src, parent, generation }, j) => {
        const i = segmentWas.get(src)
        if (i !== undefined) {
          points.set(a.points.subarray(i * 6, i * 6 + 6), j * 6)
          thickness[j] = a.thickness[i]
          endThickness[j] = a.endThickness[i]
        } else if (parent >= 0) {
          const end = points.slice(parent * 6 + 3, parent * 6 + 6)
          points.set(end, j * 6)
          points.set(end, j * 6 + 3)
          // the axis goes on as wide as it was there; a side shoot starts from nothing
          if (segments[parent].generation === generation) thickness[j] = endThickness[j] = endThickness[parent]
        }
      })

      const leafWas = byName(a.leaves)
      leaves.forEach(({ src, segment }, j) => {
        const i = leafWas.get(src)
        const o = j * LEAF_STRIDE
        if (i !== undefined) {
          blades.set(a.blades.subarray(i * LEAF_STRIDE, (i + 1) * LEAF_STRIDE), o)
        } else {
          blades.set(points.subarray(segment * 6 + 3, segment * 6 + 6), o)
          blades.set(b.blades.subarray(o + 3, o + 6), o + 3)
          leafIsNew[j] = 1
        }
      })

      return {
        iterations: n,
        isStatic,
        segmentCount: segments.length,
        segmentsFrom: points,
        segmentsTo: b.points,
        thicknessFrom: thickness,
        thicknessTo: b.thickness,
        endThicknessFrom: endThickness,
        endThicknessTo: b.endThickness,
        segmentParent: Int32Array.from(segments, (s) => s.parent),
        leafCount: leaves.length,
        leavesFrom: blades,
        leavesTo: b.blades,
        leafIsNew,
        leafKey: Uint32Array.from(leaves, (l) => l.src),
        leafSegment: Int32Array.from(leaves, (l) => l.segment),
      }
    },
  }
}
