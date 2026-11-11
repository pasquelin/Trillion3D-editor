import { type Shader, Texture } from 'pixi.js'

/**
 * Lets go of the textures `shader` was aimed at once it has drawn, Pixi's white pixel bound in
 * their place — only where it holds such a resource: a texture destroyed while a pass still holds
 * it, or grown into a larger one, is one Pixi warns of, its bind group still listening to it.
 */
export function unbind(shader: Shader, names: readonly string[]): void {
  for (const name of names)
    if (shader.resources[name]) shader.resources[name] = Texture.WHITE.source
}

/**
 * `draw` run with `shader` aimed at `textures`, by the name each is read under — one left out
 * (undefined) is not bound —, and those it bound let go of however the draw ends, a throw
 * included (`unbind`): what is let go of is what was bound, so no pass can leave one bound. The
 * shape every pass is drawn in, `MeshPasses.run` the first.
 */
export function drawBound<T>(
  shader: Shader,
  textures: Readonly<Record<string, Texture | undefined>>,
  draw: () => T,
): T {
  const bound: string[] = []
  try {
    for (const [name, texture] of Object.entries(textures)) {
      if (!texture) continue
      shader.resources[name] = texture.source
      bound.push(name)
    }
    return draw()
  } finally {
    unbind(shader, bound)
  }
}
