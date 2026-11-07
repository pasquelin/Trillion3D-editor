import type { Object3D, TransformControls, World } from 'trillion3d'
import { dot, length, scale, sub } from '@shared/vec3'
import { useSettings } from '@/stores/appearance'
import { useEditorStore } from '@/stores/editor'
import { gizmoSnap } from '@/features/viewport/snapping'
import { GIZMO_STYLE } from './gizmoLook'
import { handleShareOf, screenFactor, viewHeightAt } from './gizmoSize'
import type { Engine } from './loadEngine'

/**
 * The editor's handles standing on an empty node among the brush tools — the landscape's paste,
 * the foliage selection — in the mode W, E and R set, rounded by the snaps and sized as an actor's
 * are. The node is posed by the tool; a press near the handles is theirs rather than the brush's.
 */

/** A press this close to the handles, in handle lengths, is theirs rather than the brush's. */
const HANDLE_REACH = 1.25

type Ray = {
  origin: { x: number; y: number; z: number }
  direction: { x: number; y: number; z: number }
}

export type BrushHandles = {
  /** What the handles hold: posed by the tool, followed by the handles. */
  proxy: Object3D
  handles: TransformControls
  /** The handles on the node, in the editor's mode and snaps: again after the node moved. */
  show(): void
  hide(): void
  /** Whether a press at this ray belongs to the handles: near enough to their middle. */
  owns(ray: Ray): boolean
  dispose(): void
}

export function createBrushHandles(
  engine: Engine,
  world: World,
  options: {
    name: string
    space: 'local' | 'world'
    /** The editor's mode, gizmo mode, snaps or play changed: where the handles stand may too. */
    refresh(): void
  },
): BrushHandles {
  const proxy = engine.object.group()
  proxy.name = options.name
  world.scene.add(proxy)
  const handles = engine.controls.transform(world, {
    mode: 'translate',
    space: options.space,
    ...GIZMO_STYLE,
  })
  const eye = engine.math.vector3()
  const ahead = engine.math.vector3()
  const spot = engine.math.vector3()

  const modeNow = () => {
    const mode = useEditorStore.getState().gizmoMode
    return mode === 'select' ? 'translate' : mode
  }

  /** How tall the view is at the node, the camera read now. */
  const viewHeight = () => {
    const camera = world.camera
    camera.getWorldPosition(eye)
    camera.getWorldDirection(ahead)
    proxy.getWorldPosition(spot)
    return viewHeightAt(camera, eye, ahead, spot)
  }

  /**
   * The handles' share of the view, as the actors' are sized (`fitHandleSize`). No held radius
   * caps it, unlike an actor's: the preferred size as it stands.
   */
  const fit = () => {
    if (!handles.object) return
    world.camera.updateWorldMatrix(true, false)
    const height = viewHeight()
    const mode = modeNow()
    const size = useSettings.getState().settings.three.gizmoSize
    handles.setSize(handleShareOf(size, screenFactor(world.camera, eye, spot), mode, height))
  }

  const stopFrames = world.onFrame(fit)
  const stopEditor = useEditorStore.subscribe((state, previous) => {
    if (
      state.mode !== previous.mode ||
      state.gizmoMode !== previous.gizmoMode ||
      state.snapping !== previous.snapping ||
      state.play !== previous.play
    )
      options.refresh()
  })

  return {
    proxy,
    handles,
    show() {
      const editor = useEditorStore.getState()
      handles.setMode(modeNow())
      handles.snap = gizmoSnap(editor, editor.snapSteps)
      if (handles.object !== proxy) handles.attach(proxy)
      fit()
    },
    hide() {
      if (handles.object) handles.detach()
    },
    owns(ray) {
      if (!handles.object) return false
      const to = sub(proxy.position, ray.origin)
      const along = dot(to, ray.direction)
      if (along <= 0) return false
      const off = length(sub(to, scale(ray.direction, along)))
      return off <= handles.size * viewHeight() * HANDLE_REACH
    },
    dispose() {
      stopEditor()
      stopFrames()
      handles.dispose()
      proxy.destroy()
    },
  }
}
