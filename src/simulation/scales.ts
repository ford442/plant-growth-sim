/**
 * Plant view scales and the camera each one wants (pure data, no Three.js).
 *
 * One canvas serves every scale. `near` is the least the near plane may be: with a reversed depth
 * buffer it follows the camera out from there (`rendering/depthBuffer.ts`), so the cellular
 * view's tiny near plane does not cost the layers of the picture their separation.
 */
export type ViewScale = 'macro' | 'garden' | 'architecture' | 'leaf' | 'cellular' | 'roots'
export type GemViewScale = 'formation' | 'crystal' | 'cut' | 'lattice'
export type ParasiteViewScale = 'environment' | 'field' | 'tissue' | 'slice' | 'cell' | 'organelle' | 'sandbox'

export interface ScaleCamera {
  position: [number, number, number]
  target: [number, number, number]
  fov: number
  near: number
  far: number
  minDistance: number
  maxDistance: number
}

export const SCALE_CAMERA: Record<ViewScale, ScaleCamera> = {
  // the whole bed, metres across
  macro: { position: [0, 7.5, 13], target: [0, 0.6, 0], fov: 45, near: 0.1, far: 200, minDistance: 3, maxDistance: 40 },
  // the same bed on the block of soil it shares (12.8 m across, 2.4 m deep)
  garden: { position: [7.5, 7.5, 17], target: [0, -0.2, 0], fov: 45, near: 0.1, far: 200, minDistance: 3, maxDistance: 40 },
  // one plant, branches and leaves: PlantCameraRig keeps this direction and fits the distance and target to the plant
  architecture: { position: [0, 2.4, 7.2], target: [0, 0.6, 0], fov: 45, near: 0.01, far: 200, minDistance: 0.05, maxDistance: 30 },
  // a leaf cut across and its underside: LeafView refits the distance as the stem's section does
  leaf: { position: [0, 0, 6], target: [0, 0, 0], fov: 35, near: 0.001, far: 100, minDistance: 0.05, maxDistance: 25 },
  // a stem cross-section: CellularView refits the distance to the viewport; near must be tiny
  cellular: { position: [0, 0, 6], target: [0, 0, 0], fov: 35, near: 0.001, far: 100, minDistance: 0.05, maxDistance: 20 },
  // the root volume, face-on to the soil slice
  roots: { position: [0.6, 0.4, 7.2], target: [0, -0.7, 0], fov: 45, near: 0.05, far: 200, minDistance: 1.5, maxDistance: 30 },
}

export const GEM_SCALE_CAMERA: Record<GemViewScale, ScaleCamera> = {
  formation: { position: [0, 4, 8], target: [0, 0.6, 0], fov: 45, near: 0.05, far: 200, minDistance: 1.5, maxDistance: 30 },
  crystal: { position: [0, 3, 8], target: [0, 1.2, 0], fov: 45, near: 0.05, far: 200, minDistance: 1.5, maxDistance: 30 },
  // from further above than the crystal: a cut stone is looked at through its table
  cut: { position: [0, 4.7, 5.9], target: [0, 1.2, 0], fov: 45, near: 0.05, far: 200, minDistance: 1.5, maxDistance: 30 },
  lattice: { position: [0, 3, 8], target: [0, -0.2, 0], fov: 45, near: 0.001, far: 100, minDistance: 0.1, maxDistance: 30 },
}

/**
 * Where the orbit controls look in each parasite view. The camera itself is framed per view by
 * `ParasiteCameraRig` (position, near / far); every view is centred on the origin.
 */
export const PARASITE_VIEW_TARGET: Record<ParasiteViewScale, [number, number, number]> = {
  environment: [0, 0, 0],
  field: [0, 0, 0],
  tissue: [0, 0, 0],
  slice: [0, 0, 0],
  cell: [0, 0, 0],
  organelle: [0, 0, 0],
  sandbox: [0, 0, 0],
}
