import { ENGINE_CHAIN } from '@/features/compile/hlodModel'
import { HLOD_LAYER_EXTENSION } from '@/model/hlodLayer'
import { isRecord } from '@shared/guards'

/** A layer file as `hlodLayer.list` answers it: its path, builder and parent, when it reads. */
type Listed = { path: string; builder: string; parent: string | null }

const listed = (entry: unknown): Listed | null =>
  isRecord(entry) && typeof entry.path === 'string' && typeof entry.builder === 'string'
    ? {
        path: entry.path,
        builder: entry.builder,
        parent: typeof entry.parent === 'string' ? entry.parent : null,
      }
    : null

/**
 * A chain of the project shaped as the engine's default one — as many layers, the same builders,
 * each the next one's parent —, its paths nearest first, or null: what to take again rather than
 * make a second one. Among several, the one whose head is named as the engine names it.
 */
export function engineChainIn(entries: readonly unknown[]): string[] | null {
  const layers = entries.flatMap(entry => listed(entry) ?? [])
  const byPath = new Map(layers.map(layer => [layer.path, layer]))
  const parents = new Set(layers.flatMap(layer => (layer.parent ? [layer.parent] : [])))
  const walk = (head: Listed): string[] | null => {
    const paths: string[] = []
    // null: a parent the project does not list, which no default chain ends on.
    let at: Listed | null | undefined = head
    for (const layer of ENGINE_CHAIN) {
      if (!at || at.builder !== layer.builder) return null
      paths.push(at.path)
      at = at.parent ? (byPath.get(at.parent) ?? null) : undefined
    }
    return at === undefined ? paths : null
  }
  const chains = layers.flatMap(head => {
    const paths = parents.has(head.path) ? null : walk(head)
    return paths ? [paths] : []
  })
  const named = `/${String(ENGINE_CHAIN[0]?.name)}${HLOD_LAYER_EXTENSION}`
  return chains.find(paths => paths[0]?.endsWith(named)) ?? chains[0] ?? null
}
