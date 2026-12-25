import { useEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { describeRenderer } from '../../rendering'
import type { GemAppearance } from '../../simulation/GemOptics'
import type { GemstoneDef } from '../../simulation/GemstonePresets'
import { CUT_SCATTER, SILK_SCATTER, addStar, type StarInputs } from './asterism'
import type { GemNodeMaterial } from './tsl/gemNodeMaterial'

/** What is being drawn; the hook rebuilds the material when one of these changes, so keep them stable. */
export interface GemMaterialOptions {
  /** Instanced crystals: each instance's c-axis (vec3), for the node material's pleochroism. */
  axes?: THREE.InstancedBufferAttribute | undefined
  /** A cut stone (its own smooth or flat normals, no vertex colours), with its star's inputs. */
  star?: StarInputs | undefined
}

export interface GemMaterial {
  material: THREE.MeshPhysicalMaterial
  /** true once the TSL material is drawing (WebGPURenderer, chunk loaded). */
  isNode: boolean
  /**
   * Push the current appearance in. `worldPerMm` converts the Beer–Lambert
   * distance into scene units, `thickness` is the light path through the
   * specimen (≈ its radius; GemstoneDef.look.absorptionMm is tuned to that) in the units
   * three expects: the mesh's local units, since three multiplies it by the model matrix scale. Allocation-free; call every frame.
   */
  update(a: GemAppearance, frost: number, worldPerMm: number, thickness: number): void
  /**
   * A cut stone's own inputs, after `update`. `tint` is the pleochroic colour for the way the
   * camera looks at the c-axis: the classic material shows the whole stone in it, the node
   * material works it out for every ray. `scale` and `offset` place the stone in its crystal, in
   * crystal radii, so the inclusions stay where they grew. `silk` (0–1) makes it translucent.
   */
  updateCut(tint: string, scale: number, offset: readonly number[], silk: number): void
}

const tmp = new THREE.Color()
const WHITE = new THREE.Color('#ffffff')

/** Shared by both backends: everything the plain physical properties can express. */
function applyPhysical(m: THREE.MeshPhysicalMaterial, a: GemAppearance, frost: number, worldPerMm: number, thickness: number, node: boolean) {
  m.ior = a.ior
  m.dispersion = a.dispersion
  m.thickness = thickness
  m.attenuationColor.set(a.body)
  m.attenuationDistance = Math.max(1e-3, a.attenuationMm * worldPerMm)
  m.specularIntensity = a.specularIntensity
  m.clearcoat = a.clearcoat
  m.envMapIntensity = a.envMapIntensity
  // mirrored for GLB export / the classic path; the node material overrides these with nodes
  m.roughness = a.roughness + 0.5 * frost
  if (!node) {
    m.transmission = 0.96 - 0.2 * frost
    m.clearcoatRoughness = 0.05 + 0.45 * frost
    // fluorescence + incandescence + a faint body glow, summed into one emissive colour
    m.emissive.set(a.body).multiplyScalar(0.14) // light scattered inside the stone
    m.emissive.add(tmp.set(a.fluorescenceColor).multiplyScalar(a.fluorescence * 0.3))
    m.emissive.add(tmp.set(a.incandescenceColor).multiplyScalar(a.incandescence))
    m.emissiveIntensity = 1
  }
}

/**
 * The gem's optical material. Classic `MeshPhysicalMaterial` (pleochroism via
 * the habit's vertex colours) on WebGL; on a node renderer the TSL material
 * (`tsl/gemNodeMaterial.ts`, dynamic import only) replaces it once loaded, and
 * the classic one stays if loading fails. Owned here — created per gemstone,
 * disposed on unmount (R3F does not dispose `<primitive>` objects).
 */
export function useGemMaterial(def: GemstoneDef, { axes, star }: GemMaterialOptions = {}): GemMaterial {
  const gl = useThree((s) => s.gl)
  const nodeRenderer = describeRenderer(gl) !== 'webgl'
  const classic = useMemo(() => {
    const m = new THREE.MeshPhysicalMaterial({
      vertexColors: !star,
      transmission: 0.96,
      flatShading: !star,
      clearcoatRoughness: 0.05,
    })
    m.name = `gem:${def.id}`
    if (star) addStar(m, star)
    return m
  }, [def, star])
  useEffect(() => () => classic.dispose(), [classic])

  const [node, setNode] = useState<GemNodeMaterial | null>(null)
  useEffect(() => {
    if (!nodeRenderer) return
    let alive = true
    let created: GemNodeMaterial | null = null
    import('./tsl/gemNodeMaterial')
      .then((m) => {
        if (!alive) return
        created = m.createGemNodeMaterial(def.look.inclusions.kind, { axes, star })
        created.material.name = `gem:${def.id}`
        setNode(created)
      })
      .catch((err) => console.warn('[Gem] TSL material unavailable — keeping the physical material', err))
    return () => {
      alive = false
      created?.dispose()
      setNode(null)
    }
  }, [nodeRenderer, def, axes, star])

  return useMemo<GemMaterial>(() => {
    if (node) {
      return {
        material: node.material as unknown as THREE.MeshPhysicalMaterial,
        isNode: true,
        update(a, frost, worldPerMm, thickness) {
          applyPhysical(node.material as unknown as THREE.MeshPhysicalMaterial, a, frost, worldPerMm, thickness, true)
          node.update(a, frost)
        },
        updateCut: (_tint, scale, offset, silk) => node.place(scale, offset, silk),
      }
    }
    return {
      material: classic,
      isNode: false,
      update(a, frost, worldPerMm, thickness) {
        applyPhysical(classic, a, frost, worldPerMm, thickness, false)
      },
      updateCut(tint, _scale, _offset, silk) {
        // as the node material mixes them: a light surface tint, the depth of colour from absorption
        classic.color.set(tint).lerp(WHITE, 0.45 * (1 - silk))
        classic.attenuationColor.set(tint)
        classic.emissive.add(tmp.set(tint).multiplyScalar(CUT_SCATTER - 0.14))
        classic.transmission -= SILK_SCATTER * silk
      },
    }
  }, [node, classic])
}
