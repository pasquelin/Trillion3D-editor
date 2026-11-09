import { type BLEND_MODES, type Renderer } from 'pixi.js'
import { isWebGL2 } from './shaderPrelude'

/**
 * Three blends Pixi does not ship, which the strokes write with: each makes a write one pass over
 * the surface, with nothing read back before or after it to recombine.
 */

/**
 * Source-atop: the colour laid, at the alpha each pixel already had — `src × dstα + dst × (1 − srcα)`
 * for the colour, the alpha kept. What every write on locked transparency is laid with.
 */
// `as`: registered under this name by `registerStrokeBlends`; Pixi's union does not name it.
export const KEEPING_ALPHA = 'source-atop' as BLEND_MODES

/**
 * Destination-in: what is there, cut to the alpha laid — `dst × srcα`, colour and alpha alike. What
 * cuts the clone stamp's copy to the stroke's coverage.
 */
// `as`: registered under this name by `registerStrokeBlends`; Pixi's union does not name it.
export const CUT_TO_SOURCE = 'destination-in' as BLEND_MODES

/**
 * Copy: what is laid replaces what is there — `src`, colour and alpha alike. What lays a region of
 * the surface back as the undo photographed it, without erasing it first.
 */
// `as`: registered under this name by `registerStrokeBlends`; Pixi's union does not name it.
export const REPLACING = 'copy' as BLEND_MODES

/** The part of Pixi's WebGL state a blend is added to: the table `setBlendMode` reads. */
type BlendTable = { blendModesMap: Record<string, number[]> }

/**
 * Adds the three blends to `renderer`'s WebGL state, and again after every lost context — Pixi
 * rebuilds that table then — and says whether it could. WebGL 2 only: Pixi's WebGPU pipelines key a
 * blend by a fixed list of ids, so an added name would share `normal`'s pipeline, and the strokes'
 * passes are GLSL ES 3.00 (`FRAGMENT_PRELUDE`), which WebGL 1 does not compile. The mount asks for
 * WebGL, and says so when it gets anything else.
 */
export function registerStrokeBlends(renderer: Renderer): boolean {
  if (!isWebGL2(renderer)) return false
  const add = (): void => {
    const { gl } = renderer
    // `as`: `blendModesMap` is protected — Pixi offers no public way to add a blend, and this is
    // the table its state system looks every blend up in.
    const table = (renderer.state as unknown as BlendTable).blendModesMap
    table[KEEPING_ALPHA] = [gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE]
    table[CUT_TO_SOURCE] = [gl.ZERO, gl.SRC_ALPHA]
    table[REPLACING] = [gl.ONE, gl.ZERO]
  }
  add()
  // After Pixi's own state system, which was registered first and rebuilds the table.
  renderer.runners.contextChange.add({ contextChange: add })
  return true
}
