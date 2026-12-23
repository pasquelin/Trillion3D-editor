import type { Object3D, World } from 'trillion3d'
import { withItemAt } from '@shared/collections'
import { createFrameCoalesce } from '@/engines/core/frameCoalesce'
import { newId } from '@/model/factory'
import type { Level } from '@/model/level'
import { layersOf } from '@/model/worldEdits'
import { useEditorStore, writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { editorAssets } from '@/vfs/projectUrls'
import { POINT_TOOLS, useLandscapeStore, type BrushTool } from '@/features/landscape/landscapeStore'
import { useSculptSettings } from '@/features/landscape/sculptSettings'
import type { SculptStroke } from '@/features/landscape/terrainOps'
import { editorTerrainFiles } from '@/features/landscape/terrainProject'
import { createWorldLayersSync, type WorldLayersSync } from '@/runtime/terrainSync'
import {
  dabsTo,
  pressureOf,
  strokeQueue,
  takePress,
  type StrokeQueue,
  type XZ,
} from './brushStroke'
import type { Engine } from './loadEngine'
import { groundDistance } from './navigationMath'
import { act } from '@/core/actions/registry'
import { regionReader, useRegionStore } from '@/features/landscape/region'
import { createFlattenPreview } from './flattenPreview'
import { createPasteGizmo } from './pasteGizmo'
import { createSizeDrag } from './terrainBrushGestures'
import { createTerrainGuides, groundHeightOf } from './terrainBrushGuides'
import { createSplineEditing, nearestWithin, pickReach } from './terrainSplineEdit'
import { holdTerrainView } from './terrainViewRegistry'
import { accentInk, createGuideSet, GUIDE_COLOR, ringSegments } from './viewAids'

/**
 * The Landscape mode in the viewport: the level's terrains and scatters drawn (`terrainSync.ts`),
 * and the brush. In Landscape mode with a tool armed, a left press on the armed terrain sculpts
 * or paints instead of orbiting or picking — the press is taken before the camera controls and
 * the picking hear it; Alt, the right and middle buttons still move the camera, and a press off
 * the terrain does what it always does. Shift lowers with the Sculpt tool.
 *
 * The cursor is two rings laid on the surface (radius, and where the falloff starts), drawn as
 * guides. Ported from AI Desktop Studio's `SceneRendererSculpt.ts` and `reliefBrushCursor.ts`.
 */

const RING_SEGMENTS = 64
const RING_LIFT = 0.04

type Stroke = {
  gesture: string
  last: { x: number; z: number }
  /** Lays dabs at `share` of the strength: less for the idle ones. */
  run: (dabs: readonly XZ[], share: number) => Promise<unknown>
  end?: () => Promise<unknown>
  /** Drops the stroke without its end: the brush goes while the pointer is down. */
  cancel?: () => void
  queue: StrokeQueue
  /** Whether the pointer moved since the last idle tick, and that tick's timer. */
  moved?: boolean
  idle?: number
}

/**
 * Apply without moving: a held tool applies every frame at strength × frame time × 3. Here a dab
 * every `IDLE_EVERY` ms at `IDLE_SHARE` of the strength, which is the same three strengths a
 * second.
 */
const IDLE_EVERY = 100
const IDLE_SHARE = 0.3

/** The terrain runners, read at the first stroke: the viewport loads without them. */
const ops = () => import('@/features/landscape/terrainOps')

export function createTerrainView(
  engine: Engine,
  world: World,
  canvas: HTMLCanvasElement,
  root: Object3D,
  scene: { load(url: string): Promise<Object3D> },
  /** The world ray through a point of the canvas, as the view under it draws it (`quad.rayAt`). */
  viewRay: (x: number, y: number) => ReturnType<Engine['canvasRay']>,
  /** The document whose landscape actions reach this view; null for a world drawn aside. */
  document: string | null,
) {
  const layers: WorldLayersSync = createWorldLayersSync(root, {
    engine,
    world,
    scene,
    assets: editorAssets,
    files: editorTerrainFiles,
    editor: true,
    accent: accentInk(),
    onChange: () => world.invalidate(),
    warn: text => writeLog('warning', 'terrain', text),
    region: (terrainId, width, height) => regionReader(terrainId, width, height),
  })
  const letViewGo = document === null ? null : holdTerrainView(document, { layers })
  // The Foliage mode draws every blade, as every copy (`foliageView.ts`, `ALL_DRAWN`).
  const allDrawn = (mode: string) => layers.terrain.allDrawn(mode === 'foliage')
  allDrawn(useEditorStore.getState().mode)
  const stopMode = useEditorStore.subscribe((state, previous) => {
    if (state.mode !== previous.mode) allDrawn(state.mode)
  })
  const guides = createTerrainGuides(world, layers)
  const pasteGizmo = createPasteGizmo(engine, world, layers)
  const flattenPreview = createFlattenPreview(world)

  const rings = createGuideSet(world)
  /** The rings laid once a frame: a pointer reports faster than the screen draws. */
  const ringFrame = createFrameCoalesce()
  let stroke: Stroke | null = null
  /** The ramp's end a press is dragging, 0 or 1, or null. */
  let rampDrag: number | null = null
  const splineEditing = createSplineEditing()
  let pressure = 1

  const armed = () => {
    if (useEditorStore.getState().mode !== 'landscape') return null
    if (useEditorStore.getState().play !== 'editing') return null
    const brush = useLandscapeStore.getState()
    return brush.sculptMode && brush.armedWorld ? brush : null
  }

  /** The ray and the terrain under the pointer, cast once per event however many tools ask. */
  let cast: {
    event: PointerEvent
    ray: ReturnType<Engine['canvasRay']>
    hit?: ReturnType<WorldLayersSync['terrain']['rayHit']>
  } | null = null
  const castAt = (event: PointerEvent) => {
    if (cast?.event !== event) cast = { event, ray: viewRay(event.offsetX, event.offsetY) }
    return cast
  }
  const rayAt = (event: PointerEvent) => castAt(event).ray
  const hitAt = (event: PointerEvent) => {
    const held = castAt(event)
    if (held.hit === undefined)
      held.hit = layers.terrain.rayHit(held.ray.origin, held.ray.direction)
    return held.hit
  }

  /** Where the press lands for a scatter: the terrain, or the ground plane where there is none. */
  const groundAt = (event: PointerEvent) => {
    const hit = hitAt(event)
    if (hit) return hit
    const ray = rayAt(event)
    const t = groundDistance(ray)
    if (t === null) return null
    return {
      terrainId: '',
      x: ray.origin.x + ray.direction.x * t,
      y: 0,
      z: ray.origin.z + ray.direction.z * t,
      distance: t,
    }
  }

  /** Takes the rings away, and those still waiting for their frame. */
  const clearRings = () => {
    ringFrame.cancel()
    rings.dispose()
  }

  /** The two rings laid on the surface: the radius, and where the falloff starts. */
  const drawRings = ({ x, z, terrainId }: { x: number; z: number; terrainId: string }) => {
    const { sculptRadius: radius, sculptFalloff: falloff } = useLandscapeStore.getState()
    const heightAt = groundHeightOf(layers, terrainId)
    const lifted = (px: number, pz: number) => heightAt(px, pz) + RING_LIFT
    const centre = { x, y: 0, z }
    const accent = accentInk()
    const inner = falloff > 0 && falloff < 1 ? radius * (1 - falloff) : null
    // Laid on the ground under each point: a move redraws them, however little the brush moved.
    rings.draw(JSON.stringify([x, z, terrainId, radius, inner, accent]), () => [
      world.guides.lines({
        positions: ringSegments(centre, radius, RING_SEGMENTS, lifted),
        color: accent,
        width: 1.5,
      }),
      ...(inner === null
        ? []
        : [
            world.guides.lines({
              positions: ringSegments(centre, inner, RING_SEGMENTS, lifted),
              color: GUIDE_COLOR.soft,
              width: 1.5,
            }),
          ]),
    ])
  }
  const showRings = (at: { x: number; z: number; terrainId: string }) =>
    ringFrame.schedule(at, drawRings)

  /** The stroke a press starts, or null when this press is not the brush's. */
  const strokeFor = (event: PointerEvent): Stroke | null => {
    const brush = armed()
    const target = brush?.armedWorld
    if (!brush || !target) return null
    const level = useLevelStore.getState().level
    if (!level) return null
    const gesture = `terrain:stroke:${newId('stroke')}`
    // A pen presses as hard as it is pressed: the tablet's pressure scales the strength.
    const shape = (share: number) => {
      const now = useLandscapeStore.getState()
      const amount = now.sculptAmount * pressure * share
      return { radius: now.sculptRadius, amount, falloff: now.sculptFalloff }
    }
    const channel = target.materialChannel ?? 'r'

    if (target.kind === 'scatter' && brush.sculptTool === 'paint') {
      const hit = groundAt(event)
      if (!hit) return null
      return made(gesture, hit, async (dabs, share) =>
        (await ops()).paintScatterMaskStroke(target.id, { dabs, ...shape(share) }, gesture),
      )
    }
    const hit = hitAt(event)
    if (!hit) return null
    if (brush.sculptTool === 'paintGround') {
      if (target.kind === 'relief' && target.id !== hit.terrainId) return null
      const ground = ops().then(loaded => loaded.startGroundStroke(hit.terrainId))
      const erase = event.shiftKey
      return {
        ...made(gesture, hit, async (dabs, share) =>
          (await ground).dab({ channel, dabs, erase, ...shape(share) }),
        ),
        end: async () => (await ground).end(),
        // A session that never started has nothing to drop.
        cancel: () => void ground.then(session => session.abandon()).catch(() => undefined),
      }
    }
    if (target.kind !== 'relief' || target.id !== hit.terrainId) return null
    if (!layersOf(level).some(layer => layer.id === target.id)) return null
    const tool = strokeTool(brush.sculptTool, event.shiftKey)
    if (!tool) return null
    const from: XZ = [hit.x, hit.z]
    return made(gesture, hit, async (dabs, share) =>
      (await ops()).sculptTerrain(
        target.id,
        target.editId,
        { tool, dabs, from, ...shape(share) },
        gesture,
      ),
    )
  }

  const made = (gesture: string, hit: { x: number; z: number }, run: Stroke['run']): Stroke => ({
    gesture,
    last: { x: hit.x, z: hit.z },
    run,
    queue: strokeQueue('terrain'),
  })

  const push = (current: Stroke, dabs: readonly XZ[], share = 1) =>
    current.queue.dabs(dabs, current.run, share)

  /** Keeps a still brush working when Apply without moving asks. */
  const keepApplying = (current: Stroke) => {
    if (!useSculptSettings.getState().applyWithoutMoving) return
    // The sculpt tools only: the ground and the scatter paint only as they move.
    const brush = useLandscapeStore.getState()
    if (brush.sculptTool === 'paintGround' || brush.armedWorld?.kind !== 'relief') return
    current.idle = window.setInterval(() => {
      if (stroke !== current) return window.clearInterval(current.idle)
      if (current.moved) {
        current.moved = false
        return
      }
      push(current, [[current.last.x, current.last.z]], IDLE_SHARE)
    }, IDLE_EVERY)
  }

  /** The hit of a press of `tool` on the armed terrain, or null when it is not that tool's. */
  const toolHit = (event: PointerEvent, tool: BrushTool) => {
    const brush = armed()
    if (brush?.sculptTool !== tool || brush.armedWorld?.kind !== 'relief') return null
    const hit = hitAt(event)
    return hit && hit.terrainId === brush.armedWorld.id ? hit : null
  }

  /**
   * A press of the Ramp tool on one of its ends drags that end over the terrain; elsewhere it lays
   * an end: the first, the second, then the first again.
   */
  const rampPress = (event: PointerEvent): boolean => {
    const hit = toolHit(event, 'ramp')
    if (!hit) return false
    const ends = useSculptSettings.getState().rampEnds
    const nearest = nearestWithin(
      ends.keys(),
      index => {
        const end = ends[index]
        return end ? Math.hypot(end.x - hit.x, end.z - hit.z) : Infinity
      },
      pickReach(hit),
    )
    if (nearest !== null) {
      rampDrag = nearest
      return true
    }
    const end = { x: hit.x, z: hit.z, y: hit.y }
    useSculptSettings.setState(state => ({
      rampEnds: state.rampEnds.length === 1 ? [...state.rampEnds, end] : [end],
    }))
    return true
  }

  /** The ramp's end a press took, following the pointer over the terrain. */
  const rampMove = (event: PointerEvent) => {
    const index = rampDrag
    const hit = index === null ? null : toolHit(event, 'ramp')
    if (index === null || !hit) return
    const end = { x: hit.x, z: hit.z, y: hit.y }
    useSculptSettings.setState(state => ({
      rampEnds: withItemAt(state.rampEnds, index, end),
    }))
  }

  /** A press of the Spline tool picks, inserts or adds a control point (`terrainSplineEdit.ts`). */
  const splinePress = (event: PointerEvent): boolean => {
    const hit = toolHit(event, 'spline')
    return hit ? splineEditing.press(hit) : false
  }

  /**
   * With Flatten's eyedropper on, a press picks the height under it as the target instead of
   * flattening.
   */
  const eyedropperPress = (event: PointerEvent): boolean => {
    if (!useSculptSettings.getState().eyedropper) return false
    const hit = toolHit(event, 'flatten')
    if (!hit) return false
    useSculptSettings.setState({ eyedropper: false })
    act('terrain.pickFlattenTarget', { x: hit.x, z: hit.z })
    return true
  }

  /**
   * A press of the Copy tool drops the paste gizmo there, its height, turn and stretch kept; its
   * handles then turn and scale it, and Coller lays it.
   */
  const pastePress = (event: PointerEvent): boolean => {
    const hit = toolHit(event, 'copy')
    if (!hit || !useRegionStore.getState().clip) return false
    act('terrain.setPasteGizmo', { x: hit.x, z: hit.z })
    return true
  }

  const press = (event: PointerEvent) => {
    if (event.target !== canvas || event.button !== 0 || event.altKey) return
    pressure = pressureOf(event)
    // The paste gizmo's handles first: they win over the tools.
    if (pasteGizmo.owns(rayAt(event))) return
    if (eyedropperPress(event) || rampPress(event) || splinePress(event) || pastePress(event))
      return takePress(event, canvas)
    const started = strokeFor(event)
    if (!started) return
    takePress(event, canvas)
    stroke = started
    push(started, [[started.last.x, started.last.z]])
    keepApplying(started)
  }

  const move = (event: PointerEvent) => {
    const tool = armed()?.sculptTool
    if (tool === 'ramp') rampMove(event)
    if (tool === 'spline') splineEditing.move(toolHit(event, 'spline'))
    if (!tool || POINT_TOOLS.has(tool)) return clearRings()
    pressure = pressureOf(event)
    const target = useLandscapeStore.getState().armedWorld
    const hit = target?.kind === 'scatter' ? groundAt(event) : hitAt(event)
    if (hit) showRings(hit)
    else clearRings()
    if (tool === 'flatten') flattenPreview.follow(hit)
    const current = stroke
    if (!current || !hit) return
    if ((event.buttons & 1) === 0) return release()
    const dabs = dabsTo(current, hit, useLandscapeStore.getState().sculptRadius, 0.01)
    if (dabs.length) current.moved = true
    push(current, dabs)
  }

  const release = () => {
    rampDrag = null
    splineEditing.release()
    const current = stroke
    stroke = null
    if (current?.idle) window.clearInterval(current.idle)
    if (current?.end) current.queue.push(current.end)
  }

  // A brush put down, or turned into a tool that lays points, leaves no ring behind.
  const stopRings = useLandscapeStore.subscribe(state => {
    if (!state.sculptMode || POINT_TOOLS.has(state.sculptTool)) clearRings()
  })

  /** The Spline tool's keys, ahead of the level's: Delete would remove the selected actors. */
  const key = (event: KeyboardEvent) => {
    const tool = armed()?.sculptTool
    const eyedropper = useSculptSettings.getState().eyedropper
    if (tool === 'flatten' && eyedropper && event.key === 'Escape')
      useSculptSettings.setState({ eyedropper: false })
    else if (tool !== 'spline' || !splineEditing.key(event)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  // Heard before the brush's own press: Ctrl+Alt and a drag size the brush instead of painting.
  const sizeDrag = createSizeDrag(canvas, () => armed() !== null)
  window.addEventListener('keydown', key, { capture: true })
  window.addEventListener('pointerdown', press, { capture: true })
  canvas.addEventListener('pointermove', move)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  canvas.addEventListener('pointerleave', clearRings)

  return {
    layers,
    sync(level: Level) {
      layers.sync(level)
    },
    fileChanged(path: string) {
      layers.terrain.pictureChanged(path)
    },
    dispose() {
      // A stroke the pointer still holds never reaches its end.
      if (stroke?.idle) window.clearInterval(stroke.idle)
      stroke?.cancel?.()
      window.removeEventListener('keydown', key, { capture: true })
      window.removeEventListener('pointerdown', press, { capture: true })
      canvas.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      canvas.removeEventListener('pointerleave', clearRings)
      stopRings()
      stopMode()
      sizeDrag.dispose()
      clearRings()
      letViewGo?.()
      pasteGizmo.dispose()
      flattenPreview.dispose()
      guides.dispose()
      layers.dispose()
    },
  }
}

/** The stroke a brush of the column runs, Shift turning Sculpt into lower and Paint into erase. */
function strokeTool(tool: BrushTool, shift: boolean): SculptStroke['tool'] | null {
  switch (tool) {
    case 'raise':
      return shift ? 'lower' : 'raise'
    case 'paint':
      return shift ? 'unpaint' : 'paint'
    case 'smooth':
    case 'flatten':
    case 'erase':
    case 'noise':
    case 'erosion':
    case 'hydro':
      return tool
    case 'region':
      return shift ? 'unregion' : 'region'
    case 'paintGround':
    case 'ramp':
    case 'spline':
    case 'copy':
      return null
  }
}
