import type { World } from 'trillion3d'
import { newId } from '@/model/factory'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { fromEuler } from '@/runtime/foliageMath'
import {
  beginInstanceDrag,
  poseInstanceDrag,
  selectionPivot,
  type InstanceDrag,
} from '@/features/foliage/foliageOps'
import { selectedCount, useFoliageStore } from '@/features/foliage/foliageStore'
import { createBrushHandles } from './brushHandles'
import type { Engine } from './loadEngine'

/**
 * The gizmo on the selected foliage instances: with Select or Lasso armed, the editor's handles
 * stand at the middle of the selection, in the mode W, E and R set, rounded by the snaps; a drag
 * moves, turns or scales every selected instance about that point, one undo step, and with Alt
 * held it moves copies, leaving the originals. The handles hold an empty node: the instances
 * follow it from where the drag found them.
 */

export function createFoliageGizmo(engine: Engine, world: World) {
  const { proxy, handles, ...gizmoHandles } = createBrushHandles(engine, world, {
    name: 'FoliagePivot',
    space: 'world',
    refresh: () => refresh(),
  })
  let drag: InstanceDrag | null = null
  let start = { x: 0, y: 0, z: 0 }
  let altHeld = false

  /** Where the handles stand, and whether they stand at all: Select or Lasso, and a selection. */
  const refresh = () => {
    if (handles.dragging) return
    const editor = useEditorStore.getState()
    const foliage = useFoliageStore.getState()
    const level = useLevelStore.getState().level
    const shown =
      editor.mode === 'foliage' &&
      editor.play === 'editing' &&
      (foliage.tool === 'select' || foliage.tool === 'lasso') &&
      selectedCount(foliage) > 0
    const pivot = shown && level ? selectionPivot(level) : null
    if (!pivot) {
      gizmoHandles.hide()
      world.invalidate()
      return
    }
    proxy.position.set(pivot.x, pivot.y, pivot.z)
    proxy.rotation.set(0, 0, 0)
    proxy.scale.set(1, 1, 1)
    gizmoHandles.show()
    world.invalidate()
  }

  handles.addEventListener('dragStart', () => {
    drag = beginInstanceDrag(`foliage:gizmo:${newId('drag')}`, altHeld)
    start = { x: proxy.position.x, y: proxy.position.y, z: proxy.position.z }
  })
  handles.addEventListener('change', () => {
    if (!drag) return
    poseInstanceDrag(drag, {
      offset: {
        x: proxy.position.x - start.x,
        y: proxy.position.y - start.y,
        z: proxy.position.z - start.z,
      },
      rotation: fromEuler({ x: proxy.rotation.x, y: proxy.rotation.y, z: proxy.rotation.z }),
      scale: { x: proxy.scale.x, y: proxy.scale.y, z: proxy.scale.z },
    })
  })
  handles.addEventListener('dragEnd', () => {
    drag = null
    refresh()
  })

  // Alt as the press found it: the drag starts after, from the handles' own listener.
  const noteAlt = (event: PointerEvent) => {
    altHeld = event.altKey
  }
  window.addEventListener('pointerdown', noteAlt, { capture: true })
  // The brush's radius and densities move the handles nowhere: only what is selected, and how.
  const stopSelection = useFoliageStore.subscribe((state, previous) => {
    if (state.selection !== previous.selection || state.tool !== previous.tool) refresh()
  })

  return {
    refresh,
    owns: gizmoHandles.owns,
    dispose() {
      window.removeEventListener('pointerdown', noteAlt, { capture: true })
      stopSelection()
      gizmoHandles.dispose()
    },
  }
}
