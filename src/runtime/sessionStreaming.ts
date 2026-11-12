import type { PartitionSource, PartitionSourceByName, World } from 'trillion3d'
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

/** The sources of a game: one leaves with its actor, all with the game. */
export type StreamingSources = { remove(core: ActorCore): void; dispose(): void }

const NONE: StreamingSources = { remove: () => undefined, dispose: () => undefined }

/**
 * The streaming source components of a game, each a source of its world's partition at its actor
 * for the session (`world.partition()`, `addSource`): a scene built as a world — any model
 * compiled with a partition — loads its cells around it as around the camera. Each setting is
 * written as the engine checks it; one refused is said through `warn`, the source holding the
 * engine's default. The partition's code is fetched for a game that holds one only; fetched in
 * vain, the game plays without them, which is said.
 */
export async function addStreamingSources(
  world: World,
  cores: Iterable<ActorCore>,
  warn: (text: string) => void,
): Promise<StreamingSources> {
  const held = [...cores].flatMap(core =>
    componentsOf(core, 'streamingSource').map(component => ({ core, component })),
  )
  if (held.length === 0) return NONE
  const partition = await world.partition().catch((error: unknown) => {
    warn(`Streaming sources left out: ${messageOf(error)}`)
    return null
  })
  if (!partition) return NONE
  // Outside the notes: a game that starts before its engine loaded is a fault, not a refusal.
  const byName = fieldsByName().partitionSource
  // A list, not a map by actor: an actor may carry two sources.
  // An actor destroyed while the partition was fetched stands for nothing.
  let sources = held
    .filter(({ core }) => core.alive)
    .flatMap(({ core, component }) => {
      const said = (reason: string) => warn(`${core.name}, streaming source: ${reason}`)
      // A node the partition refuses is said, as a setting is: the others still stand.
      let source: PartitionSource
      try {
        source = partition.addSource({ object: core.object })
      } catch (error) {
        said(messageOf(error))
        return []
      }
      const refused: string[] = []
      for (const [name, value] of Object.entries(component.props))
        writeOrNote(() => writeSetting(byName, source, name, value), name, refused)
      refused.forEach(said)
      return [{ core, source }]
    })
  const removed = (keep: (core: ActorCore) => boolean) => {
    for (const { core, source } of sources) if (!keep(core)) partition.removeSource(source)
    sources = sources.filter(({ core }) => keep(core))
  }
  return {
    remove: gone => removed(core => core !== gone),
    dispose: () => removed(() => false),
  }
}
