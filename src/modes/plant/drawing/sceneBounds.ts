import * as THREE from 'three'

/**
 * Box around everything the open plant view draws above ground, scene units, at rest (no
 * wind sway). The view rewrites it every frame, next to re-posing its plants; the camera
 * rig frames it and the key light fits its shadow frustum to it. View state on the frame
 * path, so a plain object rather than a store. Empty while no plant view is up.
 */
export const plantSceneBounds = new THREE.Box3()
