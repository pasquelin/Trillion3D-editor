import type { World, WorldLoading } from 'trillion3d'

/**
 * Says each fault that stops `world`'s loading, once, through `say`, in plain words and with the
 * engine's code: `{what} could not open: {message} ({code})`, or `{what} stopped: …` once it has
 * shown an image. The editor's worlds show no engine loading indicator (`EDITOR_WORLD`), so a fault
 * said nowhere else would be silent. A fault that stands is said once; one that comes again after
 * an image was drawn is said again. Answers how to stop hearing.
 */
export function sayWorldFaults(
  world: Pick<World, 'loading' | 'onLoading'>,
  what: string,
  say: (text: string) => void,
): () => void {
  let said: WorldLoading['fault'] = null
  // Whether it has shown an image (nothing opening, no fault): a fault then stops a world opened.
  let shown = false
  const hear = ({ fault, opening }: Pick<WorldLoading, 'fault' | 'opening'>): void => {
    if (!fault && opening === false) shown = true
    if (fault && fault !== said)
      say(`${what} ${shown ? 'stopped' : 'could not open'}: ${fault.message} (${fault.code})`)
    said = fault
  }
  hear(world.loading)
  return world.onLoading(hear)
}

/**
 * Settles with `ready` once `ready` (the world's own by default) does, `fault` as soon as a fault
 * stops `world`'s loading: the engine's `world.ready` waits while one stands, and an editor world
 * shows no indicator that would say it. `stop` lets go of its loading, settled or not.
 */
export function readyOrFault(
  world: Pick<World, 'ready' | 'loading' | 'onLoading'>,
  ready: Promise<unknown> = world.ready,
): { outcome: Promise<'ready' | 'fault'>; stop: () => void } {
  let stop = (): void => {}
  const faulted = new Promise<'fault'>(found => {
    const hear = ({ fault }: Pick<WorldLoading, 'fault'>): void => {
      if (fault) found('fault')
    }
    stop = world.onLoading(hear)
    hear(world.loading)
  })
  const outcome = Promise.race([ready.then((): 'ready' => 'ready'), faulted])
  void outcome.finally(() => stop()).catch(() => {})
  return { outcome, stop: () => stop() }
}
