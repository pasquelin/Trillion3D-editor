import { Geometry, Mesh, RenderTexture, Shader, Texture, type Renderer } from 'pixi.js'
import { sameSize, type Size } from '../core/geometry'
import { STYLE_FRAGMENTS, STYLE_PASSES, STYLE_VERTEX, type StylePassName } from './styleShaders'

/** A pass's numbers by uniform name — one, or the two or four of a vector — and what it reads. */
type PassInput = {
  uniforms: Readonly<Record<string, number | readonly number[]>>
  textures: Readonly<Record<string, Texture>>
}

type Uniform = { value: number | number[]; type: 'f32' | 'vec2<f32>' | 'vec4<f32>' }

const f32 = (value = 0): Uniform => ({ value, type: 'f32' })
const vec2 = (): Uniform => ({ value: [0, 0], type: 'vec2<f32>' })
const vec4 = (): Uniform => ({ value: [0, 0, 0, 0], type: 'vec4<f32>' })

/** The layer's source: its size, and a distance past every reach, for « no edge found ». */
const source = (): Record<string, Uniform> => ({ uSourceSize: vec2(), uFar: f32(1e5) })

/** A matte's cut, at full size or at half: the same numbers. */
const cut = (): Record<string, Uniform> => ({
  ...source(),
  uDilate: f32(),
  uInverse: f32(),
  uSeeded: f32(),
})

/**
 * Every uniform each pass reads, at rest, the target's size among them — Pixi builds a pass's group
 * from these, and a pass is reset to them before each run, so a value one layer set never reaches
 * the next.
 */
const UNIFORMS: Record<StylePassName, () => Record<string, Uniform>> = {
  seed: source,
  jump: () => ({ ...source(), uStep: f32(1) }),
  matte: cut,
  matteHalf: cut,
  half: () => ({ uLevelSize: vec2() }),
  blur: () => ({ uLevelSize: vec2(), uAxis: vec2(), uSigma: f32(1), uRadius: f32() }),
  composite: () => ({
    ...source(),
    uMargin: vec2(),
    uFill: f32(1),
    uSeeded: f32(),
    uDrop: vec4(),
    uDropOffset: vec2(),
    uDropScale: vec2(),
    uOuterGlow: vec4(),
    uOuterGlowScale: vec2(),
    uInnerShadow: vec4(),
    uInnerShadowOffset: vec2(),
    uInnerShadowScale: vec2(),
    uInnerGlow: vec4(),
    uInnerGlowCentre: f32(),
    uInnerGlowScale: vec2(),
    uStroke: vec4(),
    uStrokeBand: vec2(),
    uOverlay: vec4(),
    uOverlayBlend: f32(),
  }),
}

/**
 * The textures each pass reads, every one bound at every run — to the white texture when the run
 * names none: a pass keeps the last source it was handed, and one freed since would be read.
 */
const CUT = ['uSource', 'uSeeds']

const TEXTURES: Record<StylePassName, readonly string[]> = {
  seed: ['uSource'],
  jump: CUT,
  matte: CUT,
  matteHalf: CUT,
  half: ['uLevel'],
  blur: ['uLevel'],
  composite: [...CUT, 'uDropMatte', 'uOuterGlowMatte', 'uInnerShadowMatte', 'uInnerGlowMatte'],
}

/** Each pass's uniforms at rest, worked out once: a pass is reset to them at every run. */
const REST = new Map(
  STYLE_PASSES.map(name => [
    name,
    Object.entries(UNIFORMS[name]()).map(([key, uniform]): [string, Uniform['value']] => [
      key,
      uniform.value,
    ]),
  ]),
)

/** How many spare textures are kept between two drawings, the oldest first to go. */
const SPARES = 6

/** The quad every pass is drawn over, the unit square its mesh is scaled to the target by. */
const QUAD = { aPosition: [0, 0, 1, 0, 1, 1, 0, 1], indexBuffer: [0, 1, 2, 0, 2, 3] }

/**
 * Why `shader`'s program does not compile and link on `renderer`'s GPU, or null when it does.
 * Pixi only logs a program that fails, and draws nothing with it: a styled layer would vanish,
 * on screen and in its save. Null with nothing to ask, a renderer with no WebGL context.
 */
function failureOf(renderer: Renderer, shader: Shader): string | null {
  const program = shader.glProgram
  if (!('gl' in renderer) || !program?.vertex || !program.fragment) return null
  const { gl } = renderer
  const vertex = gl.createShader(gl.VERTEX_SHADER)
  const fragment = gl.createShader(gl.FRAGMENT_SHADER)
  const linked = gl.createProgram()
  if (!vertex || !fragment || !linked) return 'no shader could be made'
  gl.shaderSource(vertex, program.vertex)
  gl.shaderSource(fragment, program.fragment)
  gl.compileShader(vertex)
  gl.compileShader(fragment)
  gl.attachShader(linked, vertex)
  gl.attachShader(linked, fragment)
  gl.linkProgram(linked)
  const sound = gl.getProgramParameter(linked, gl.LINK_STATUS) === true
  const said = sound
    ? null
    : (
        gl.getShaderInfoLog(fragment) ||
        gl.getShaderInfoLog(vertex) ||
        gl.getProgramInfoLog(linked) ||
        'it did not link'
      ).trim()
  gl.deleteProgram(linked)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  return said
}

/**
 * The GPU passes layer styles are drawn through, one renderer's: each a mesh over a unit quad with
 * its own shader, built at its first use, every one probed before any is drawn (`failure`), and the
 * spare textures a drawing borrows kept for the next.
 *
 * A mesh rather than a filter: a filter draws its node into a texture of Pixi's pool first, rounded
 * up to a power of two — a 4128-pixel source then borrows and keeps an 8192² texture, 256 MiB — and
 * reads it back. A mesh writes its target directly, its fragment the target's pixels one by one
 * (`styleShaders.ts`).
 */
export class StylePasses {
  private readonly built = new Map<
    StylePassName,
    { mesh: Mesh<Geometry, Shader>; shader: Shader }
  >()
  private geometry: Geometry | null = null
  private readonly spare: RenderTexture[] = []
  private probed: { failure: string | null } | null = null

  constructor(private readonly renderer: Renderer) {}

  /** Why the passes cannot draw here — the first that fails, in its compiler's words — or null. */
  failure(): string | null {
    if (!this.probed) {
      const failed = STYLE_PASSES.map(name => {
        const said = failureOf(this.renderer, this.pass(name).shader)
        return said && `${name}: ${said}`
      }).find(said => said !== null)
      this.probed = { failure: failed ?? null }
    }
    return this.probed.failure
  }

  /** Draws pass `name` into `target`, cleared first, from `input` laid over the pass at rest. */
  run(name: StylePassName, target: RenderTexture, input: PassInput): void {
    const { mesh, shader } = this.pass(name)
    const { resources } = shader
    const at = resources.styleUniforms?.uniforms
    if (at) {
      for (const [key, value] of REST.get(name) ?? []) at[key] = value
      for (const [key, value] of Object.entries(input.uniforms)) at[key] = value
      at.uInputSize = [target.width, target.height, 1 / target.width, 1 / target.height]
    }
    for (const key of TEXTURES[name]) resources[key] = (input.textures[key] ?? Texture.WHITE).source
    mesh.scale.set(target.width, target.height)
    this.renderer.render({ container: mesh, target, clear: true })
    // Let go of what it read: a look's textures go with their layer, and still bound here they
    // would be destroyed under the shader.
    for (const key of TEXTURES[name]) resources[key] = Texture.WHITE.source
  }

  /** A texture of `size` to write into, until it is handed back. */
  borrow(size: Size): RenderTexture {
    const at = this.spare.findIndex(one => sameSize(one, size))
    const [kept] = at < 0 ? [] : this.spare.splice(at, 1)
    return kept ?? RenderTexture.create({ width: size.width, height: size.height, resolution: 1 })
  }

  /** A borrowed texture back, kept for the next drawing — the oldest let go past a few. */
  giveBack(texture: RenderTexture): void {
    this.spare.push(texture)
    if (this.spare.length > SPARES) this.spare.shift()?.destroy(true)
  }

  /** Lets go of the spare textures: no look is held, and none may be drawn for a long while. */
  release(): void {
    for (const texture of this.spare) texture.destroy(true)
    this.spare.length = 0
  }

  dispose(): void {
    for (const { mesh, shader } of this.built.values()) {
      shader.destroy()
      mesh.destroy()
    }
    this.built.clear()
    this.geometry?.destroy()
    this.geometry = null
    this.release()
  }

  private pass(name: StylePassName): { mesh: Mesh<Geometry, Shader>; shader: Shader } {
    const held = this.built.get(name)
    if (held) return held
    const textures = Object.fromEntries(TEXTURES[name].map(key => [key, Texture.WHITE.source]))
    const shader = Shader.from({
      gl: { vertex: STYLE_VERTEX, fragment: STYLE_FRAGMENTS[name] },
      resources: { styleUniforms: { ...UNIFORMS[name](), uInputSize: vec4() }, ...textures },
    })
    const geometry = (this.geometry ??= new Geometry({
      attributes: { aPosition: QUAD.aPosition },
      indexBuffer: QUAD.indexBuffer,
    }))
    const pass = { mesh: new Mesh({ geometry, shader }), shader }
    this.built.set(name, pass)
    return pass
  }
}
