import type { GuideHandle, World } from 'trillion3d'
import { DEG, TO_DEGREES } from '@shared/vec3'
import { createFrameCoalesce } from '@/engines/core/frameCoalesce'
import { useEditorStore } from '@/stores/editor'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useRegionStore, type Clip, type PasteGizmo } from '@/features/landscape/region'
import { gizmoFrame } from '@/features/landscape/pasteFrame'
import type { WorldLayersSync } from '@/runtime/terrainSync'
import { createBrushHandles } from './brushHandles'
import type { Engine } from './loadEngine'
import { groundHeightOf } from './terrainBrushGuides'
import { accentInk, createGuideSet, GUIDE_COLOR, pathSegments } from './viewAids'

/**
 * The copy / paste gizmo in the viewport: with the Copy tool lit and relief copied, the editor's
 * handles stand on the gizmo, in the mode W, E and R set, rounded by the snaps — moved, it carries
 * the paste and its height; turned, only about the vertical; scaled, its footprint along X and Z
 * and its heights along Y. Its footprint is drawn on the terrain and the relief it will lay as a
 * grid, so the paste is seen before it is made.
 */

/** Most lines of the preview grid along each side of the copy. */
const PREVIEW_LINES = 24
/** Steps along each side of the footprint, laid on the ground. */
const OUTLINE_STEPS = 32
const LIFT = 0.05

export function createPasteGizmo(engine: Engine, world: World, layers: WorldLayersSync) {
  const frame = createFrameCoalesce()
  const later = () => frame.schedule(null, refresh)
  const { proxy, handles, ...gizmoHandles } = createBrushHandles(engine, world, {
    name: 'PasteGizmo',
    space: 'local',
    refresh: later,
  })
  const guides = createGuideSet(world)
  // A copy taken again is a new clip: its count keys the guides with the gizmo's pose.
  let clipSeen: Clip | null = null
  let clipCount = 0

  const shown = (): { clip: Clip; gizmo: PasteGizmo; terrainId: string } | null => {
    const editor = useEditorStore.getState()
    const landscape = useLandscapeStore.getState()
    const { clip, gizmo } = useRegionStore.getState()
    const armed = landscape.armedWorld
    if (editor.mode !== 'landscape' || editor.play !== 'editing') return null
    if (litTool(landscape) !== 'copy' || armed?.kind !== 'relief' || !clip || !gizmo) return null
    return { clip, gizmo, terrainId: armed.id }
  }

  /** The footprint on the ground, and the relief the paste would lay, as a sparse grid. */
  const drawnGuides = (clip: Clip, gizmo: PasteGizmo, terrainId: string): GuideHandle[] => {
    const heightAt = groundHeightOf(layers, terrainId, gizmo.y)
    const lifted = (x: number, z: number) => heightAt(x, z) + LIFT
    const place = gizmoFrame(clip, gizmo)
    const last = { u: clip.width - 1, v: clip.height - 1 }
    // The frame is affine: its sides, cut in the world, are the clip's sides cut in samples.
    const corner = (u: number, v: number): [number, number] => {
      const at = place.toWorld(u, v)
      return [at.x, at.z]
    }
    const start = corner(0, 0)
    const corners = [start, corner(last.u, 0), corner(last.u, last.v), corner(0, last.v), start]
    const outline = pathSegments(corners, lifted, () => OUTLINE_STEPS)
    const guides = [world.guides.lines({ positions: outline, color: accentInk(), width: 2 })]
    const preview: number[] = []
    const every = Math.max(1, Math.ceil(Math.max(clip.width, clip.height) / PREVIEW_LINES))
    const node = (u: number, v: number): number[] | null => {
      const at = v * clip.width + u
      if ((clip.weights[at] ?? 0) <= 0) return null
      const world = place.toWorld(u, v)
      const y = gizmo.y + ((clip.heights[at] ?? 0) - clip.low) * gizmo.heightScale
      return [world.x, y + LIFT, world.z]
    }
    const link = (a: number[] | null, b: number[] | null) => {
      if (a && b) preview.push(...a, ...b)
    }
    for (let v = 0; v < clip.height; v += every)
      for (let u = 0; u < clip.width; u += every) {
        const here = node(u, v)
        link(here, u + every < clip.width ? node(u + every, v) : null)
        link(here, v + every < clip.height ? node(u, v + every) : null)
      }
    if (preview.length)
      guides.push(world.guides.lines({ positions: preview, color: GUIDE_COLOR.soft, width: 1 }))
    return guides
  }

  /** Where the handles stand and what is drawn: again whenever the copy, the gizmo or the tool change. */
  function refresh() {
    const held = shown()
    if (!held) {
      guides.draw('', () => [])
      gizmoHandles.hide()
      world.invalidate()
      return
    }
    const { clip, gizmo, terrainId } = held
    if (!handles.dragging) {
      proxy.position.set(gizmo.x, gizmo.y, gizmo.z)
      proxy.rotation.set(0, gizmo.yaw * DEG, 0)
      proxy.scale.set(gizmo.scale.x, gizmo.heightScale, gizmo.scale.z)
      gizmoHandles.show()
    }
    if (clip !== clipSeen) {
      clipSeen = clip
      clipCount++
    }
    const key = JSON.stringify([gizmo, terrainId, clipCount])
    guides.draw(key, () => drawnGuides(clip, gizmo, terrainId))
    world.invalidate()
  }

  // A drag writes the gizmo as the handles leave the node: only its turn about the vertical.
  handles.addEventListener('change', () => {
    if (!handles.dragging) return
    proxy.rotation.set(0, proxy.rotation.y, 0)
    useRegionStore.setState({
      gizmo: {
        x: proxy.position.x,
        y: proxy.position.y,
        z: proxy.position.z,
        yaw: proxy.rotation.y * TO_DEGREES,
        scale: { x: proxy.scale.x, z: proxy.scale.z },
        heightScale: proxy.scale.y,
      },
    })
  })
  handles.addEventListener('dragEnd', later)

  const stops = [useRegionStore.subscribe(later), useLandscapeStore.subscribe(later)]

  return {
    owns: gizmoHandles.owns,
    dispose() {
      for (const stop of stops) stop()
      frame.cancel()
      guides.dispose()
      gizmoHandles.dispose()
    },
  }
}
