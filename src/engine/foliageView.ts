import type { GuideHandle, Object3D, World } from 'trillion3d'
import { commandFor } from '@shared/domain/command'
import { signatureOf } from '@shared/domain/shortcut'
import { act, sayToPerson } from '@/core/actions/registry'
import { IS_MAC } from '@/helpers/platform'
import { takesKey } from '@/helpers/typing'
import { currentOverrides } from '@/stores/bindings'
import { newId } from '@/model/factory'
import type { Level } from '@/model/level'
import { foliageOf } from '@/model/foliageEdits'
import type { CellEdit } from '@/model/foliageInstances'
import { useEditorStore, writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { editorAssets } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { editorTerrainFiles } from '@/features/landscape/terrainProject'
import {
  BRUSH_SIZE_STEP,
  DENSITY_STEP,
  FOLIAGE_BRUSH,
  SINGLE_INSTANCE_RADIUS,
} from '@/features/foliage/foliageDefaults'
import {
  fillActor,
  eachSelectedPosition,
  fillTerrain,
  groundNow as foliageGround,
  placeSingleAt,
  selectAt,
  selectionBounds,
  strokeFoliage,
  strokeRefusal,
  terrainArea,
  type StrokeTool,
} from '@/features/foliage/foliageOps'
import { selectedCount, useFoliageStore, type FoliageTool } from '@/features/foliage/foliageStore'
import { translucentActor, type FoliageGround } from '@/runtime/foliageGround'
import { ALL_DRAWN, createFoliageSurface } from '@/runtime/foliageSurface'
import { staticColliders, traceStatic } from '@/runtime/foliageTrace'
import { createGrassField } from '@/runtime/grassField'
import {
  dabsTo,
  pressureOf,
  strokeQueue,
  takePress,
  type StrokeQueue,
  type XZ,
} from './brushStroke'
import { createFoliageGizmo } from './foliageGizmo'
import { holdFoliageView } from './foliageViewRegistry'
import type { Engine } from './loadEngine'
import { framingSideOf, groundDistance, pictureAspect } from './navigationMath'
import { projectModules } from './openProjectModules'
import { moduleOn } from './projectModules'
import { poseTriple } from './poseTriple'
import { accentInk, createGuideSet, GUIDE_COLOR, pathSegments, ringSegments } from './viewAids'
import type { WorldLayersSync } from '@/runtime/terrainSync'
import { workFor } from '@/runtime/worldWork'

/**
 * The Foliage mode in the viewport: the level's foliage drawn (`foliageSurface.ts`), and the
 * foliage brush. In Foliage mode with a tool armed, a left press lands on the ground instead of
 * orbiting or picking: Paint, Erase, Reapply and Lasso stroke the brush, Single and Fill and
 * Select act on the click. Shift erases while painting, deselects with the Lasso and clears with
 * Fill; Alt, the right and middle buttons still move the camera.
 */

const RING_SEGMENTS = 64
const RING_LIFT = 0.05
/** The brush's ring, laid once round the origin at a radius of 1: a move only moves it. */
const UNIT_RING = ringSegments({ x: 0, y: 0, z: 0 }, 1, RING_SEGMENTS)
/** Erase's ring and the blocking volumes, Single's ring and the procedural volumes. */
const RING = { erase: '#e5484d', single: '#30a46c' }
/** Dots drawn for the selection: the guides share a ceiling of 65 536 vertices. */
const MARKS_CEILING = 20_000
/** How far a click reaches for the nearest instance, in metres. */
const PICK_REACH = 1.5

type Ray = ReturnType<Engine['canvasRay']>

type Stroke = {
  gesture: string
  tool: StrokeTool
  last: { x: number; z: number }
  deselect: boolean
  done: Set<string>
  snapshots: Map<string, CellEdit>
  selecting: Map<string, Set<string>>
  /** A pen's pressure as the last move had it; 1 with a mouse. */
  pressure: number
  /** Each dab waits for the one before, and for the ground's files the first time. */
  queue: StrokeQueue
  /** The stroke's dabs laid: one function, so the moves waiting their turn join one batch. */
  run(dabs: readonly XZ[]): Promise<unknown>
}

export function createFoliageView(
  engine: Engine,
  world: World,
  canvas: HTMLCanvasElement,
  root: Object3D,
  scene: { load(url: string): Promise<Object3D> },
  /** The world ray through a point of the canvas, as the view under it draws it (`quad.rayAt`). */
  viewRay: (x: number, y: number) => ReturnType<Engine['canvasRay']>,
  /** The terrains and scatters of the same world. */
  layers: WorldLayersSync,
  /** The document whose foliage actions reach this view; null for a world drawn aside. */
  document: string | null,
) {
  // The editor camera, as the viewport took it: the panes of the quad layout have their own.
  const main = world.camera
  // One vector written every frame, in every level: both readers copy what they keep of it.
  const eye = engine.math.vector3()
  const eyeOf = () => world.camera.getWorldPosition(eye)
  // Every instance drawn, at its type's own density, while the Foliage mode paints them: the
  // quality's thinning would hide what the brush places.
  const density = () => (useEditorStore.getState().mode === 'foliage' ? ALL_DRAWN : world.foliage)
  const surface = createFoliageSurface(root, {
    engine,
    world,
    scene,
    assets: editorAssets,
    eye: eyeOf,
    onChange: () => world.invalidate(),
    warn: text => writeLog('warning', 'foliage', text),
    density,
  })
  const grass = createGrassField(
    editorTerrainFiles,
    () => world.invalidate(),
    () => density().grassDensityScale,
  )
  /** Ends the wait for the grass near the eye, grown over several frames (`worldSettled`). */
  let grassGrown: (() => void) | null = null
  const followGrowth = (growing: boolean) => {
    if (growing) {
      grassGrown ??= workFor(world)
      world.invalidate()
      return
    }
    grassGrown?.()
    grassGrown = null
  }
  const stopFrames = world.onFrame(() => {
    const sets = grass.update(eyeOf())
    if (sets) surface.draw('grass', sets)
    surface.frame()
    followGrowth(grass.growing())
  })
  const gizmo = createFoliageGizmo(engine, world)
  // ADS's scatter layers are drawn by the same cells as the foliage.
  const stopScatter = layers.scatter.onPlaced(sets => surface.draw('scatter', sets))
  /** Frames the selected instances: the camera keeps its heading and backs off to hold the box. */
  const frameSelection = (): boolean => {
    const level = useLevelStore.getState().level
    const bounds = level ? selectionBounds(level) : null
    if (!bounds) return false
    const box = engine.math.box3()
    box.min.set(bounds.min.x, bounds.min.y, bounds.min.z)
    box.max.set(bounds.max.x, bounds.max.y, bounds.max.z)
    const target = world.controls.target ?? { x: 0, y: 0, z: 0 }
    const direction = framingSideOf(main.position, target)
    // The camera's lens and the canvas's shape: the engine frames a square at its default lens.
    const pose = engine.pose.fromBounds(box, {
      direction,
      fov: main.fov,
      aspect: pictureAspect(canvas, world.viewport),
    })
    act('viewport.setCamera', {
      position: poseTriple(pose.position),
      target: poseTriple(pose.target),
    })
    return true
  }
  const letViewGo =
    document === null
      ? null
      : holdFoliageView(document, { stats: () => surface.stats(), frameSelection })

  /** I held: a click of Paint places one instance. */
  let singleHeld = false
  /** The brush's ring, drawn again only when its colour changes, and where it stands. */
  const ringGuide = createGuideSet(world)
  let ring: GuideHandle | null = null
  let ringShown = false
  const ringPlace = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  let marks: GuideHandle | null = null
  let stroke: Stroke | null = null
  let ground: FoliageGround | null = null
  let colliders: { actors: Level['actors']; held: ReturnType<typeof staticColliders> } | null = null

  const toolNow = (): FoliageTool | null => {
    const editor = useEditorStore.getState()
    if (editor.mode !== 'foliage' || editor.play !== 'editing') return null
    return useFoliageStore.getState().tool
  }

  /** The ground of the open level, as the foliage tools hold it (`foliageOps.groundNow`). */
  const groundNow = async (): Promise<FoliageGround> => {
    const read = await foliageGround()
    // Read again, the material files with it: the pointer's colliders learn which are see-through.
    if (read !== ground) colliders = null
    ground = read
    return read
  }

  const collidersOf = (level: Level) => {
    if (colliders?.actors !== level.actors)
      colliders = { actors: level.actors, held: staticColliders(level, translucentActor) }
    return colliders.held
  }

  const rayAt = (event: PointerEvent) => viewRay(event.offsetX, event.offsetY)

  /**
   * Where the pointer meets the ground: a terrain, else the box, sphere, cylinder or plane actors
   * met by walking the ray down onto the height a vertical trace finds under it.
   */
  const pointAt = (ray: Ray): { x: number; y: number; z: number; actorId?: string } | null => {
    const terrain = layers.terrain.rayHit(ray.origin, ray.direction)
    const level = useLevelStore.getState().level
    const meshes = level ? collidersOf(level) : []
    const translucent = useFoliageStore.getState().filters.translucent
    let height = 0
    let found: { x: number; y: number; z: number; actorId?: string } | null = null
    for (let pass = 0; pass < 4; pass++) {
      const t = groundDistance({
        origin: { x: ray.origin.x, y: ray.origin.y - height, z: ray.origin.z },
        direction: ray.direction,
      })
      if (t === null) break
      const x = ray.origin.x + ray.direction.x * t
      const z = ray.origin.z + ray.direction.z * t
      const hit = traceStatic(meshes, x, z, translucent)
      found = hit ? { x, y: hit.y, z, actorId: hit.actorId } : null
      if (!hit || Math.abs(hit.y - height) < 1e-3) break
      height = hit.y
    }
    if (
      terrain &&
      (!found ||
        terrain.distance <=
          Math.hypot(found.x - ray.origin.x, found.y - ray.origin.y, found.z - ray.origin.z))
    )
      return { x: terrain.x, y: terrain.y, z: terrain.z }
    return found
  }

  const clearRings = () => {
    if (!ringShown) return
    ringShown = false
    ringGuide.setVisible(false)
    world.invalidate()
  }

  /** The ring is level, at the point's height: scaled to the radius and moved, never rebuilt. */
  const drawRing = (at: { x: number; y: number; z: number }, erasing: boolean) => {
    const tool = toolNow()
    const single = tool === 'single' || (tool === 'paint' && singleHeld && !erasing)
    const radius = single ? SINGLE_INSTANCE_RADIUS * 4 : useFoliageStore.getState().radius
    const color = single ? RING.single : erasing ? RING.erase : accentInk()
    ringGuide.draw(color, () => {
      ring = world.guides.lines({ positions: UNIT_RING, color, width: 1.5 })
      return [ring]
    })
    if (!ringShown) {
      ringShown = true
      ringGuide.setVisible(true)
    }
    ringPlace[0] = ringPlace[10] = radius
    ringPlace[12] = at.x
    ringPlace[13] = at.y + RING_LIFT
    ringPlace[14] = at.z
    ring?.setTransform(ringPlace)
    world.invalidate()
  }

  const push = (current: Stroke, dabs: readonly XZ[]) => current.queue.dabs(dabs, current.run)

  const strokeToolOf = (tool: FoliageTool, shift: boolean): StrokeTool | null => {
    if (tool === 'paint') return shift ? 'erase' : 'paint'
    if (tool === 'erase' || tool === 'reapply' || tool === 'lasso') return tool
    return null
  }

  const clickWith = (tool: FoliageTool, event: PointerEvent, at: XZ, actorId?: string) => {
    const gesture = `foliage:${tool}:${newId('click')}`
    const run = async () => {
      if (tool === 'select') return selectAt(at, PICK_REACH, event.ctrlKey || event.metaKey)
      const groundHere = await groundNow()
      if (tool === 'single') return placeSingleAt(groundHere, at, gesture)
      // Fill covers the actor under the click; a terrain fills too.
      if (actorId) return fillActor(groundHere, actorId, gesture, { remove: event.shiftKey })
      const level = useLevelStore.getState().level
      const area = level ? terrainArea(level, at) : null
      if (!area) throw new Error('Fill works on a terrain, a box or a plane: click one')
      return fillTerrain(groundHere, area, gesture, { remove: event.shiftKey })
    }
    void run().catch(error => writeLog('warning', 'foliage', messageOf(error)))
  }

  const press = (event: PointerEvent) => {
    if (event.target !== canvas || event.button !== 0 || event.altKey) return
    const tool = toolNow()
    if (!tool) return
    // The selection's handles first: they win over the tools.
    const ray = rayAt(event)
    if (gizmo.owns(ray)) return
    const at = pointAt(ray)
    if (!at) return
    takePress(event, canvas)
    if (tool === 'paint' && singleHeld && !event.shiftKey)
      return clickWith('single', event, [at.x, at.z])
    const strokeTool = strokeToolOf(tool, event.shiftKey)
    if (!strokeTool) return clickWith(tool, event, [at.x, at.z], at.actorId)
    // Refused once, as its action is, rather than at every dab of the drag.
    const refused = strokeRefusal(strokeTool)
    if (refused) {
      sayToPerson('foliage.reapply', refused)
      return
    }
    const next: Stroke = {
      gesture: `foliage:stroke:${newId('stroke')}`,
      tool: strokeTool,
      last: { x: at.x, z: at.z },
      deselect: tool === 'lasso' && event.shiftKey,
      done: new Set(),
      snapshots: new Map(),
      selecting: new Map(),
      pressure: pressureOf(event),
      queue: strokeQueue('foliage'),
      // Read as the batch runs: the pen's pressure at the latest move.
      run: async dabs =>
        strokeFoliage(
          await groundNow(),
          {
            tool: next.tool,
            dabs,
            deselect: next.deselect,
            done: next.done,
            snapshots: next.snapshots,
            selecting: next.selecting,
            pressure: next.pressure,
          },
          next.gesture,
        ),
    }
    stroke = next
    push(next, [[at.x, at.z]])
  }

  const move = (event: PointerEvent) => {
    const tool = toolNow()
    if (!tool) return clearRings()
    const at = pointAt(rayAt(event))
    if (!at) return clearRings()
    drawRing(at, (tool === 'paint' && event.shiftKey) || tool === 'erase')
    const current = stroke
    if (!current) return
    if ((event.buttons & 1) === 0) return release()
    current.pressure = pressureOf(event)
    push(current, dabsTo(current, at, useFoliageStore.getState().radius, 0.05))
  }

  const release = () => {
    stroke = null
  }

  /** The selected instances, as dots over them. */
  const drawMarks = (level: Level | null) => {
    marks?.remove()
    marks = null
    // The marks belong to the Foliage mode: none outside it.
    if (!level || useEditorStore.getState().mode !== 'foliage') return world.invalidate()
    const positions: number[] = []
    eachSelectedPosition(level, (x, y, z) => positions.push(x, y + 0.3, z), MARKS_CEILING)
    if (positions.length)
      marks = world.guides.points({
        positions,
        color: GUIDE_COLOR.picked,
        size: 6,
        foreground: true,
      })
    world.invalidate()
  }

  let outlines: GuideHandle[] = []
  let outlineSerial = 0

  /**
   * The procedural volumes' boxes and the blocking volumes', laid on the ground in Foliage mode:
   * what a Resimulate fills and what it leaves alone.
   */
  const drawVolumes = async (level: Level | null) => {
    const mine = ++outlineSerial
    const foliage = level && useEditorStore.getState().mode === 'foliage' ? foliageOf(level) : null
    const boxes = foliage
      ? [
          ...foliage.volumes.map(box => ({ box, color: RING.single })),
          ...(foliage.blockingVolumes ?? []).map(box => ({ box, color: RING.erase })),
        ]
      : []
    const under = boxes.length ? await groundNow().catch(() => null) : null
    if (mine !== outlineSerial) return
    for (const outline of outlines) outline.remove()
    outlines = boxes.map(({ box, color }) =>
      world.guides.lines({ positions: outlineOf(box, under), color, width: 1.5 }),
    )
    world.invalidate()
  }

  /**
   * The foliage keys, on the brush keys Landscape uses: `[` and `]` shrink and grow the brush by
   * 5 %, with Ctrl (⌘) the Paint Density and with Ctrl+Shift the Erase Density by 0.02; F frames
   * the selected instances, Delete removes them, End drops them onto the ground; I held turns a
   * click of Paint into one instance.
   */
  const key = (event: KeyboardEvent) => {
    // The foliage's keys, none while the project switches it off: the mode holds the grass alone.
    if (useEditorStore.getState().mode !== 'foliage' || takesKey(event)) return
    if (!moduleOn(projectModules(), 'foliage')) return
    const state = useFoliageStore.getState()
    const { radius } = FOLIAGE_BRUSH
    const grown = (factor: number) => clamp(state.radius * factor, radius.min, radius.max)
    // Rounded first: steps of 0.02 leave a float tail in the field.
    const density = (value: number, step: number) => clamp(Number((value + step).toFixed(4)), 0, 1)
    if (event.code === 'KeyI' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      singleHeld = true
      return
    }
    const command = commandFor(signatureOf(event, IS_MAC), 'scene', currentOverrides())
    // The densities stay as they are while a click places one instance.
    const placingOne = state.tool === 'single' || singleHeld
    if (command === 'landscape.brushSmaller')
      act('foliage.setTool', { radius: grown(1 - BRUSH_SIZE_STEP) })
    else if (command === 'landscape.brushBigger')
      act('foliage.setTool', { radius: grown(1 + BRUSH_SIZE_STEP) })
    else if (command === 'landscape.strengthDown' || command === 'landscape.strengthUp') {
      const step = command === 'landscape.strengthUp' ? DENSITY_STEP : -DENSITY_STEP
      if (!placingOne) act('foliage.setTool', { paintDensity: density(state.paintDensity, step) })
    } else if (command === 'landscape.falloffDown' || command === 'landscape.falloffUp') {
      const step = command === 'landscape.falloffUp' ? DENSITY_STEP : -DENSITY_STEP
      if (!placingOne) act('foliage.setTool', { eraseDensity: density(state.eraseDensity, step) })
    } else if (!selectedCount(state)) return
    else if (command === 'scene.frame') act('foliage.frame', {})
    else if (event.key === 'Delete' || event.key === 'Backspace') act('foliage.removeSelected', {})
    else if (event.key === 'End') act('foliage.transformSelected', { snapToGround: true })
    else return
    event.preventDefault()
    // Ahead of the level's own keys, which would look for selected actors or a terrain brush.
    event.stopImmediatePropagation()
  }
  const keyUp = (event: KeyboardEvent) => {
    if (event.code === 'KeyI') singleHeld = false
  }
  const dropKeys = () => {
    singleHeld = false
  }

  // The level as it stands, not as last built: a selection names instances the document holds, and
  // may change with them in one edit, before the view is told the scene. It names none the view
  // does not build: the foliage switched off lets it go, refuses to make one and gives none back at
  // an undo (`foliageStore`), and the terrain's decision leaves every type and instance as it is.
  const stopSelection = useFoliageStore.subscribe((state, previous) => {
    if (state.selection !== previous.selection) drawMarks(useLevelStore.getState().level)
  })
  const stopMode = useEditorStore.subscribe((state, previous) => {
    if (state.mode === previous.mode) return
    // The foliage as the view builds it (`sceneBuilt`): no volume outlined while it is off.
    drawMarks(shown)
    void drawVolumes(shown)
    // Leaving or entering the Foliage mode changes the density scaling: the next frame weighs it.
    world.invalidate()
  })

  window.addEventListener('pointerdown', press, { capture: true })
  window.addEventListener('keydown', key, { capture: true })
  window.addEventListener('keyup', keyUp, { capture: true })
  window.addEventListener('blur', dropKeys)
  canvas.addEventListener('pointermove', move)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  canvas.addEventListener('pointerleave', clearRings)

  let shown: Level | null = null
  return {
    sync(level: Level) {
      // The grass also follows the terrains' paint and relief, which no foliage edit changes.
      grass.sync(level)
      followGrowth(grass.growing())
      world.invalidate()
      if (level.foliage === shown?.foliage) return
      shown = level
      surface.sync(level.foliage)
      gizmo.refresh()
      drawMarks(level)
      void drawVolumes(level)
    },
    dispose() {
      window.removeEventListener('pointerdown', press, { capture: true })
      window.removeEventListener('keydown', key, { capture: true })
      window.removeEventListener('keyup', keyUp, { capture: true })
      window.removeEventListener('blur', dropKeys)
      canvas.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      canvas.removeEventListener('pointerleave', clearRings)
      stopSelection()
      stopMode()
      stopFrames()
      followGrowth(false)
      ringGuide.dispose()
      marks?.remove()
      outlineSerial += 1
      for (const outline of outlines) outline.remove()
      surface.dispose()
      gizmo.dispose()
      stopScatter()
      letViewGo?.()
    },
  }
}

/** Points walked round a box's edge, a metre apart or 256 to a side at most. */
const OUTLINE_STEPS = 256
const OUTLINE_LIFT = 0.1

/** A box's edge on the ground as line segments, each point on the surface under it. */
function outlineOf(
  box: { origin: { x: number; z: number }; size: { x: number; z: number } },
  ground: FoliageGround | null,
): number[] {
  const { x: x0, z: z0 } = box.origin
  const x1 = x0 + box.size.x
  const z1 = z0 + box.size.z
  const corners: [number, number][] = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
    [x0, z0],
  ]
  const heightAt = (x: number, z: number) =>
    (ground?.trace(x, z, { landscape: true, staticMesh: true })?.y ?? 0) + OUTLINE_LIFT
  return pathSegments(corners, heightAt, length => Math.min(OUTLINE_STEPS, Math.ceil(length)))
}
