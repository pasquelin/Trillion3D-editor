import { defaultFilterVert, Filter } from 'pixi.js'
import { FRAGMENT_PRELUDE } from './shaderPrelude'

/**
 * Every pixel a move's dabs touch at all, made whole: where the clone stamp reads its source again
 * (`CanvasStrokes.takeCopy`). Weighed by the dabs' own edge, the copy laid at a soft edge would be
 * faded twice — once there, once by the coverage it is cut to.
 */
const WHOLE = /* glsl */ `${FRAGMENT_PRELUDE}
void main(void) {
  finalColor = vec4(texture(uTexture, vTextureCoord).a > 0.0 ? 1.0 : 0.0);
}
`

/** The pass making what it draws whole (`WHOLE`): one an engine, hung on its footprint. */
export const footprinting = (): Filter =>
  Filter.from({ gl: { vertex: defaultFilterVert, fragment: WHOLE } })
