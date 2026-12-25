import { describe, expect, it } from 'vitest'
import { ODOUR_CELLS, createOdourField, odourIndex } from '../../../simulation/parasite/behaviour/arena'
import { ODOUR_TEXTURE_BYTES, writeOdourTexture } from './fieldTexture'

/**
 * The odour layer's one piece of geometry, pinned.
 *
 * The field's row 0 is the **lowest** z. The plane it is drawn on is rotated
 * −π/2 about X, which maps the plane's local +Y — and so the texture's
 * increasing V — onto world −Z; with `flipY` off, data row 0 sits at V = 0, the
 * +Z end. So the field's first row has to be written into the texture's *last*
 * row, or every plume appears mirrored across the arena and a cat stands in
 * clean ground while its scent sits opposite.
 *
 * It is a one-line mistake to make and almost impossible to see in a screenshot
 * — the arena is dark and its two territories are roughly symmetric — so the
 * mapping is asserted here instead.
 */
describe('writeOdourTexture', () => {
  const alpha = (out: Uint8ClampedArray, row: number, col: number) => out[(row * ODOUR_CELLS + col) * 4 + 3]

  it('puts the lowest z in the texture’s last row, not its first', () => {
    const field = createOdourField()
    const out = new Uint8ClampedArray(ODOUR_TEXTURE_BYTES)
    // a mark at the arena's low-z edge, in the middle of x
    field[odourIndex({ x: 0, z: -19.5 })] = 4
    writeOdourTexture(field, out)

    const col = Math.floor(ODOUR_CELLS / 2)
    expect(alpha(out, ODOUR_CELLS - 1, col)).toBeGreaterThan(0)
    expect(alpha(out, 0, col)).toBe(0)
  })

  it('puts the highest z in the texture’s first row', () => {
    const field = createOdourField()
    const out = new Uint8ClampedArray(ODOUR_TEXTURE_BYTES)
    field[odourIndex({ x: 0, z: 19.5 })] = 4
    writeOdourTexture(field, out)

    const col = Math.floor(ODOUR_CELLS / 2)
    expect(alpha(out, 0, col)).toBeGreaterThan(0)
    expect(alpha(out, ODOUR_CELLS - 1, col)).toBe(0)
  })

  it('keeps x as it is: a mark on the low-x side stays there', () => {
    const field = createOdourField()
    const out = new Uint8ClampedArray(ODOUR_TEXTURE_BYTES)
    field[odourIndex({ x: -19.5, z: 0 })] = 4
    writeOdourTexture(field, out)

    const row = ODOUR_CELLS - 1 - Math.floor(ODOUR_CELLS / 2)
    expect(alpha(out, row, 0)).toBeGreaterThan(0)
    expect(alpha(out, row, ODOUR_CELLS - 1)).toBe(0)
  })

  it('leaves unmarked ground fully transparent', () => {
    const out = new Uint8ClampedArray(ODOUR_TEXTURE_BYTES).fill(255)
    writeOdourTexture(createOdourField(), out)
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(0)
  })
})
