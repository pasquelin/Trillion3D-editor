import { Geometry, Mesh, RenderTexture, Shader, Texture, type Renderer } from 'pixi.js'
import { sameSize, type Size } from '../core/geometry'
import { BYTES, formatOf, textureIn, type SurfaceFormat } from './surfaceFormat'

/**
 * What runs the canvas's own GPU passes on one renderer — the layer styles' (`stylePasses.ts`) and
 * the Filter menu's (`filterPasses.ts`): each pass a mesh over a unit quad with its own shader,
 * built at its first use and probed before it draws (`failureOf`), and the textures the runs write
 * into kept for the next (`borrow`, `giveBack`).
 *
 * A mesh rather than a filter: a filter draws its node into a texture of Pixi's pool first, rounded
 * up to a power of two — a 4128-pixel source then borrows and keeps an 8192² texture, 256 MiB — and
 * fills it before its fragment runs. A mesh writes its target directly, its fragment the target's
 * pixels one by one.
 */

/** A uniform as Pixi declares one: a number, or the two to four of a vector. */
export type Uniform = {
  value: number | number[]
  type: 'f32' | 'vec2<f32>' | 'vec3<f32>' | 'vec4<f32>'
}

export const f32 = (value = 0): Uniform => ({ value, type: 'f32' })
export const vec2 = (): Uniform => ({ value: [0, 0], type: 'vec2<f32>' })
export const vec3 = (): Uniform => ({ value: [0, 0, 0], type: 'vec3<f32>' })
export const vec4 = (): Uniform => ({ value: [0, 0, 0, 0], type: 'vec4<f32>' })

/**
 * One pass: its fragment, every uniform it reads at rest — but the target's size, `uInputSize`,
 * which every run sets — and the textures it samples. A pass is reset to its rest at every run, so
 * a value one run set never reaches the next.
 */
export type MeshPass = {
  fragment: string
  uniforms: Readonly<Record<string, Uniform>>
  textures: readonly string[]
}

/**
 * A run's numbers by uniform name — one, or the two to four of a vector — and what it reads. The
 * size of what it reads as `uSource` is the run's own (`uSourceSize`), as the target's is.
 */
type PassInput = {
  uniforms?: Readonly<Record<string, number | readonly number[]>>
  textures: Readonly<Record<string, Texture>>
}

/**
 * Every pass's vertex: the unit quad its mesh is scaled to the target by, placed as Pixi places a
 * mesh (its globals and its own transform), and where in the quad each fragment lies — which,
 * times `uInputSize`, is the target's pixel it writes.
 */
const MESH_VERTEX = /* glsl */ `in vec2 aPosition;
out vec2 vTextureCoord;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main(void) {
  mat3 placed = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((placed * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vTextureCoord = aPosition;
}
`

/** The quad every pass is drawn over, the unit square its mesh is scaled to the target by. */
const QUAD = { aPosition: [0, 0, 1, 0, 1, 1, 0, 1], indexBuffer: [0, 1, 2, 0, 2, 3] }

/** A uniform's value, its own copy: Pixi keeps what it is handed. */
const copied = (value: Uniform['value']): Uniform['value'] =>
  Array.isArray(value) ? [...value] : value

/**
 * Why `shader`'s program does not compile and link on `renderer`'s GPU, or null when it does.
 * Pixi only logs a program that fails, and draws nothing with it: a styled layer would vanish, a
 * filtered one empty, on screen and in its save. Null with nothing to ask, a renderer with no
 * WebGL context.
 */
function compileFailure(renderer: Renderer, shader: Shader): string | null {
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

/** One renderer's passes of `passes`, and the textures their runs keep. */
export class MeshPasses<Name extends string> {
  private readonly built = new Map<Name, { mesh: Mesh<Geometry, Shader>; shader: Shader }>()
  private readonly failures = new Map<Name, string | null>()
  private geometry: Geometry | null = null
  private readonly spare: RenderTexture[] = []

  /** `spares`: how many textures handed back are kept, the oldest first to go past it. */
  constructor(
    private readonly renderer: Renderer,
    private readonly passes: Readonly<Record<Name, MeshPass>>,
    private readonly spares = Infinity,
  ) {}

  /** Why pass `name` cannot draw here, in its compiler's words, or null — probed once. */
  failureOf(name: Name): string | null {
    const known = this.failures.get(name)
    if (known !== undefined) return known
    const said = compileFailure(this.renderer, this.pass(name).shader)
    this.failures.set(name, said)
    return said
  }

  /** Why the passes cannot all draw here — the first that fails, named — or null. */
  failure(): string | null {
    // `as`: the keys of a record keyed by `Name`.
    for (const name of Object.keys(this.passes) as Name[]) {
      const said = this.failureOf(name)
      if (said) return `${name}: ${said}`
    }
    return null
  }

  /** Draws pass `name` into `target`, cleared first, from `input` laid over the pass at rest. */
  run(name: Name, target: RenderTexture, input: PassInput): void {
    const { mesh, shader } = this.pass(name)
    const { resources } = shader
    const { uniforms, textures } = this.passes[name]
    const at = resources.passUniforms?.uniforms
    if (at) {
      for (const [key, uniform] of Object.entries(uniforms)) at[key] = copied(uniform.value)
      const source = input.textures.uSource
      if (source) at.uSourceSize = [source.width, source.height]
      for (const [key, value] of Object.entries(input.uniforms ?? {})) at[key] = value
      at.uInputSize = [target.width, target.height, 1 / target.width, 1 / target.height]
    }
    for (const key of textures) resources[key] = (input.textures[key] ?? Texture.WHITE).source
    mesh.scale.set(target.width, target.height)
    this.renderer.render({ container: mesh, target, clear: true })
    // Let go of what it read: a texture still bound here would be destroyed under the shader.
    for (const key of textures) resources[key] = Texture.WHITE.source
  }

  /**
   * A texture of `size` to write into, until it is handed back — in `format`: a float picture's
   * passes never write through bytes.
   */
  borrow(size: Size, format: SurfaceFormat = BYTES): RenderTexture {
    const at = this.spare.findIndex(one => sameSize(one, size) && formatOf(one) === format)
    const [kept] = at < 0 ? [] : this.spare.splice(at, 1)
    return kept ?? textureIn(size, format)
  }

  /** A borrowed texture back, kept for the next run — the oldest let go past `spares`. */
  giveBack(texture: RenderTexture): void {
    this.spare.push(texture)
    if (this.spare.length > this.spares) this.spare.shift()?.destroy(true)
  }

  /** Lets go of the spare textures of no size in `sizes`: what the next runs will not take. */
  keepOnly(sizes: readonly Size[]): void {
    for (const texture of [...this.spare]) {
      if (sizes.some(size => sameSize(size, texture))) continue
      this.spare.splice(this.spare.indexOf(texture), 1)
      texture.destroy(true)
    }
  }

  /** Lets go of every spare texture: none may be written for a long while. */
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

  private pass(name: Name): { mesh: Mesh<Geometry, Shader>; shader: Shader } {
    const held = this.built.get(name)
    if (held) return held
    const { fragment, uniforms, textures } = this.passes[name]
    const declared = Object.fromEntries(
      Object.entries(uniforms).map(([key, uniform]) => [
        key,
        { ...uniform, value: copied(uniform.value) },
      ]),
    )
    const shader = Shader.from({
      gl: { vertex: MESH_VERTEX, fragment },
      resources: {
        passUniforms: { ...declared, uInputSize: vec4() },
        ...Object.fromEntries(textures.map(key => [key, Texture.WHITE.source])),
      },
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
