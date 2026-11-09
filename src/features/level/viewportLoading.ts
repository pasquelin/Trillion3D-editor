import { arcSegments, createGuideSet } from '@/engine/viewAids'
import type { Viewport } from '@/engine/viewport'
import { asBuilt } from '@/features/compile/hlodModel'
import { loadingRangeOf } from '@/features/compile/loadingDistances'
import { poseOf } from '@/runtime/build'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { actorsById } from '@/model/hierarchy'
import type { V3 } from '@shared/vec3'
import { actorSettingsOf, partitionOf, streamedActor } from './partitionRule'

/** A calm blue, apart from the sound's orange: how far the selected object stays loaded. */
const RANGE_COLOUR = '#4da3ff'
const AROUND = 96

const ACROSS: V3 = { x: 1, y: 0, z: 0 }
const DEEP: V3 = { x: 0, y: 0, z: 1 }

/**
 * The selected meshes' and models' loading distance, a level circle round each, at its height: from
 * inside it, the object is loaded and drawn as itself; past it, its HLOD stands for it. Nothing for
 * one always loaded, nor for one the scene's build leaves out. Engine guides, never lit, picked
 * nor captured, as the sounds' attenuation is drawn (`soundAids.ts`).
 */
export function attachViewportLoading(viewport: Viewport): () => void {
  const guides = createGuideSet(viewport.world)
  const sync = () => {
    const { level, selection } = useLevelStore.getState()
    const editing = useEditorStore.getState().play === 'editing'
    const options = partitionOf(level)
    const built = asBuilt(options)
    // Indexed only when there is a ring to draw: a drag changes the actors at every step.
    const byId = editing && level && selection.length ? actorsById(level) : null
    const rings = (byId ? selection : []).flatMap(id => {
      const actor = byId?.get(id)
      if (!actor || !streamedActor(actor)) return []
      const range = loadingRangeOf(built(actorSettingsOf(actor.partition, options)), options)
      const object = viewport.objectOf(actor.id)
      if (range === null || !object) return []
      // The world matrix's translation: where the object stands.
      const world = poseOf(object)
      return [{ centre: { x: world[12] ?? 0, y: world[13] ?? 0, z: world[14] ?? 0 }, range }]
    })
    guides.draw(JSON.stringify(rings), () =>
      rings.map(({ centre, range }) =>
        viewport.world.guides.lines({
          positions: arcSegments(centre, ACROSS, DEEP, range, AROUND),
          color: RANGE_COLOUR,
        }),
      ),
    )
  }
  // After the viewport's own sync, which builds the node an actor stands at.
  const later = () => queueMicrotask(sync)
  later()
  const offLevel = useLevelStore.subscribe(later)
  const offEditor = useEditorStore.subscribe((state, previous) => {
    if (state.play !== previous.play) later()
  })
  return () => {
    offLevel()
    offEditor()
    guides.dispose()
  }
}
