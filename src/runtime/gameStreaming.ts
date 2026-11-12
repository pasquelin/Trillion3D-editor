import type { ActorHandle, GameStreaming, StreamingCellEvent } from '@game'
import type { LoadedModel } from 'trillion3d'
import type { ActorCore } from './actors'
import { guarded, type ScriptLog } from './scripting'
import type { StreamingSources } from './sessionStreaming'

/** What `game.streaming` reads of the game. */
type Deps = {
  streaming: StreamingSources
  log: ScriptLog
  /** The actor a script names by handle or by name, when it stands. */
  coreNamed(actor: unknown): ActorCore | null
  /** The model `scene.load` hung under a model actor, once it has. */
  modelOf(core: ActorCore): LoadedModel | null
  /** The handle of the model actor that holds `model`, or one of its placements. */
  actorOfModel(model: LoadedModel): ActorHandle | null
}

/**
 * `game.streaming` (`world.partition()`): the partition's completeness, cell events and grid
 * ranges, in the editor's words — a model is the actor that holds it. The partition's code loads
 * on the first use, so a question before it answers false or none. The listeners are the game's:
 * `dispose` lets every one go.
 */
export function createGameStreaming(deps: Deps): GameStreaming & { dispose(): void } {
  const stops = new Set<() => void>()
  let ended = false
  return {
    whenReady: () => deps.streaming.partition().then(found => found !== null),
    isComplete(actors) {
      const partition = deps.streaming.ready()
      if (!partition) {
        void deps.streaming.partition()
        return false
      }
      if (!actors) return partition.isStreamingComplete()
      const cores = actors.flatMap(actor => deps.coreNamed(actor) ?? [])
      return partition.isStreamingComplete(deps.streaming.sourcesOf(cores))
    },
    onCell(listener) {
      let stop: (() => void) | null = null
      const forget = () => {
        stop?.()
        stops.delete(forget)
      }
      stops.add(forget)
      void deps.streaming.partition().then(partition => {
        // Forgotten meanwhile, or the game over: nothing to listen for.
        if (!partition || ended || !stops.has(forget)) return
        stop = partition.onCell(({ model, ...event }) => {
          const told: StreamingCellEvent = { actor: deps.actorOfModel(model), ...event }
          guarded('game.streaming.onCell', () => listener(told), deps.log)
        })
      })
      return forget
    },
    grids(actor) {
      const partition = deps.streaming.ready()
      if (!partition) return []
      const core = deps.coreNamed(actor)
      const model = core && deps.modelOf(core)
      // The engine's grids are live, and read as a `StreamingGridHandle` is.
      return model ? [...partition.grids(model)] : []
    },
    dispose() {
      ended = true
      for (const forget of [...stops]) forget()
    },
  }
}
