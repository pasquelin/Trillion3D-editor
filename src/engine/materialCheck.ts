import type { GraphBlend } from 'trillion3d'
import type { BlendMode, MaterialFile } from '@/model/materialAsset'
import {
  buildGraph,
  graphTextures,
  resolveGraph,
  textureKey,
  type GraphFault,
} from '@/runtime/materialGraph'
import { loadEngine } from './loadEngine'

/**
 * A material's graph checked by the engine's own compiler (`material.check`): a missing input, a
 * type error, a node the domain has no value for, each node refused named, before any world draws
 * the material. The graph is the one a world builds (`buildGraph`): only the nodes the outputs
 * reach, switches resolved, each texture a stand-in, as only its presence is read.
 */

/** How the engine's passes read a blend mode: opaque, cut by its mask, or mixed. */
const blendOf = (mode: BlendMode): GraphBlend =>
  mode === 'opaque' ? 'opaque' : mode === 'masked' ? 'mask' : 'blend'

/** The faults the engine finds in a material's graph, on the editor's nodes; none without one. */
export async function checkMaterial(file: MaterialFile): Promise<GraphFault[]> {
  if (!file.graph) return []
  const engine = await loadEngine()
  const resolved = resolveGraph(file.graph)
  const read = graphTextures(resolved)
  const stand = read.length ? engine.texture.data(new Uint8Array(4), 1, 1) : null
  try {
    const textures = new Map(
      stand ? read.map(({ path, linear }) => [textureKey(path, linear), stand]) : [],
    )
    const built = buildGraph(engine, resolved, file.domain, textures)
    if (!built.graph) return built.faults
    const problems = await engine.material.check(built.graph, {
      blend: blendOf(file.properties.blendMode),
      lit: file.surface.kind !== 'basic',
    })
    return [
      ...built.faults,
      ...problems.map(problem => ({
        node: built.ranks[problem.node] ?? null,
        output: problem.output ?? null,
        message: problem.message,
      })),
    ]
  } finally {
    stand?.dispose()
  }
}
