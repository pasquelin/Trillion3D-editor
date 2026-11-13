import type {
  EffectPass,
  GuideHandle,
  Object3D,
  Outline,
  TransformControls,
  TransformHost,
  TransformSnap,
  World,
} from 'trillion3d'
import type { AxisLock } from '@/model/axisLocks'
import type { DisplayMode } from '@/features/viewport/displayModes'
import { modeShows, showsBones } from '@/features/viewport/documentModes'
import { boneAt, type BoneOnScreen } from './bonePicking'
import { boneLinksOf } from '@/model/hierarchy'
import type { GameMode } from '@/model/gameMode'
import type { Actor, Level, Transform, Vec3 } from '@/model/level'
import { hungTransform } from '@/model/pawnParts'
import { actorIdOf, applyTransform, buildActor, loadModel, type AssetSource } from '@/runtime/build'
import { ownOf } from '@/runtime/actors'
import { createLevelSync, leaveForGood } from '@/runtime/levelSync'
import { disposeWorld } from '@/runtime/worldGone'
import { createPost } from '@/runtime/post'
import type { PaintedSkies } from '@/runtime/sky/hungPanorama'
import { createLevelSky } from '@/runtime/sky/levelSky'
import { readableSkyState } from '@/runtime/sky/skyDress'
import { currentScheme } from '@/stores/bindings'
import { useEditorStore, writeLog } from '@/stores/editor'
import { listeners } from '@/helpers/listeners'
import { changedMembers } from '@shared/collections'
import { DEFAULT_SETTINGS } from '@shared/domain/settings'
import { messageOf } from '@shared/guards'
import { showEngineStats, watchFrames } from './frameReadout'
import type { Engine } from './loadEngine'
import { MODEL_LIGHT, studioLights } from './previewStage'
import { createDisplay } from './displayMode'
import {
  bodiesOnScreen,
  boxBetween,
  extendsSelection,
  idsTouching,
  onScreen,
  wasClick,
  withinClick,
  type ActorExtent,
  type CameraView,
  type Point,
  type ScreenBody,
  type ScreenBox,
} from './marqueeSelection'
import { attachNavigation, currentNavigation } from './navigation'
import {
  cameraPoseOf,
  framingSideOf,
  pictureAspect,
  gestureOf,
  groundDistance,
  marqueeChordOf,
} from './navigationMath'
import { createEditStreaming } from './editStreaming'
import { createBuiltWorldView } from './builtWorldView'
import { createHlodViewer } from './hlodView'
import { gizmoSizeFor, handleShareOf, heldRadius, screenFactor, viewHeightAt } from './gizmoSize'
import { gizmoTargetFor, type TransformMode, type TransformSpace } from './gizmoTarget'
import { GIZMO_STYLE } from './gizmoLook'
import { carry, placePivot, release as releasePivot, transformOf } from './pivot'
import { inRect, type PaneLayout } from './panes'
import type { PaneView } from './paneView'
import { lensOf } from '@/runtime/lens'
import { createQuadView, type PaneSurface } from './quadView'
import { createMainProjection, type Projection } from './mainProjection'
import { createLightMarkers } from './lightMarkers'
import { onPaletteChange } from '@/engines/core/palette'
import { repaintCameraBodies } from './cameraBody'
import { markerOutlines, markersIn, markerTokens } from './markerPaint'
import { createRigAids, rigAidsOf, rigAidsSelected, type Placed } from './rigAids'
import { drawsNode, isolating, NOTHING_ISOLATED, type Isolation } from '@/engines/scene/isolation'
import { DEFAULT_SHOW_FLAGS, VOLUME_KINDS, type ShowFlags } from '@/features/viewport/showFlags'
import { AXIS_COLOR, boxEdges, skyWithoutFog } from './viewAids'
import { surfaceLift, surfaceRayFrom, surfaceTurn } from './surfaceSnap'
import { conjugate, multiply, type Quat, type V3 } from '@shared/vec3'

/**
 * The level editor's view: a Trillion3D world on a canvas, the level drawn through
 * `createLevelSync`, the grid, the selection outline and the transform handles. No React here: the
 * React document (`features/viewport/LevelDocument.tsx`, through `useViewport.ts`) feeds it the
 * level and the selection, and hears back the picks and the moves through `ViewportEvents`.
 */

/** `select` arms no handle: a click picks, a drag on the selection moves nothing (ADS's Select). */
export type GizmoMode = TransformMode
export type GizmoSpace = TransformSpace

export type ViewportEvents = {
  /** A click on the view: the actor under it, or null on empty space. */
  onPick(id: string | null, additive: boolean): void
  /** The handles moved these actors; `gesture` is the same for every step of one drag. */
  onMove(moves: ReadonlyMap<string, Transform>, gesture: string): void
  /** The axes held still on `id` (the Details panel's padlocks): a drag leaves them be. */
  heldAxes(id: string): readonly AxisLock[]
  /** The rectangle being dragged, in CSS pixels of the canvas, or `null` when there is none. */
  onMarquee(box: ScreenBox | null): void
  /** A rectangle was let go: the actors it touched, added to the selection when `additive`. */
  onMarqueeSelect(ids: string[], additive: boolean): void
  /**
   * Alt-drag duplicates: a handle taken with ⌥ held first leaves a copy of what it carries where
   * it stood, in the drag's own undo step (`gesture`), and the originals move on.
   */
  onDuplicateDrag(ids: readonly string[], gesture: string): void
  /** Told a path whose content may have moved: a sky's open tab, a file written. */
  watchSky(listen: (path: string) => void): () => void
  /** The float pictures painted unsaved, which the level's sky shows as painted. */
  paintedSkies: PaintedSkies
  /**
   * Told each picture of the project written or painted live, and each model's manifest once
   * compiled again: what draws it reads it. `exact`: found by its own path alone — a picture
   * painted live, a manifest —, not by the folder a glTF reads its pictures from.
   */
  watchFiles(listen: (path: string, exact: boolean) => void): () => void
  /** The view is a pawn's own tab: its root stands where its Player Start will (`rigAidsOf`). */
  pawn: boolean
  /** The view is a model's own tab: what a click picks follows its mode (`modeShows`). */
  model: boolean
  /** The level document the view shows (`stores/level`): what tells one tab's view from another's. */
  document: string
}

const round = (value: number) => Math.round(value * 10000) / 10000

/** An object's raw pose, where a drag found it: what a held axis is put back to. */
type Pose = Record<AxisLock['channel'], { x: number; y: number; z: number }>

const poseOf = ({ position: p, rotation: r, scale: s }: Object3D): Pose => ({
  position: { x: p.x, y: p.y, z: p.z },
  rotation: { x: r.x, y: r.y, z: r.z },
  scale: { x: s.x, y: s.y, z: s.z },
})

export function createViewport(
  engine: Engine,
  canvas: HTMLCanvasElement,
  assets: AssetSource,
  events: ViewportEvents,
) {
  const world: World = engine.createWorld(canvas, { controls: 'orbit' })
  const stopWatching = watchFrames(world)
  const { scene } = world
  /** The editor's own eye. The first pane of the quad layout may look through a side instead. */
  const main = world.camera
  /** What holds the canvases of the views: the pointer is read here, whichever pane it lands in. */
  const surface = canvas.parentElement ?? canvas
  const root = engine.object.group()
  root.name = 'Level'
  scene.add(root)
  const levelSky = createLevelSky(engine, world, {
    assets,
    warn: text => writeLog('warning', 'engine', text),
    watch: events.watchSky,
    painted: events.paintedSkies,
  })
  /** What a ray through the level passes by, `extra` with it: the editor's bodies. */
  const passedBy = (...extra: Object3D[]): Object3D[] => [...extra, ...markersIn(root)]
  const display = createDisplay(engine, world, root)
  /** The debug view asked; the wireframe display draws over it while it is on. */
  let diagnosticAsked = 'beauty'
  const showDiagnostic = () => {
    const mode = display.diagnostic ?? diagnosticAsked
    if (world.diagnostic.mode === mode || !world.diagnostic.modes.includes(mode)) return
    world.diagnostic.mode = mode
    world.invalidate()
  }

  // The grid is a guide, drawn over the image: never lit, never shadowed, never in the picture's
  // history — a scene grid cast its lines' shadows across the floor.
  const grid = editorGrid(world)

  // A rebuilt object lands once its model is in, the engine drawing the old one until it draws; the
  // outline, handles, bounds and display mode then take it.
  const levelSync = createLevelSync(engine, scene, root, assets, {
    editor: true,
    world,
    landed: () => relanded(),
    drawnElsewhere: id => builtWorld.covers(id),
    // A selected mesh is drawn too, whatever draws it: the engine outlines what a view drew, and
    // cannot hide one object of a built world (`docs/fr/ecarts-moteur.md`).
    hiddenByWorld: id => builtWorld.hides(id) && !selection.has(id),
  })
  /** The scene's built HLOD, drawn in place of the model actors it holds. */
  const builtWorld = createBuiltWorldView(
    world,
    assets,
    ids => levelSync.rebuildActors(ids),
    ids => levelSync.coverActors(ids),
  )
  /** Actors in no scene file, built for a sequence's preview (its spawnables), by id. */
  const spawned = new Map<string, Object3D>()
  /**
   * The terrain's and the foliage's views, with their brushes: fetched with the first viewport,
   * not with the editor's start, their runners weighing about 130 KB of source. They draw the
   * level last synced as they land; window-capture listeners, they still hear a press first.
   */
  const worldViews: {
    sync(level: Level): void
    fileChanged?(path: string): void
    dispose(): void
  }[] = []
  let viewsWanted = true
  void Promise.all([import('./terrainBrush'), import('./foliageView')])
    .then(([{ createTerrainView }, { createFoliageView }]) => {
      if (!viewsWanted) return
      // A brush aims through the view it is pressed in, any pane of the quad layout.
      const viewRay = (x: number, y: number) => quad.rayAt(x, y)
      worldViews.push(
        createTerrainView(engine, world, canvas, root, scene, viewRay),
        createFoliageView(engine, world, canvas, root, scene, viewRay),
      )
      if (synced) for (const view of worldViews) view.sync(synced)
    })
    // A dev server restarted under the page, a chunk gone after a new build: said, not silent.
    .catch((error: unknown) =>
      writeLog('error', 'engine', `Terrain and foliage cannot be shown: ${messageOf(error)}`),
    )
  // A picture saved — by the image editor, an agent, an import — or painted and not saved yet
  // shows at once on what wears it: a mesh's own maps, a terrain's ground; a model compiled again
  // is loaded again. A material file's pictures are `materialLive`'s.
  const stopFiles = events.watchFiles((path, exact) => {
    levelSync.fileChanged(path, exact)
    for (const view of worldViews) view.fileChanged?.(path)
    world.invalidate()
  })
  // The player's capsule and the arm its camera hangs on, as ADS draws them while editing.
  const rigAids = createRigAids(world)
  // The body each lamp is found by, hung under it as ADS hangs it.
  const lightMarkers = createLightMarkers(engine)
  // A camera's body wears the same two tokens: built again in the new ones, as the lamps are.
  const offPalette = onPaletteChange(() => {
    const { fill, edge } = markerTokens()
    repaintCameraBodies(engine, root, fill, edge)
    world.invalidate()
  })
  const placed: Placed = {
    positionOf(id) {
      const p = levelSync.objectOf(id)?.updateWorldMatrix(true, false).getWorldPosition()
      return p ? [p.x, p.y, p.z] : null
    },
    turnOf(id) {
      const q = levelSync.objectOf(id)?.updateWorldMatrix(true, false).getWorldQuaternion()
      return q ? { x: q.x, y: q.y, z: q.z, w: q.w } : null
    },
  }
  const outline: Outline = engine.effect.outline({ objects: [], color: '#346ef2', thickness: 2 })
  world.effects.add(outline)
  // The level's exposure, curve, vignette, bloom and depth of field, as play draws them.
  const post = createPost(engine, world, assets)
  let postKey: string | null = null

  let gizmoMode: GizmoMode = 'translate'
  let gizmoSpace: GizmoSpace = 'world'
  let gizmoSnap: TransformSnap = {}
  /** The view each control reads its pointer through: the camera its handles are sized for. */
  const hostOf = new WeakMap<TransformControls, TransformHost>()
  /**
   * Drawn by the engine over the whole image and picked before the world: the editor only gives
   * it its look. One per pane of the quad layout, since a control reads its
   * pointer on one canvas through one camera; only the working pane's is attached, and the others
   * draw it, as ADS re-aims its one gizmo at the pane under the pointer.
   */
  const handlesOn = (host: TransformHost): TransformControls => {
    // Sized on attach and at every frame (`fitHandleSize`): nothing is held before that.
    const made = engine.controls.transform(host, {
      mode: gizmoMode === 'select' ? 'translate' : gizmoMode,
      space: gizmoSpace,
      snap: gizmoSnap,
      ...GIZMO_STYLE,
    })
    hostOf.set(made, host)
    made.addEventListener('dragStart', () => grab(made))
    made.addEventListener('change', () => follow(made))
    made.addEventListener('dragEnd', () => letGo(made))
    return made
  }
  const gizmo = handlesOn(world)
  /** The handles of the added panes, by pane: each reads the pointer in its own rectangle. */
  const paneGizmos = new Map<number, TransformControls>()
  const gizmos = (): TransformControls[] => [gizmo, ...paneGizmos.values()]
  const anyDragging = (): boolean => gizmos().some(one => one.dragging)

  /** ADS's « Taille des poignées » (`three.gizmoSize`), in three's units: the most they take. */
  let handleSize = DEFAULT_SETTINGS.three.gizmoSize
  const heldBox = engine.math.box3()
  const span = engine.math.vector3()
  const eye = engine.math.vector3()
  const ahead = engine.math.vector3()
  const spot = engine.math.vector3()
  /**
   * ADS's `applyGizmoSize`: the handles never wider than what they hold, through the camera of the
   * view they work in. On attach, on a change of the setting and on every frame, because the cap
   * reads the distance and the distance moves on every notch of the wheel.
   */
  const fitHandleSize = (handles: TransformControls) => {
    const held = handles.object
    const camera = hostOf.get(handles)?.camera
    if (!held || !camera || gizmoMode === 'select') return
    heldBox.setFromObject(held)
    camera.updateWorldMatrix(true, false)
    camera.getWorldPosition(eye)
    camera.getWorldDirection(ahead)
    held.getWorldPosition(spot)
    // The MODE decides how far the outermost handle stands: a ring reaches further than an arrow.
    const factor = screenFactor(camera, eye, spot)
    const size = gizmoSizeFor(handleSize, heldRadius(heldBox, span), factor, gizmoMode)
    const share = handleShareOf(size, factor, gizmoMode, viewHeightAt(camera, eye, ahead, spot))
    // An object at the very eye — piloted, or moved to the camera — has no size on screen: the
    // engine refuses a share of nothing, and the handles keep the one they had.
    if (Number.isFinite(share) && share > 0) handles.setSize(share)
  }
  world.onFrame(() => {
    for (const one of gizmos()) fitHandleSize(one)
  })

  // What the handles drive for a selection of several (ADS's `pivot`): it carries them for the
  // length of a drag, then hands each back to its own parent.
  const pivot = engine.object.group()
  pivot.name = 'Pivot'
  scene.add(pivot)

  let gridShown = true
  /** Game view: the image as the game shows it, no grid, no handles, no aids. */
  let gameView = false
  /** The same, asked by the person (`scene.gameView`) rather than by a sequence's camera cuts. */
  let gameViewAsked = false
  const inGameView = (): boolean => gameView || gameViewAsked
  /** What the view hides over the level (`isolation.ts`) and the show flags it honours. */
  let isolation: Isolation = NOTHING_ISOLATED
  let flags: ShowFlags = DEFAULT_SHOW_FLAGS
  /** The level last synced: what the isolation and the flags are applied over. */
  let synced: Level | null = null
  /** Whether the last visibility pass hid anything: going back to nothing undoes it once. */
  let hid = false
  /** Whether ⌥ was held on the press a drag of the handles starts with: Alt-drag duplicates. */
  let altPressed = false
  /** AI Desktop Studio's surface snap: armed, laid along the slope, and how far above. */
  let surfaceSnap = { on: false, align: true, offset: 0 }
  /** What the held object wore in the world when the drag took it: what a slope turns. */
  let surfaceHeld: Quat | null = null
  /** The surface last found under the drag, in the world. */
  let surfaceHit: { y: number; normal: V3 } | null = null
  /** A move came since the last ray was cast: another is wanted once it answers. */
  let surfaceWanted = false
  let surfaceSeeking = false
  /** Unknown until the editor first says: the world starts with whatever its options gave it. */
  let statsShown: boolean | null = null
  /** The selected actors' ids, in the order they were picked; a new set at each change. */
  let selection = new Set<string>()
  // The same as a list and as one text, made when asked after a change: the follow tick asks every
  // frame.
  let chosenAs: { list: string[]; key: string } | null = null
  const chosen = () => (chosenAs ??= { list: [...selection], key: [...selection].join(',') })
  let lastMetrics: unknown = null
  let drawnSize = ''
  const resized = listeners()
  world.onFrame(frame => {
    lastMetrics = frame.metrics
    const size = `${frame.metrics.renderWidth}×${frame.metrics.renderHeight}`
    if (size === drawnSize) return
    drawnSize = size
    resized.emit()
  })
  let gestureSerial = 0
  let gesture: string | null = null
  /** Whether the handles moved since the press: a click on an axis moves nothing. */
  let dragged = false

  // Where the drag found each actor, raw: a held axis is put back there before a move is
  // reported, so the handle cannot carry it off even for a frame (the studio's `setTransform`).
  let grabbed = new Map<string, Pose>()
  const keepHeld = (object: Object3D, id: string) => {
    const from = grabbed.get(id)
    for (const { channel, axis } of events.heldAxes(id))
      if (from) object[channel][axis] = from[channel][axis]
  }

  const selectedObjects = (): Object3D[] =>
    chosen()
      .list.map(id => levelSync.objectOf(id))
      .filter((o): o is Object3D => o !== null)
  /** Where an actor hangs: under its parent actor, or the level's root — never the bare scene. */
  const parentObjectOf = (id: string): Object3D => {
    const parentId = levelSync.actorOf(id)?.parentId
    return (parentId && levelSync.objectOf(parentId)) || root
  }

  function grab(handles: TransformControls) {
    const object = handles.object
    if (!object) return
    dragged = false
    const carried = (object === pivot ? selectedObjects() : [object]).flatMap(one => {
      const id = actorIdOf(one)
      return id ? [{ id, object: one }] : []
    })
    const anchor = carried.at(-1)
    if (!anchor) return
    grabbed = new Map(carried.map(one => [one.id, poseOf(one.object)]))
    gesture = `move:${anchor.id}:${++gestureSerial}`
    // Held, every one: the document follows the objects until the drag lets go.
    for (const { id } of carried) levelSync.hold(id, true)
    // Held first: the copies join the level while the originals are already the drag's.
    if (altPressed) events.onDuplicateDrag([...grabbed.keys()], gesture)
    const objects = carried.map(one => one.object)
    if (object === pivot) carry(pivot, objects, scene)
    surfaceHit = null
    surfaceHeld = surfaceArmed() ? worldTurnOf(object) : null
  }
  function follow(handles: TransformControls) {
    dragged = true
    const object = handles.object
    // The control wrote the pose from the drag's start: the surface found last is laid on at once,
    // and the one under where it now stands is sought for the next frame.
    if (object && surfaceArmed()) {
      if (surfaceHit) layOnSurface(object, surfaceHit)
      surfaceWanted = true
      void seekSurface(object)
    }
    const id = object ? actorIdOf(object) : null
    // A pivot's selection is reported once, on release, as ADS does: one drag, one undo.
    if (!object || !id || !gesture || object === pivot) return
    keepHeld(object, id)
    events.onMove(new Map([[id, transformOf(object)]]), gesture)
  }
  function letGo(handles: TransformControls) {
    const object = handles.object
    const ended = gesture
    const ids = [...grabbed.keys()]
    gesture = null
    if (object === pivot) releaseSelection(ended)
    else {
      const id = object ? actorIdOf(object) : null
      if (object && id && ended) events.onMove(new Map([[id, transformOf(object)]]), ended)
    }
    for (const id of ids) {
      levelSync.hold(id, false)
      levelSync.settled(id)
    }
    grabbed = new Map()
    surfaceHeld = null
    surfaceHit = null
    // What a key pressed mid-drag asked for, applied now that the gesture is over.
    for (const one of gizmos()) one.setSpace(gizmoSpace)
    refreshSelection()
  }

  /** Hands the pivot's selection back to its parents and reports where each actor landed. */
  const releaseSelection = (ended: string | null) => {
    const moves = releasePivot(pivot, scene, parentObjectOf) ?? []
    // A click that armed an axis without moving it still round-tripped every carried actor
    // through a matrix decomposition: nothing is reported, each is put back from the level.
    if (!dragged || !ended) {
      for (const { id } of moves) {
        const actor = levelSync.actorOf(id)
        const moved = levelSync.objectOf(id)
        // At the socket of a spring arm it hangs from, as the level draws it (`hungTransform`).
        const parent = actor?.parentId ? levelSync.actorOf(actor.parentId) : null
        if (actor && moved)
          applyTransform(moved, hungTransform(parent ?? undefined, actor.transform))
      }
      return
    }
    // The padlocks of each actor put back in its own frame, now that it is home again.
    const landed = new Map<string, Transform>()
    for (const { id, transform } of moves) {
      const moved = levelSync.objectOf(id)
      if (moved) keepHeld(moved, id)
      landed.set(id, moved ? transformOf(moved) : transform)
    }
    events.onMove(landed, ended)
  }

  /** The view a pointer event landed in: the rectangle of the canvas under it, and its eye. */
  const paneOf = (event: MouseEvent): PaneSurface | null =>
    event.target !== canvas
      ? null
      : (quad
          .surfaces()
          .find(pane => !pane.rect || inRect(pane.rect, event.offsetX, event.offsetY)) ?? null)

  // A click selects in the pane it lands in, through that pane's camera (ADS's `cameraInHand`).
  let pressed: {
    x: number
    y: number
    client: Point
    moves: number
    /** It left a click's reach on the way — a walk there and back —: a drag, not a click. */
    strayed: boolean
  } | null = null
  // Read on the way DOWN to the canvas: the handles take the press before anything bubbles.
  const noteAlt = (event: PointerEvent) => {
    altPressed = event.button === 0 && event.altKey
  }
  /** The person's camera moves so far: a press during which they grew — a flight on the movement
   *  keys, a turn — moved the view, and selects nothing (`Navigation.moves`). */
  const movesNow = (): number => currentNavigation()?.moves ?? 0
  const press = (event: PointerEvent) => {
    const fair = event.button === 0 && !anyDragging() && paneOf(event) !== null
    pressed = fair
      ? {
          x: event.offsetX,
          y: event.offsetY,
          client: { x: event.clientX, y: event.clientY },
          moves: movesNow(),
          strayed: false,
        }
      : null
  }
  const notePressMove = (event: PointerEvent) => {
    if (pressed && !withinClick(event.clientX - pressed.client.x, event.clientY - pressed.client.y))
      pressed.strayed = true
  }
  const release = (event: PointerEvent) => {
    const from = pressed
    const pane = paneOf(event)
    pressed = null
    if (!from || from.strayed || !pane || movesNow() !== from.moves) return
    if (!wasClick(from, { x: event.offsetX, y: event.offsetY })) return
    void pickAt(pane, event.offsetX, event.offsetY, marqueeAdds(event, spendsCtrl(event)))
  }
  /** Picks under a point of the canvas, read in the pane's rectangle through its eye. */
  const pickAt = async (pane: PaneSurface, x: number, y: number, additive: boolean) => {
    const mode = useEditorStore.getState().mode
    // A model's skeleton and motions pick its bones, which no ray meets: by the screen instead.
    if (events.model && showsBones(mode)) {
      events.onPick(
        boneAt(bonesOnScreen(pane), { x: x - (pane.rect?.x ?? 0), y: y - (pane.rect?.y ?? 0) }),
        additive,
      )
      return
    }
    // The point stays the canvas's: the engine reads it in the pane's rectangle itself.
    const ray = engine.canvasRay(pane.camera(), canvas, { x, y }, undefined, pane.rect ?? undefined)
    const hit = await world.raycast(ray, { objects: [root], skip: markerOutlines(root) })
    const id = hit ? actorIdOf(hit.object) : null
    // A model's mesh lists its parts alone: a bone there is no pick.
    const shows = modeShows(mode, events.model)
    const actor = id ? levelSync.actorOf(id) : null
    events.onPick(actor && (!shows || shows(actor)) ? id : null, additive)
  }

  // —— The marquee: AI Desktop Studio's rectangle selection (`SceneRendererMarquee.ts`) ——
  /** What the level shows, for the marquee: its actors, a group by its origin alone. */
  let shown: { id: string; atOrigin: boolean }[] = []
  let marquee: {
    /** The pane it was drawn in: a hand that ends up in another is still selecting in this one. */
    pane: PaneSurface
    from: Point
    to: Point
    corner: Point
    /** Where that pane's canvas sits in the viewport: what the drawn rectangle is moved by. */
    offset: Point
    additive: boolean
    /** The Ctrl its chord holds (Ctrl+Alt): spent on drawing, it does not add to the selection. */
    ctrlSpent: boolean
    /** The person's camera moves when it began: more of them under it — the keys fly while the
     *  button is held — make the drag a move of the view, which selects nothing. */
    moves: number
    /** Measured once the drag leaves a click: neither the camera nor an actor moves during it. */
    bodies?: ScreenBody[]
  } | null = null
  let marqueeFrame = 0

  /** On the chord the navigation scheme gives it, and the walk's in a flat view. */
  const marqueeAllowed = (event: PointerEvent, pane: PaneSurface): boolean => {
    const editor = useEditorStore.getState()
    return (
      event.button === 0 &&
      event.pointerType !== 'touch' &&
      !anyDragging() &&
      !currentNavigation()?.navigating &&
      editor.mode !== 'landscape' &&
      editor.play !== 'playing' &&
      gestureOf(event, currentScheme(), pane.camera().projection === 'orthographic') === 'marquee'
    )
  }

  /** Whether the rectangle's chord holds Ctrl (Ctrl+Alt): spent on it, Ctrl adds nothing. */
  const spendsCtrl = (event: PointerEvent): boolean =>
    marqueeChordOf(event, currentScheme())?.ctrl === true

  /** Whether a rectangle — or a click on its chord — adds to the selection, the Ctrl its chord
   *  spends left out. */
  const marqueeAdds = (event: PointerEvent, ctrlSpent: boolean): boolean =>
    extendsSelection({
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey && !ctrlSpent,
    })

  /** How a pane's camera sees the world: what a point is projected on its rectangle by. */
  const paneView = ({ camera: eye, rect }: PaneSurface): CameraView => {
    const camera = eye()
    return {
      ...cameraPoseOf(camera),
      fov: camera.fov,
      near: camera.near,
      orthographic:
        camera.projection === 'orthographic'
          ? (camera.top - camera.bottom) / camera.zoom
          : undefined,
      width: rect?.width ?? canvas.clientWidth,
      height: rect?.height ?? canvas.clientHeight,
    }
  }

  /** The skeleton's stretches as a pane sees them: each bone's joint and its child's. */
  const bonesOnScreen = (pane: PaneSurface): BoneOnScreen[] => {
    if (!synced) return []
    const view = paneView(pane)
    /** Where a bone's joint lands on the pane; null for one hidden — its eye shut or a parent's,
     *  out of an isolation —, which is no pick, or behind the eye. */
    const jointOf = (bone: Actor): Point | null => {
      const node = levelSync.objectOf(bone.id)
      return node && drawnInView(node)
        ? onScreen(node.getWorldPosition(engine.math.vector3()), view)
        : null
    }
    return boneLinksOf(synced).flatMap(({ bone, child }) => {
      const head = jointOf(bone)
      return head ? [{ id: bone.id, head, tail: child && jointOf(child) }] : []
    })
  }

  /** Every shown actor as a pane's camera sees it — its world box, or its origin for a group or a
   *  bone. */
  const screenBodies = (pane: PaneSurface): ScreenBody[] => {
    const view = paneView(pane)
    const extents: ActorExtent[] = []
    // A model's tab takes what its mode lists: its bones, or its parts.
    const shows = modeShows(useEditorStore.getState().mode, events.model)
    for (const { id, atOrigin } of shown) {
      const actor = levelSync.actorOf(id)
      if (shows && actor && !shows(actor)) continue
      const object = levelSync.objectOf(id)
      if (!object?.visible) continue
      const bounds = atOrigin ? null : engine.math.box3().setFromObject(object)
      const at = object.matrixWorld.elements
      extents.push({
        id,
        bounds: bounds && !bounds.isEmpty() ? { min: bounds.min, max: bounds.max } : null,
        origin: { x: at[12] ?? 0, y: at[13] ?? 0, z: at[14] ?? 0 },
      })
    }
    return bodiesOnScreen(extents, view)
  }

  /** What letting go now would select: added to the selection when extending, else alone. */
  const marqueeTakes = (held: NonNullable<typeof marquee>): string[] =>
    idsTouching(boxBetween(held.from, held.to), (held.bodies ??= screenBodies(held.pane)))

  const pointOf = (event: PointerEvent, corner: Point): Point => ({
    x: event.clientX - corner.x,
    y: event.clientY - corner.y,
  })

  /** Gives the rectangle up without picking anything, and the outline back to the selection. */
  const dropMarquee = () => {
    if (!marquee) return
    marquee = null
    if (marqueeFrame) cancelAnimationFrame(marqueeFrame)
    marqueeFrame = 0
    events.onMarquee(null)
    refreshSelection()
    world.invalidate()
  }

  const armMarquee = (event: PointerEvent) => {
    const pane = paneOf(event)
    if (!pane || !marqueeAllowed(event, pane)) return
    const drawn = canvas.getBoundingClientRect()
    const box = surface.getBoundingClientRect()
    // The pane's own corner on the page: its rectangle within the canvas.
    const corner = { x: drawn.left + (pane.rect?.x ?? 0), y: drawn.top + (pane.rect?.y ?? 0) }
    const offset = { x: corner.x - box.left, y: corner.y - box.top }
    const at = pointOf(event, corner)
    const ctrlSpent = spendsCtrl(event)
    marquee = {
      pane,
      from: at,
      to: at,
      corner,
      offset,
      additive: marqueeAdds(event, ctrlSpent),
      ctrlSpent,
      moves: movesNow(),
    }
  }

  const moveMarquee = (event: PointerEvent) => {
    const held = marquee
    if (!held) return
    // `buttons` is the reading that cannot lie: a release swallowed elsewhere, or a handle that
    // took the drag, both leave the rectangle hanging otherwise.
    if (anyDragging() || (event.buttons & 1) === 0 || movesNow() !== held.moves)
      return dropMarquee()
    held.to = pointOf(event, held.corner)
    held.additive = marqueeAdds(event, held.ctrlSpent)
    // One publication a frame: a pointer reports faster than the screen refreshes.
    if (marqueeFrame) return
    marqueeFrame = requestAnimationFrame(() => {
      marqueeFrame = 0
      const now = marquee
      if (!now) return
      // Still short enough to be a click: no rectangle, so a pick never flashes one.
      if (wasClick(now.from, now.to)) return events.onMarquee(null)
      const { x, y } = now.offset
      events.onMarquee(
        boxBetween({ x: now.from.x + x, y: now.from.y + y }, { x: now.to.x + x, y: now.to.y + y }),
      )
      // The outline previews what letting go would select.
      const ids = now.additive
        ? [...new Set([...selection, ...marqueeTakes(now)])]
        : marqueeTakes(now)
      outline.objects = ids
        .map(id => levelSync.objectOf(id))
        .filter((o): o is Object3D => o !== null)
      world.invalidate()
    })
  }

  const endMarquee = (event: PointerEvent) => {
    const held = marquee
    if (!held || event.button !== 0) return
    held.to = pointOf(event, held.corner)
    dropMarquee()
    if (movesNow() !== held.moves) return
    // A rectangle that travelled takes what it crossed, even nothing: that is how a sweep
    // through the void clears a selection. A short one is a click, which `release` answers.
    if (wasClick(held.from, held.to)) return
    events.onMarqueeSelect(marqueeTakes(held), marqueeAdds(event, held.ctrlSpent))
  }

  // On what holds every pane's canvas: a press is read in whichever view it lands.
  surface.addEventListener('pointerdown', noteAlt, { capture: true })
  surface.addEventListener('pointerdown', press)
  surface.addEventListener('pointerdown', armMarquee)
  surface.addEventListener('pointerup', release)
  window.addEventListener('pointermove', moveMarquee)
  window.addEventListener('pointermove', notePressMove)
  window.addEventListener('pointerup', endMarquee)
  window.addEventListener('pointercancel', dropMarquee)
  const navigation = attachNavigation(engine, world, canvas, {
    root,
    // The main view's own rectangle: the whole canvas, or the first pane of the quad layout.
    area: () => world.viewport ?? null,
    objectOf: levelSync.objectOf,
    selection: () => chosen().list,
  })

  const quad = createQuadView(engine, world, canvas, {
    levelSize() {
      const box = engine.math.box3().setFromObject(root)
      if (box.isEmpty()) return null
      const { x, y, z } = box.getSize()
      return { x, y, z }
    },
    levelCamera(id) {
      const actor = levelSync.actorOf(id)
      const object = levelSync.objectOf(id)
      return actor?.kind === 'camera' && object ? { object, lens: lensOf(actor) } : null
    },
    onCameraSteered(id, pose) {
      const object = levelSync.objectOf(id)
      if (!object) return
      // Placed in the world, then handed back to its parent, which reads it in its own frame.
      scene.attach(object)
      object.position.set(pose.position.x, pose.position.y, pose.position.z)
      object.quaternion.set(
        pose.quaternion.x,
        pose.quaternion.y,
        pose.quaternion.z,
        pose.quaternion.w,
      )
      parentObjectOf(id).attach(object)
      events.onMove(new Map([[id, transformOf(object)]]), `steer:${id}:${++gestureSerial}`)
    },
    onPanes() {
      const kept = new Set(quad.surfaces().map(pane => pane.index))
      for (const [index, handles] of paneGizmos) {
        if (kept.has(index)) continue
        handles.dispose()
        paneGizmos.delete(index)
      }
      for (const { index } of quad.surfaces()) {
        // The first pane is the world's own view: its handles are the world's (`gizmo`).
        if (index === 0 || paneGizmos.has(index)) continue
        const paneNow = () => quad.surfaces().find(pane => pane.index === index)
        const host: TransformHost = {
          canvas,
          get camera() {
            return paneNow()?.camera() ?? world.camera
          },
          // Read at each pointer: the rectangle follows the layout as the viewport is resized.
          get viewport() {
            return paneNow()?.rect ?? undefined
          },
          guides: world.guides,
          onFrame: hook => world.onFrame(hook),
        }
        paneGizmos.set(index, handlesOn(host))
      }
    },
  })

  const projection = createMainProjection(engine, world, canvas)
  /** The HLOD level an eye forces, and every model drawn whole while nothing stands in. */
  const streaming = createEditStreaming(world, { gameView: inGameView })
  const hlodViewer = createHlodViewer(world, streaming)

  const refreshSelection = () => {
    const objects = inGameView() ? [] : selectedObjects()
    outline.objects = objects
    // Nothing is re-aimed mid-gesture: re-centring the pivot while it carries the selection would
    // drag it away, and a detach would swallow the release that hands the selection back.
    if (anyDragging()) return
    const target = gizmoTargetFor(gizmoMode, gizmoSpace, objects, object => {
      const id = actorIdOf(object)
      const actor = id ? levelSync.actorOf(id) : null
      return actor ? { type: actor.kind } : undefined
    })
    const held = target.kind === 'none' ? null : target.kind === 'object' ? target.object : pivot
    if (target.kind === 'pivot') placePivot(pivot, target.objects, target.anchor)
    // Each view its own handles, at its own size and drawn in it alone (the engine sizes and draws
    // a control for its camera); each hears the pointer in its own rectangle only.
    for (const one of gizmos()) {
      if (held && one.object !== held) one.attach(held)
      if (!held && one.object) one.detach()
      // At once rather than a frame late: an attach and a mode both move where the cap lands.
      fitHandleSize(one)
    }
  }

  /** The editor's own camera, whatever the first pane of the quad layout looks through. */
  const placeCamera = (position: Vec3, target: Vec3) => {
    main.position.set(...position)
    world.controls.target?.set(...target)
    main.lookAt(...target)
    // A flat main view is placed the same: it takes the perspective camera's new placement.
    projection.followMain()
  }

  const surfaceArmed = (): boolean => surfaceSnap.on && gizmoMode === 'translate'

  const worldTurnOf = (object: Object3D): Quat => {
    const q = object.updateWorldMatrix(true, false).getWorldQuaternion()
    return { x: q.x, y: q.y, z: q.z, w: q.w }
  }

  /**
   * ADS's `layOnSurface`: turned first when aligning, then lifted so its lowest point rests on the
   * surface. Both written in the frame the object's own pose is read in, its parent's.
   */
  const layOnSurface = (held: Object3D, hit: { y: number; normal: V3 }) => {
    const parent = held.parent
    if (surfaceSnap.align && surfaceHeld) {
      const local = multiply(
        parent ? conjugate(worldTurnOf(parent)) : IDENTITY_TURN,
        surfaceTurn(hit.normal, surfaceHeld),
      )
      held.quaternion.set(local.x, local.y, local.z, local.w)
    }
    held.updateWorldMatrix(true, true)
    const box = engine.math.box3().setFromObject(held)
    if (box.isEmpty()) return
    const lift = surfaceLift(box.min.y, hit.y, surfaceSnap.offset)
    const at = held.getWorldPosition()
    const raised = engine.math.vector3(at.x, at.y + lift, at.z)
    const from = parent ? parent.worldToLocal(at.clone()) : at
    const to = parent ? parent.worldToLocal(raised) : raised
    held.position.set(
      held.position.x + to.x - from.x,
      held.position.y + to.y - from.y,
      held.position.z + to.z - from.z,
    )
    held.updateWorldMatrix(true, true)
  }

  /**
   * The ray of the surface snap: straight down from the top of what is held, past it and the
   * editor's bodies. The engine answers a frame later, so the answer is laid on when it comes, and
   * a move made meanwhile asks again.
   */
  const seekSurface = async (held: Object3D) => {
    if (surfaceSeeking) return
    surfaceSeeking = true
    const asked = gesture
    try {
      while (surfaceWanted && gesture === asked && surfaceArmed()) {
        surfaceWanted = false
        held.updateWorldMatrix(true, true)
        const box = engine.math.box3().setFromObject(held)
        if (box.isEmpty()) return
        const from = surfaceRayFrom(box.min, box.max)
        const ray = engine.math.ray(
          engine.math.vector3(from.x, from.y, from.z),
          engine.math.vector3(0, -1, 0),
        )
        const hit = await world.raycast(ray, {
          skip: passedBy(held),
        })
        if (gesture !== asked || !surfaceArmed()) return
        surfaceHit = hit
          ? { y: hit.point.y, normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z } }
          : null
        if (!surfaceHit) continue
        layOnSurface(held, surfaceHit)
        const id = held === pivot ? null : actorIdOf(held)
        if (id && gesture) {
          keepHeld(held, id)
          events.onMove(new Map([[id, transformOf(held)]]), gesture)
        }
        world.invalidate()
      }
    } finally {
      surfaceSeeking = false
    }
  }

  /**
   * The level as the view draws it: each actor where the level and the isolation agree
   * (`drawsNode`), then the editor's bodies as the show flags and the Game View ask. A volume's box
   * IS its actor's object, so it keeps what the isolation said of it as well.
   */
  const applyVisibility = () => {
    // Nothing hidden now nor by the last pass: the level's own visibility stands, and a drag
    // does not walk the whole scene on every step for nothing.
    const hides = isolating(isolation) || !flags.icons || !flags.volumes || gameViewAsked
    if (!hides && !hid) return
    hid = hides
    for (const actor of synced?.actors ?? []) {
      const object = levelSync.objectOf(actor.id)
      if (object) object.visible = drawsNode(isolation, actor.id, actor.visible)
    }
    for (const marker of markersIn(root)) {
      const id = actorIdOf(marker)
      const kind = id ? levelSync.actorOf(id)?.kind : undefined
      const volume = kind !== undefined && VOLUME_KINDS.has(kind)
      const flag = !gameViewAsked && (volume ? flags.volumes : flags.icons)
      marker.visible = id && levelSync.objectOf(id) === marker ? marker.visible && flag : flag
    }
  }

  /** Whether an object is drawn: it and every parent up to the level's root are shown. */
  const drawnInView = (object: Object3D): boolean => {
    for (let at: Object3D | null = object; at && at !== root; at = at.parent)
      if (!at.visible) return false
    return true
  }

  /** The Bounds show flag: the box of every shown mesh and model, redrawn as they move. */
  let bounds: GuideHandle | null = null
  const drawBounds = () => {
    bounds?.remove()
    bounds = null
    if (!flags.bounds || inGameView()) return
    const positions: number[] = []
    for (const { id } of shown) {
      const kind = levelSync.actorOf(id)?.kind
      const object = levelSync.objectOf(id)
      if ((kind !== 'mesh' && kind !== 'model') || !object || !drawnInView(object)) continue
      const box = engine.math.box3().setFromObject(object)
      if (!box.isEmpty()) positions.push(...boxEdges(box.min, box.max))
      // Two ends of 24 numbers a box: well under the guides' ceiling, kept there on any level.
      if (positions.length >= BOUNDS_CEILING) break
    }
    if (positions.length > 0)
      bounds = world.guides.lines({ positions, color: BOUNDS_INK, width: 1 })
  }
  world.onFrame(() => {
    if (flags.bounds && anyDragging()) drawBounds()
  })

  /** The grid, the player's aids, the outline and the handles, as the Game View asks. */
  const applyAids = () => {
    grid.setVisible(gridShown && !inGameView())
    rigAids.setVisible(!inGameView())
    refreshSelection()
    applyVisibility()
    drawBounds()
    world.invalidate()
  }

  /** The world's bloom pass while Post Processing is off, and where it stood in the chain. */
  let bloomAside: { pass: EffectPass; at: number } | null = null
  /** The level's exposure, curve, vignette, bloom and depth of field, or none of them. */
  const applyPost = (level: Level) => {
    const nextPost = flags.postProcess ? JSON.stringify(level.settings.post ?? null) : POST_OFF
    if (nextPost === postKey) return
    postKey = nextPost
    if (!flags.postProcess) {
      post.apply(undefined)
      world.toneMapping = 'none'
      world.vignette = 0
      const passes = world.effects.passes
      const bloom = passes.find(pass => pass.kind === 'bloom')
      if (bloom && !bloomAside) {
        bloomAside = { pass: bloom, at: passes.indexOf(bloom) }
        world.effects.remove(bloom)
      }
      return
    }
    if (bloomAside) world.effects.add(bloomAside.pass, bloomAside.at)
    bloomAside = null
    for (const reason of post.apply(level.settings.post))
      writeLog('warning', 'engine', `Level post setting refused: ${reason}`)
  }

  /** The centre of the selection's world box, or `null` while it draws nothing. */
  const selectionCentre = (): V3 | null => {
    const box = engine.math.box3()
    for (const object of selectedObjects()) box.union(engine.math.box3().setFromObject(object))
    if (box.isEmpty()) return null
    return {
      x: (box.min.x + box.max.x) / 2,
      y: (box.min.y + box.max.y) / 2,
      z: (box.min.z + box.max.z) / 2,
    }
  }

  /** ADS's frame follow: where the followed selection's centre stood, and which one it was. */
  let followed: { centre: V3; ids: string } | null = null
  /**
   * ADS's `followSelection`: the camera and what it looks at shift together by however far the
   * selection moved, so the angle and the distance stay the hand's. Another selection is seated
   * afresh, never leapt to.
   */
  world.onFrame(() => {
    const held = followed
    const centre = held && selectionCentre()
    if (!held || !centre) return
    const ids = chosen().key
    if (ids !== held.ids) {
      followed = { centre, ids }
      return
    }
    const [dx, dy, dz] = [
      centre.x - held.centre.x,
      centre.y - held.centre.y,
      centre.z - held.centre.z,
    ]
    if (dx === 0 && dy === 0 && dz === 0) return
    projection.shift(dx, dy, dz)
    held.centre = centre
  })

  /** Pilot: the actor the camera carries, the one undo step its moves share, and the
   *  pose last written to it. */
  let pilot: { id: string; gesture: string; pose: string } | null = null
  /** Puts an object where the editor camera stands, turned as it looks, and reads it back in its
   *  parent's frame. */
  const onCamera = (id: string, object: Object3D): Transform => {
    const eye = projection.eye()
    eye.updateWorldMatrix(true, false)
    const at = eye.getWorldPosition()
    const turn = eye.getWorldQuaternion()
    scene.attach(object)
    object.position.set(at.x, at.y, at.z)
    object.quaternion.set(turn.x, turn.y, turn.z, turn.w)
    parentObjectOf(id).attach(object)
    return transformOf(object)
  }
  world.onFrame(() => {
    if (!pilot) return
    const object = levelSync.objectOf(pilot.id)
    // Gone from the level under the camera: there is nothing left to carry.
    if (!object) {
      pilot = null
      useEditorStore.setState({ piloting: null })
      return
    }
    const { quaternion: q, position: p } = projection.eye()
    const pose = [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map(round).join(',')
    if (pose === pilot.pose) return
    pilot.pose = pose
    events.onMove(new Map([[pilot.id, onCamera(pilot.id, object)]]), pilot.gesture)
  })

  /** The engine's own lens, what `setLens` gives back for a field left to it. */
  const lensRest = { fov: main.fov, near: main.near }
  let lensAsked: { fov: number | null; near: number | null } = { fov: null, near: null }

  /** The open project's game mode, which a scene naming no mode of its own plays. */
  let gameMode: GameMode | undefined

  const syncLevel = (level: Level, nextSelection: readonly string[]) => {
    levelSync.sync(level)
    lightMarkers.dress(level, levelSync.objectOf)
    shown = level.actors
      .filter(actor => actor.visible)
      // A group and a bone stand at their origin: their box would be their children's.
      .map(actor => ({ id: actor.id, atOrigin: actor.kind === 'group' || actor.kind === 'bone' }))
    display.refresh()
    for (const view of worldViews) view.sync(level)
    const aids = rigAidsOf(level, placed, world.controls, gameMode, events.pawn)
    rigAids.show(aids, rigAidsSelected(level, aids, nextSelection))
    levelSky.apply(level.settings, skyInView(level, flags.fog))
    applyPost(level)
    synced = level
    applyVisibility()
    const before = selection
    selection = new Set(nextSelection)
    chosenAs = null
    // A mesh the built world draws is shown while it is selected, and hidden again after.
    levelSync.coverActors(changedMembers(before, selection))
    refreshSelection()
    drawBounds()
    world.invalidate()
  }

  /** Who follows the scene's objects from outside the view, told whenever one lands. */
  const landings = listeners()

  /**
   * A look put on, or an object built anew took its actor's place: what wears the
   * scene's objects follows them — a lamp's body, the display mode, what is hidden, the outline,
   * the bounds — and so does whoever hears the landings. The level itself did not move: nothing
   * else is synced again.
   */
  const relanded = () => {
    if (!synced) return
    lightMarkers.dress(synced, levelSync.objectOf)
    display.refresh()
    applyVisibility()
    refreshSelection()
    drawBounds()
    landings.emit()
    world.invalidate()
  }

  return {
    engine,
    world,
    sync: syncLevel,
    /** The project's game mode changed: only the rig aids it decides are drawn again. */
    setGameMode(next: GameMode | undefined) {
      gameMode = next
      if (!synced) return
      const aids = rigAidsOf(synced, placed, world.controls, next, events.pawn)
      rigAids.show(aids, rigAidsSelected(synced, aids, chosen().list))
      world.invalidate()
    },
    /** What the view hides over the level: AI Desktop Studio's isolation (`isolation.ts`). */
    setIsolation(next: Isolation) {
      if (next === isolation) return
      isolation = next
      applyVisibility()
      drawBounds()
      world.invalidate()
    },
    /** The show flags beyond the grid (`showFlags.ts`). */
    setShowFlags(next: ShowFlags) {
      if (next === flags) return
      flags = next
      if (synced) {
        levelSky.apply(synced.settings, skyInView(synced, flags.fog))
        applyPost(synced)
      }
      applyVisibility()
      drawBounds()
      world.invalidate()
    },
    /** Game view asked from the keyboard or a menu: no grid, icon, outline nor handle. */
    setEditorGameView(on: boolean) {
      if (on === gameViewAsked) return
      gameViewAsked = on
      applyAids()
    },
    /** The editor camera's vertical field of view (degrees) and near plane (metres). */
    setLens(fov: number | null, near: number | null) {
      // Written on a change only: a sequence looking through its camera sets the lens too.
      if (fov === lensAsked.fov && near === lensAsked.near) return
      lensAsked = { fov, near }
      main.fov = fov ?? lensRest.fov
      main.near = near ?? lensRest.near
      projection.refit()
    },
    /** The editor camera's lens as it stands. */
    lens: () => ({ fov: main.fov, near: main.near }),
    /** The engine's own lens: what a field given back (`null`) returns to. */
    lensDefaults: () => lensRest,
    /** ADS's « Suivre la sélection »: frames the selection and keeps it framed, or lets go. */
    setFollowing(on: boolean) {
      if (!on) {
        followed = null
        return
      }
      if (followed) return
      this.frame(chosen().list)
      const centre = selectionCentre()
      followed = centre ? { centre, ids: chosen().key } : null
    },
    /**
     * Pilot: the camera jumps to the actor, looking where it faces, and from then on the actor
     * goes wherever the camera is flown — one undo step for the whole flight. `null` ejects.
     */
    setPilot(id: string | null) {
      if (id === (pilot?.id ?? null)) return
      pilot = null
      const object = id ? levelSync.objectOf(id) : null
      if (!id || !object) return
      object.updateWorldMatrix(true, false)
      const at = object.getWorldPosition()
      // Where its -Z points: the way the level's cameras and lamps face, and the camera looks.
      const tip = object.localToWorld(engine.math.vector3(0, 0, -1))
      const ahead = engine.math.vector3(tip.x - at.x, tip.y - at.y, tip.z - at.z)
      const reach = PILOT_REACH / (Math.hypot(ahead.x, ahead.y, ahead.z) || 1)
      placeCamera(
        [at.x, at.y, at.z],
        [at.x + ahead.x * reach, at.y + ahead.y * reach, at.z + ahead.z * reach],
      )
      const { quaternion: q, position: p } = projection.eye()
      pilot = {
        id,
        gesture: `pilot:${id}:${++gestureSerial}`,
        pose: [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map(round).join(','),
      }
    },
    /** Move to camera: each actor where the camera stands, turned as it looks. */
    cameraMoves(ids: readonly string[]): Map<string, Transform> {
      const moves = new Map<string, Transform>()
      for (const id of ids) {
        const object = levelSync.objectOf(id)
        if (object) moves.set(id, onCamera(id, object))
      }
      world.invalidate()
      return moves
    },
    /**
     * Snap to floor: each actor dropped straight down until it rests on what is under it — the
     * level, a terrain —, itself and the editor's bodies passed by. A mesh, a model, a group
     * or a volume rests by its lowest point, any other actor by its origin. Where each landed, in
     * its parent's frame; one with nothing under it is left out.
     */
    async floorMoves(ids: readonly string[]): Promise<Map<string, Transform>> {
      const moves = new Map<string, Transform>()
      // Once for every actor: the bodies and the sky stand still while they drop.
      const passed = passedBy()
      for (const id of ids) {
        const object = levelSync.objectOf(id)
        const kind = levelSync.actorOf(id)?.kind
        if (!object || !kind) continue
        object.updateWorldMatrix(true, true)
        const at = object.getWorldPosition()
        const box = engine.math.box3()
        if (RESTS_ON_ITS_BOX.has(kind)) box.setFromObject(object)
        const boxed = !box.isEmpty()
        const bottom = boxed ? box.min.y : at.y
        const ray = engine.math.ray(
          engine.math.vector3(
            boxed ? (box.min.x + box.max.x) / 2 : at.x,
            (boxed ? box.max.y : at.y) + FLOOR_LIFT,
            boxed ? (box.min.z + box.max.z) / 2 : at.z,
          ),
          engine.math.vector3(0, -1, 0),
        )
        const hit = await world.raycast(ray, { skip: [object, ...passed] })
        if (!hit) continue
        // Moved in the world, then handed back to its parent, which reads it in its own frame.
        scene.attach(object)
        object.position.y += hit.point.y - bottom
        parentObjectOf(id).attach(object)
        moves.set(id, transformOf(object))
      }
      world.invalidate()
      return moves
    },
    objectOf: (id: string): Object3D | null => levelSync.objectOf(id) ?? spawned.get(id) ?? null,
    drawnInView,
    /** The group the document's actors hang under: a model's tree, which its motions play on. */
    root,
    /** The level document it shows. */
    document: events.document,
    /**
     * An actor that is in no scene file, built in the view while a sequence that carries it is
     * previewed: a spawnable stands in the editor's world only then.
     */
    spawnPreview(actor: Actor): () => void {
      const object = buildActor(engine, actor, assets, { editor: true, world })
      // Read before a material file it wears is put on in its place.
      const own = ownOf(object)
      root.add(object)
      spawned.set(actor.id, object)
      let shown = true
      void loadModel(scene, object, assets, () => shown)
      world.invalidate()
      return () => {
        shown = false
        leaveForGood(object, world, [own])
        if (spawned.get(actor.id) === object) spawned.delete(actor.id)
        world.invalidate()
      }
    },
    /**
     * Game view (G), which a sequence turns on while the view looks through its camera
     * cuts: the grid, the player's aids, the outline and the handles go. The markers of cameras
     * and lamps are left to the eye drawing the view to hide (`Camera.hidden`, `markers`).
     */
    setGameView(on: boolean) {
      if (on === gameView) return
      gameView = on
      applyAids()
    },
    /** The editor's own bodies — cameras, lamps, player starts — which no game ever draws. */
    markers: () => markersIn(root),
    setMode(mode: GizmoMode) {
      if (mode === gizmoMode) return
      gizmoMode = mode
      if (mode !== 'select') for (const one of gizmos()) one.setMode(mode)
      refreshSelection()
      world.invalidate()
    },
    setSpace(space: GizmoSpace) {
      if (space === gizmoSpace) return
      gizmoSpace = space
      // Held back mid-drag, as ADS does: the drag measured its start in the old frame.
      if (anyDragging()) return
      for (const one of gizmos()) one.setSpace(space)
      // The pivot of several turns with the anchor in the local frame, and squares up in the world.
      refreshSelection()
      world.invalidate()
    },
    /** AI Desktop Studio's surface snap: whether a move lays what it carries on what is under it. */
    setSurfaceSnap(on: boolean, align: boolean, offset: number) {
      surfaceSnap = { on, align, offset }
    },
    /** What a drag of the handles is rounded to; an absent step leaves that motion free. */
    setSnap(snap: TransformSnap) {
      gizmoSnap = snap
      for (const one of gizmos()) one.snap = snap
    },
    /** The most room the handles take, in ADS's units (`three.gizmoSize`); applied at once. */
    setHandleSize(size: number) {
      if (size === handleSize) return
      handleSize = size
      for (const one of gizmos()) fitHandleSize(one)
    },
    /** One view or the four of a modelling package (ADS's `setQuadView`). */
    setLayout(layout: PaneLayout) {
      if (layout !== 'single') projection.alone(false)
      quad.setLayout(layout)
      // The quad layout hands the world its own eye back: a flat main view takes it again.
      projection.alone(layout === 'single')
    },
    /** ADS's projection of the main view: perspective, or orthographic keeping the view still. */
    setProjection(kind: Projection) {
      projection.set(kind)
    },
    /** What each of the four views shows (ADS's `setPaneViews`). */
    setPaneViews(views: readonly PaneView[]) {
      quad.setPaneViews(views)
    },
    /**
     * Every view drawn now, the first one first: its rectangle of the canvas (null for the whole)
     * and its eye. Read at each frame: the layout and the rectangles change with no event.
     */
    panes(): PaneSurface[] {
      return quad.surfaces()
    },
    /** The world ray through a point of the viewport, as the view under it draws it. */
    rayAt(x: number, y: number) {
      return quad.rayAt(x, y)
    },
    /** What a viewport point lands on: the scene, the cameras' and lamps' bodies passed by. */
    sceneryAt(x: number, y: number) {
      return world.raycast(quad.rayAt(x, y), { skip: passedBy() })
    },
    /** The engine's statistics panel and frame profiling. */
    setDebug(stats: boolean, debug: boolean) {
      if (stats === statsShown && debug === world.diagnostic.debug) return
      statsShown = stats
      world.diagnostic.debug = debug
      showEngineStats(world, stats)
    },
    /** The sky module as the engine resolved it: each part and every field with its value. */
    skyState() {
      return readableSkyState(world.modules.state('sky'))
    },
    /** The last frame's numbers, as the engine reports them. */
    metrics() {
      return lastMetrics
    },
    /** Hears the size the image is drawn at change: the frame budget, a resize, the quality. */
    onRenderSize: resized.on,
    /** Hears an object built anew take its actor's place — a model compiled again, or drawn by the
     *  built world now —, or a look put on, the level unchanged: `objectOf` may answer anew. */
    onLanded: landings.on,
    /** How the surfaces are drawn: the studio's display modes (`displayMode.ts`). */
    setDisplay(mode: DisplayMode) {
      display.setMode(mode)
      showDiagnostic()
    },
    /** The HLOD stage the view shows: a level wherever it reaches, or one actor's stand-in. */
    setHlodView: hlodViewer.show,
    /** The levels the actor `id` has a stand-in at in the chain the world draws now. */
    hlodLevelsOf: hlodViewer.levelsOf,
    /** The scene's built HLOD drawn in place of its model actors, or none. */
    showBuiltWorld: builtWorld.show,
    /** The scene's engine settings were written on the world: the view's streaming goes over. */
    settingsApplied: streaming.settingsApplied,
    /** One of the engine's diagnostic views (`beauty` is the lit image). */
    setDiagnostic(mode: string) {
      diagnosticAsked = mode
      showDiagnostic()
    },
    setGridVisible(visible: boolean) {
      if (visible === gridShown) return
      gridShown = visible
      grid.setVisible(visible && !inGameView())
      world.invalidate()
    },
    /**
     * Lights a model looked at alone, as its preview is (`studioLights`): the view's own sun and
     * fill, never the document's — a model holds no light of the scene it goes into.
     */
    lightAsStudio() {
      scene.add(studioLights(engine, MODEL_LIGHT))
      world.invalidate()
    },
    placeCamera,
    /**
     * Where a viewport point's ray meets the ground (the grid, y = 0), through the view under it,
     * or `null` when it looks up at the sky: what a drop on empty space lands on, right
     * under the cursor.
     */
    groundAt(x: number, y: number): Vec3 | null {
      const ray = quad.rayAt(x, y)
      const along = groundDistance(ray)
      if (along === null) return null
      const { origin, direction } = ray
      return [round(origin.x + direction.x * along), 0, round(origin.z + direction.z * along)]
    },
    cameraPose(): { position: Vec3; target: Vec3 } {
      const { position: p, target: t } = projection.pose()
      return {
        position: [round(p.x), round(p.y), round(p.z)],
        target: [round(t.x), round(t.y), round(t.z)],
      }
    },
    /** Frames the selection, or the whole level when nothing is selected. */
    frame(ids: readonly string[]) {
      const box = engine.math.box3()
      const objects = ids.length ? ids.map(id => levelSync.objectOf(id)) : [root]
      for (const object of objects) {
        if (!object) continue
        const own = engine.math.box3().setFromObject(object)
        // A node picked that draws nothing — a bone, an empty group — is framed on where it stands.
        if (own.isEmpty() && ids.length)
          own
            .expandByPoint(object.getWorldPosition(engine.math.vector3()))
            .expandByScalar(EMPTY_FRAME)
        box.union(own)
      }
      if (box.isEmpty()) return
      const seen = projection.pose()
      const direction = framingSideOf(seen.position, seen.target)
      // The camera's lens and the canvas's shape: the engine frames a square at its default lens.
      const pose = engine.pose.fromBounds(box, {
        direction,
        fov: main.fov,
        aspect: pictureAspect(canvas, world.viewport),
      })
      placeCamera(asVec3(pose.position), asVec3(pose.target))
    },
    /** Settles once every model asked for so far has loaded, or failed (which the log reports). */
    idle: levelSync.idle,
    async screenshot(width = 1280, height = 720, type: 'image/png' | 'image/jpeg' = 'image/png') {
      // Right after an open or an edit, the world may still be starting and models loading.
      await world.ready
      await levelSync.idle()
      grid.setVisible(false)
      rigAids.setVisible(false)
      bounds?.setVisible(false)
      // The cameras', lamps' and other editor actors' bodies, as ADS hides its markers from a shot.
      const markers = markersIn(root).filter(marker => marker.visible)
      for (const marker of markers) marker.visible = false
      for (const one of gizmos()) one.detach()
      outline.objects = []
      try {
        return await engine.capture.surface(world, { width, height, type })
      } finally {
        for (const marker of markers) marker.visible = true
        applyAids()
      }
    },
    dispose() {
      // A rebuild still on its way is dropped, not placed in a world that is going.
      levelSync.stop()
      stopWatching()
      stopFiles()
      surface.removeEventListener('pointerdown', noteAlt, { capture: true })
      surface.removeEventListener('pointerdown', press)
      surface.removeEventListener('pointerdown', armMarquee)
      surface.removeEventListener('pointerup', release)
      window.removeEventListener('pointermove', moveMarquee)
      window.removeEventListener('pointermove', notePressMove)
      window.removeEventListener('pointerup', endMarquee)
      window.removeEventListener('pointercancel', dropMarquee)
      dropMarquee()
      display.dispose()
      navigation.dispose()
      viewsWanted = false
      for (const view of worldViews) view.dispose()
      rigAids.dispose()
      lightMarkers.dispose()
      offPalette()
      projection.dispose()
      quad.dispose()
      for (const one of gizmos()) one.dispose()
      // A look landing later draws nothing more.
      synced = null
      // Its post-process material files let go: their wearers would outlive the world.
      post.undo()
      // Its level's objects let go, each with what it wears and read for itself: `disposeWorld`
      // destroys no node, so a mesh's material file wearer would outlive the world.
      levelSync.clear()
      levelSky.dispose()
      disposeWorld(world)
    },
  }
}

export type Viewport = ReturnType<typeof createViewport>

/** How far round a node that draws nothing a frame on it reaches, in metres. */
const EMPTY_FRAME = 0.25
const GRID_HALF = 50
const GRID_MAJOR = 10

/** The floor grid: a line every metre, a stronger one every ten, the X and Z axes in colour. */
function editorGrid(world: World) {
  const minor: number[] = []
  const major: number[] = []
  for (let i = -GRID_HALF; i <= GRID_HALF; i++) {
    if (i === 0) continue
    const into = i % GRID_MAJOR === 0 ? major : minor
    into.push(i, 0, -GRID_HALF, i, 0, GRID_HALF, -GRID_HALF, 0, i, GRID_HALF, 0, i)
  }
  const handles = [
    world.guides.lines({ positions: minor, color: '#45484e', width: 1 }),
    world.guides.lines({ positions: major, color: '#5c6068', width: 1 }),
    world.guides.lines({
      positions: [-GRID_HALF, 0, 0, GRID_HALF, 0, 0],
      color: AXIS_COLOR.x,
      width: 1.5,
    }),
    world.guides.lines({
      positions: [0, 0, -GRID_HALF, 0, 0, GRID_HALF],
      color: AXIS_COLOR.z,
      width: 1.5,
    }),
  ]
  return {
    setVisible(on: boolean) {
      for (const handle of handles) handle.setVisible(on)
    },
  }
}

/** At most a thousand boxes of 24 numbers: an eighth of the vertices the guides may hold. */
const BOUNDS_CEILING = 24_000
/** The ink of the Bounds show flag's boxes: a bright blue. */
const BOUNDS_INK = '#4848ff'
/** `postKey` while Post Processing is off: no level's settings serialise to it. */
const POST_OFF = 'off'
/** How far above an actor its fall to the floor starts: clear of the face it stands on. */
const FLOOR_LIFT = 0.01
const IDENTITY_TURN: Quat = { x: 0, y: 0, z: 0, w: 1 }
/** Metres ahead of a piloted actor the view looks at: where an orbit would turn about. */
const PILOT_REACH = 5
/** The kinds that rest on the floor by their lowest point; the others rest by their origin. */
const RESTS_ON_ITS_BOX: ReadonlySet<string> = new Set([
  'mesh',
  'model',
  'group',
  'trigger',
  'audioVolume',
])

/** The level's sky as the Fog show flag leaves it. */
const skyInView = ({ settings }: Level, fog: boolean) =>
  fog ? settings.sky : skyWithoutFog(settings.sky)

function asVec3(value: unknown): Vec3 {
  if (Array.isArray(value)) return [Number(value[0]), Number(value[1]), Number(value[2])]
  const v = value as { x: number; y: number; z: number } // a Vector3-like pose field
  return [v.x, v.y, v.z]
}
