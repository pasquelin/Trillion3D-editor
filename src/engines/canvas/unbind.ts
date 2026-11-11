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
 * A pass aimed, drawn with, and let go of: `release` — what unbinds the textures `aim` bound —
 * runs however the draw ends, a throw included, so no pass can leave a texture bound, one added
 * later included. The shape every pass is drawn in, `MeshPasses.run` the first.
 */
export function drawAimed<T>(aim: () => void, draw: () => T, release: () => void): T {
  try {
    aim()
    return draw()
  } finally {
    release()
  }
}
