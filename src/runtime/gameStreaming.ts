import type { ActorHandle, GameStreaming } from '@game'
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
  /** The actors `isComplete` was asked about that stood for none, each said once. */
  const said = new Set<string>()
  const sayMissing = (actor: ActorHandle | string) => {
    const name = typeof actor === 'string' ? actor : actor.name
    if (said.has(name)) return
    said.add(name)
    deps.log('warning', `game.streaming.isComplete: ${name} names no actor standing`)
  }
  return {
    whenReady: () => deps.streaming.partition().then(found => found !== null),
    isComplete(actors) {
      const partition = deps.streaming.ready()
      if (partition === undefined) {
        void deps.streaming.partition()
        return false
      }
      const cores = actors?.map(actor => deps.coreNamed(actor)) ?? []
      // An actor not standing (a name mistyped, one destroyed) is no answer: not complete, said once,
      // partitioned or not.
      const missing = actors?.filter((_, at) => cores[at] === null) ?? []
      if (missing.length > 0) {
        for (const actor of missing) sayMissing(actor)
        return false
      }
      // No partition to be had: nothing streams, so nothing is left to load.
      if (partition === null) return true
      if (!actors) return partition.isStreamingComplete()
      const sources = deps.streaming.sourcesOf(cores.flatMap(core => core ?? []))
      // None of them carries one: nothing waited for — where the engine, given none, answers
      // for every source, the camera's among them.
      return sources.length === 0 || partition.isStreamingComplete(sources)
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
        stop = partition.onCell(({ model, ...event }) =>
          // The actor read inside too: what it throws is said as the listener's would be.
          guarded(
            'game.streaming.onCell',
            () => listener({ actor: deps.actorOfModel(model), ...event }),
            deps.log,
          ),
        )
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
