import type { PartitionSource, PartitionSourceByName, World, WorldPartition } from 'trillion3d'
import { messageOf, writeOrNote } from '@shared/guards'
import { fieldsByName } from '@/engine/loadEngine'
import type { JsonValue } from '@/model/level'
import { componentsOf, type ActorCore } from './actors'

/**
 * A source's settings its own members alone take (`PartitionSourceFields` leaves them out): the
 * grids it targets and its shapes, each checked by its setter as `addSource` checks it.
 */
const MEMBER_SETTINGS = new Set(['targetGrids', 'shapes'])

/** Writes `value` on `source` as its setting `name`: by name, else through its own member. */
function writeSetting(
  byName: PartitionSourceByName,
  source: PartitionSource,
  name: string,
  value: JsonValue,
): void {
  if (!MEMBER_SETTINGS.has(name)) return byName.set(source, name, value)
  // A member refusing without a throw (a getter alone, a frozen handle) is said all the same.
  if (!Reflect.set(source, name, value)) throw new TypeError(`${name} cannot be written`)
}

/** The streaming of a game: its sources, one leaving with its actor, all with the game. */
export type StreamingSources = {
  /**
   * Stands a source at each streaming source component `core` carries: the scene's actors at the
   * start, an actor spawned later when it is spawned. An actor no longer alive when the partition
   * is ready, or a game ended, stands for nothing.
   */
  attach(core: ActorCore): Promise<void>
  /** The world's partition, its code fetched on the first ask; null when it cannot be. */
  partition(): Promise<WorldPartition | null>
  /** The partition once `partition()` has answered, else null. */
  ready(): WorldPartition | null
  /** The sources standing at `cores`, for a question about those actors alone. */
  sourcesOf(cores: Iterable<ActorCore>): PartitionSource[]
  remove(core: ActorCore): void
  dispose(): void
}

/**
 * The streaming source components of a game, each a source of its world's partition at its actor
 * for the session (`world.partition()`, `addSource`): a scene built as a world — any model
 * compiled with a partition — loads its cells around it as around the camera. Each setting is
 * written as the engine checks it; one refused is said through `warn`, the source holding the
 * engine's default. The partition's code is fetched on the first use only (a game holding a
 * source, or a script asking); fetched in vain, the game plays without it, which is said.
 */
export function createStreamingSources(
  world: World,
  warn: (text: string) => void,
): StreamingSources {
  let asked: Promise<WorldPartition | null> | null = null
  let loaded: WorldPartition | null = null
  let ended = false
  const partition = () =>
    (asked ??= world.partition().then(
      found => (loaded = found),
      (error: unknown) => {
        warn(`Streaming sources left out: ${messageOf(error)}`)
        return null
      },
    ))
  // A list, not a map by actor: an actor may carry two sources.
  let sources: { core: ActorCore; source: PartitionSource }[] = []
  const removed = (keep: (core: ActorCore) => boolean) => {
    for (const { core, source } of sources) if (!keep(core)) loaded?.removeSource(source)
    sources = sources.filter(({ core }) => keep(core))
  }
  return {
    async attach(core) {
      const components = componentsOf(core, 'streamingSource')
      if (components.length === 0) return
      const found = await partition()
      // An actor destroyed while the partition was fetched stands for nothing.
      if (!found || ended || !core.alive) return
      // Outside the notes: a game that starts before its engine loaded is a fault, not a refusal.
      const byName = fieldsByName().partitionSource
      for (const component of components) {
        const said = (reason: string) => warn(`${core.name}, streaming source: ${reason}`)
        // A node the partition refuses is said, as a setting is: the others still stand.
        let source: PartitionSource
        try {
          source = found.addSource({ object: core.object })
        } catch (error) {
          said(messageOf(error))
          continue
        }
        const refused: string[] = []
        for (const [name, value] of Object.entries(component.props))
          writeOrNote(() => writeSetting(byName, source, name, value), name, refused)
        refused.forEach(said)
        sources.push({ core, source })
      }
    },
    partition,
    ready: () => loaded,
    sourcesOf: cores => {
      const wanted = new Set(cores)
      return sources.filter(({ core }) => wanted.has(core)).map(({ source }) => source)
    },
    remove: gone => removed(core => core !== gone),
    dispose() {
      ended = true
      removed(() => false)
    },
  }
}
