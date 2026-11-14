import type { Viewport } from '@/engine/viewport'
import type { ActorOf, Level } from '@/model/level'
import { VIEWER_STEP } from '@/runtime/particles/effectInstance'
import { createEffects, readSystems } from '@/runtime/particles/effects'
import { useEditorStore, writeLog } from '@/stores/editor'
import { levelDocumentState, useLevelStore } from '@/stores/level'
import { editorAssets } from '@/vfs/projectUrls'
import { particleDocuments } from './particleDocuments'

/**
 * The level's particle effects, played live in the editor's viewport: each auto-activated one
 * runs where it stands, follows a drag, and plays its system as its tab holds it, unsaved edits
 * included. While a game runs over the viewport they stop: the game plays its own. The level is
 * the view's own document's, edited or parked behind another's tab while a sequence's view of its
 * world is seen.
 */
export function attachViewportEffects(viewport: Viewport): () => void {
  const effects = createEffects({
    world: viewport.world,
    // Read as Play reads it: what is being edited is what the viewport shows.
    load: readSystems(editorAssets),
    warn: text => writeLog('warning', 'engine', text),
  })
  const offFrames = viewport.world.onFrame(frame =>
    effects.step(Math.min(frame.delta, VIEWER_STEP)),
  )

  let shown: { level: Level | null; playing: boolean } | null = null
  const sync = () => {
    const level = levelDocumentState(viewport.document)?.level ?? null
    const playing = useEditorStore.getState().play === 'playing'
    if (shown?.level === level && shown.playing === playing) return
    shown = { level, playing }
    if (!level || playing) {
      effects.clear()
      return
    }
    effects.syncActors(
      level.actors.flatMap(actor => {
        if (actor.kind !== 'particleEffect') return []
        const object = viewport.objectOf(actor.id)
        return object ? [{ actor: actor satisfies ActorOf<'particleEffect'>, object }] : []
      }),
    )
  }
  // After the viewport's own sync, which builds the node an actor's effect stands at.
  const later = () => queueMicrotask(sync)
  later()
  const offLevel = useLevelStore.subscribe(later)
  const offEditor = useEditorStore.subscribe(later)
  const offDocuments = particleDocuments.useEntries.subscribe((state, previous) => {
    for (const [path, entry] of Object.entries(state.entries))
      if (previous.entries[path]?.value !== entry.value) effects.reload(path, entry.value)
  })

  return () => {
    offLevel()
    offEditor()
    offDocuments()
    offFrames()
    effects.clear()
  }
}
