import { defaultFilterVert, Filter, Sprite, Texture } from 'pixi.js'
import type { RasterSelection } from './canvasSelection'
import { FRAGMENT_PRELUDE, PIXEL_HERE } from './shaderPrelude'
import { textureOfPixels } from './surfaceFormat'
import { drawBound } from './unbind'

/**
 * A soft selection as the GPU reads it: a texture of its cells, white, each cell's share its
 * alpha — premultiplied, so every channel carries it — laid where the selection lies in the
 * document. What a write is faded by, and what a mask made from the selection is drawn with.
 */
export function selectionSprite(selection: RasterSelection): Sprite {
  const { bounds, width, height, alpha } = selection
  const resource = new Uint8Array(width * height * 4)
  // A cell's byte in all four channels at once: 0x01010101 spreads one byte over a word.
  const words = new Uint32Array(resource.buffer)
  for (let at = 0; at < alpha.length; at += 1) words[at] = alpha[at] * 0x01010101
  const sprite = new Sprite(
    textureOfPixels(resource, { width, height }, 'rgba8unorm', 'premultiplied-alpha'),
  )
  sprite.position.set(bounds.x, bounds.y)
  sprite.scale.set(bounds.width / width, bounds.height / height)
  return sprite
}

/** The sprite and the texture it alone draws, let go together. */
export function dropSelectionSprite(sprite: Sprite): void {
  sprite.destroy({ texture: true, textureSource: true })
}

/**
 * What a write under a soft selection lands as: `before × (1 − m) + after × m`, m how much of the
 * pixel the selection takes — premultiplied, so colour and coverage fade alike, whatever the write
 * did: a brush laid, an eraser's `erase`, a blur's patch. `uTexture` is the region after the write;
 * `uBefore` the same region before it and `uCut` the selection laid over it, each in the corner of
 * a scratch texture `uBeforeSize` and `uCutSize` pixels big. The filter draws exactly the region
 * (no padding), so a fragment's place in it is `vTextureCoord` times the input's size, which
 * `PIXEL_HERE` declares — where it writes, less the region's corner.
 */
const SOFT_CUT = /* glsl */ `${FRAGMENT_PRELUDE}
${PIXEL_HERE}
uniform sampler2D uBefore;
uniform sampler2D uCut;
uniform vec2 uBeforeSize;
uniform vec2 uCutSize;

void main(void) {
  // From the region's corner, where the scratch textures hold it.
  vec2 at = vTextureCoord * uInputSize.xy;
  float share = texture(uCut, at / uCutSize).a;
  finalColor = mix(texture(uBefore, at / uBeforeSize), texture(uTexture, vTextureCoord), share);
}
`

/**
 * The soft cut's pass, and how it draws: aimed at a write's scratch textures — what was there,
 * and the selection laid over it —, its sizes written in place, then let go of them once drawn
 * (`drawBound`).
 */
export type SoftCutPass = {
  filter: Filter
  drawCut: (before: Texture, cut: Texture, draw: () => void) => void
}

export function createSoftCut(): SoftCutPass {
  // Written in place as the scratch grows: the group holds these very arrays.
  const sizes = { uBeforeSize: new Float32Array(2), uCutSize: new Float32Array(2) }
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: SOFT_CUT },
    resources: {
      uBefore: Texture.WHITE.source,
      uCut: Texture.WHITE.source,
      softUniforms: {
        uBeforeSize: { value: sizes.uBeforeSize, type: 'vec2<f32>' },
        uCutSize: { value: sizes.uCutSize, type: 'vec2<f32>' },
      },
    },
  })
  const drawCut = (before: Texture, cut: Texture, draw: () => void): void => {
    sizes.uBeforeSize.set([before.width, before.height])
    sizes.uCutSize.set([cut.width, cut.height])
    drawBound(filter, { uBefore: before, uCut: cut }, draw)
  }
  return { filter, drawCut }
}
