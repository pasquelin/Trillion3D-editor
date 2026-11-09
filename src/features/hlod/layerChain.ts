import { ENGINE_CHAIN, walkChain } from '@/features/compile/hlodModel'
import { sameValues } from '@/helpers/objects'
import { LAYER_FILE_FIELDS, type HlodLayerFile } from '@/model/hlodLayer'
import { documentStemOf } from '@/model/project'
import { withoutKey } from '@shared/collections'

/** A layer file as far as a chain reads it: its path, what builds it, and its parent's path. */
type ChainLayer = { path: string; builder: string; parent?: string | null }

/** `hlod1` for `HLOD/hlod1-2.hlod.json`: a layer file's name, the number a taken name got aside. */
const engineNameOf = (path: string): string => documentStemOf(path).replace(/-\d+$/, '')

/**
 * Whether these layers, nearest first, are the engine's default chain as `hlodLayer.createChain`
 * writes it: as many layers, each named and built as the engine's. A chain of the project's own
 * with the same builders is someone's work, never taken for it.
 */
export const isEngineChain = (chain: readonly Omit<ChainLayer, 'parent'>[]): boolean =>
  chain.length === ENGINE_CHAIN.length &&
  chain.every(
    (layer, at) =>
      layer.builder === ENGINE_CHAIN[at]?.builder &&
      engineNameOf(layer.path) === ENGINE_CHAIN[at]?.name,
  )

/**
 * The engine's default chains among these layers no other layer builds on, each by its paths
 * nearest first: what a scene takes again rather than make another — as an undone choice leaves
 * one, say. A chain a layer of the project's own builds on shares its far end with whatever scene
 * names that layer, now or later: it is that layer's too.
 */
export function engineChainsIn(layers: readonly ChainLayer[]): string[][] {
  const byPath = new Map(layers.map(layer => [layer.path, layer]))
  const builtOn = (chain: string[]) =>
    layers.some(
      layer => !!layer.parent && chain.includes(layer.parent) && !chain.includes(layer.path),
    )
  return layers.flatMap(head => {
    const { chain, next } = walkChain(head.path, path => byPath.get(path))
    return next === null &&
      isEngineChain(chain.flatMap(path => byPath.get(path) ?? [])) &&
      !builtOn(chain)
      ? [chain]
      : []
  })
}

/**
 * Each layer's HLOD level in a scene, as the engine counts it (`chains.rs` `levels`): its deepest
 * step up any chain from a layer the scene's objects take (`used`) — a layer two chains reach at
 * two depths takes the deeper, its stand-ins on that level's grid.
 */
export function layerLevels(
  used: Iterable<string>,
  linkOf: (path: string) => { parent?: string } | undefined,
): Map<string, number> {
  const levels = new Map<string, number>()
  for (const start of new Set(used))
    walkChain(start, linkOf).chain.forEach((at, depth) =>
      levels.set(at, Math.max(levels.get(at) ?? 0, depth)),
    )
  return levels
}

/** A record without these keys. */
const without = <T>(record: Record<string, T>, keys: readonly string[]): Record<string, T> =>
  keys.reduce(withoutKey, record)

/**
 * Whether a layer file still holds the engine's own settings for level `at`, as
 * `hlodLayer.createChain` wrote them: its parent aside, and for the far end whether it is drawn at
 * any distance. Tuned, it is someone's work, never taken for the engine's.
 */
export function untouchedEngineLayer(layer: HlodLayerFile, at: number): boolean {
  const last = at === ENGINE_CHAIN.length - 1
  return sameValues(
    without(layer, [...LAYER_FILE_FIELDS, 'parent', ...(last ? ['spatiallyLoaded'] : [])]),
    without(ENGINE_CHAIN[at] ?? {}, ['name', 'parent']),
  )
}
