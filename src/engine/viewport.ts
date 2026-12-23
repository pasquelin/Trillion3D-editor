import type {
  Camera,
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
import { sceneBuilt } from '@/model/sceneBuilt'
import { firstUp } from '@/runtime/actors'
import { actorIdOf, applyTransform, type AssetSource } from '@/runtime/build'
import { createLevelSync } from '@/runtime/levelSync'
import { holderOf } from '@/runtime/mounts'
import { createStandIns } from '@/runtime/standIns'
import { kernelFailure } from '@/runtime/bloomKernel'
import { createPost } from '@/runtime/post'
import { createCameraFocus } from '@/runtime/cameraFocus'
import { createFocusPlanes } from '@/runtime/focusPlane'
import { createCaptureMarks, recapture } from '@/runtime/cubeCaptures'
import { createFogCages } from '@/runtime/fogSpheres'
import { createMirrorMarks } from '@/runtime/planarReflections'
import type { PaintedSkies } from '@/runtime/sky/hungPanorama'
import { createLevelSky } from '@/runtime/sky/levelSky'
import { readableSkyState } from '@/runtime/sky/skyDress'
import { currentScheme } from '@/stores/bindings'
import { noteKernel } from '@/stores/bloomKernels'
import { useEditorStore, writeLog } from '@/stores/editor'
import { listeners } from '@/helpers/listeners'
import { changedMembers } from '@shared/collections'
import { DEFAULT_SETTINGS } from '@shared/domain/settings'
import { messageOf } from '@shared/guards'
import { showEngineStats, watchFrames } from './frameReadout'
import {
  filmCameraAsked,
  followProjectModules,
  onProjectModules,
  projectModules,
} from './openProjectModules'
import { closeViewport } from './viewportClose'
import { openEditorWorld, type EditorWorldFor } from './engineSettings'
import { cineLoaded, type Engine } from './loadEngine'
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
import { attachNavigation, type Navigation } from './navigation'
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
import { isSeeThrough, markerOutlines, markersIn, markerTokens } from './markerPaint'
import { createRigAids, rigAidsOf, rigAidsSelected, type Placed } from './rigAids'
import { drawsNode, isolating, NOTHING_ISOLATED, type Isolation } from '@/engines/scene/isolation'
import { DEFAULT_SHOW_FLAGS, VOLUME_KINDS, type ShowFlags } from '@/features/viewport/showFlags'
import { AXIS_COLOR, boxEdges, skyWithoutFog } from './viewAids'
import { surfaceLift, surfaceRayFrom, surfaceTurn } from './surfaceSnap'
import { worldSight, type Sight } from './sight'
import { currentViewport } from './viewportRegistry'
import { conjugate, multiply, type Quat, type V3 } from '@shared/vec3'
import { sayWorldFaults } from './worldFaults'
import { underWay, worldSettled } from '@/runtime/worldWork'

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
  /**
   * A click on a sequence's stand-in, in an eye that draws them (a sequence's view, its stage):
   * picks the actor the sequence shown carries, and answers whether it does — another's (a
   * sub-sequence's) is empty space. Absent, every stand-in is passed by as empty space.
   */
  onPickSpawn?(id: string): boolean
  /**
   * The handles let go of the stand-in picked (`setSpawnPicked`) after moving it: where it stood
   * as they took it and where it landed, for the sequence to key what moved, or to move its place
   * at rest. Answers whether it wrote the sequence, which draws it again; nothing written, the
   * stand-in goes back where it stood, where the sequence holds it at the head.
   */
  onMoveSpawn?(id: string, from: Transform, to: Transform): boolean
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
  /** The view is an avatar's own tab: its root stands where its Player Start will (`rigAidsOf`). */
  avatar: boolean
  /** The view is a model's own tab: what a click picks follows its mode (`modeShows`). */
  model: boolean
  /** The level document the view shows (`stores/level`): what tells one tab's view from another's. */
  document: string
  /**
   * The world is a sequence's own stage (`useStageViewport`), no scene's: its own eye draws the
   * sequence's stand-ins, which a scene's tab leaves to the sequence's view of it.
   */
  stage?: boolean
}

const round = (value: number) => Math.round(value * 10000) / 10000

/** An object's raw pose, where a drag found it: what a held axis is put back to. */
type Pose = Record<AxisLock['channel'], { x: number; y: number; z: number }>

/**
 * One eye of a scene's world: the world's own view, or one drawn into another canvas
 * (`addView`) — what it draws through, how its camera is moved, the pointer over it.
 */
type Eye = {
  canvas: HTMLCanvasElement
  sight: Sight
  /** The editor's own perspective eye of the view, whatever it draws through now. */
  own: Camera
  projection: ReturnType<typeof createMainProjection>
  navigation: Navigation
  /** Its panes, the first one first: one, or the quad layout's four. */
  surfaces(): PaneSurface[]
  /** The world ray through a point of its canvas, as the pane under it draws it. */
  rayAt(x: number, y: number): ReturnType<Engine['canvasRay']>
  /** What it never draws: the sequence's stand-ins, for the scene's own tab. */
  unseen: readonly Object3D[]
  /** The rectangle dragged over it, in its CSS pixels, or `null`. */
  onMarquee(box: ScreenBox | null): void
  /** Its handles, one per pane, each drawn in its own and reading the pointer there. */
  handles(): TransformControls[]
  /** Whether it looks through a sequence's camera cut: its handles hold nothing meanwhile. */
  aside: boolean
  /** Lets go of its navigation, its projection, the pointer over it, and what it alone holds. */
  close(): void
  /** ADS's frame follow: where the followed selection's centre stood, and which one it was. */
  followed: { centre: V3; ids: string } | null
  /** Pilot: the actor its camera carries, the one undo step its moves share, and the pose last
   *  written to it. */
  pilot: { id: string; gesture: string; pose: string } | null
  /** The lens the editor asked of it: a change only is written. */
  lensAsked: { fov: number | null; near: number | null }
}

/** What an eye is made of: the rest — its projection, its navigation, its state — is made for it. */
type EyeSpec = Pick<
  Eye,
  'canvas' | 'sight' | 'own' | 'surfaces' | 'rayAt' | 'unseen' | 'onMarquee' | 'handles'
>

const poseOf = ({ position: p, rotation: r, scale: s }: Object3D): Pose => ({
  position: { x: p.x, y: p.y, z: p.z },
  rotation: { x: r.x, y: r.y, z: r.z },
  scale: { x: s.x, y: s.y, z: s.z },
})

/** A world made for no project and no level: a new scene's settings, the engine's own. */
const NO_SETTINGS: EditorWorldFor = { project: null, level: null }

export function createViewport(
  engine: Engine,
  canvas: HTMLCanvasElement,
  assets: AssetSource,
  events: ViewportEvents,
  made: EditorWorldFor = NO_SETTINGS,
) {
  // Made with the project's and the level's settings, as the engine's preparation was asked
  // (`prepareEngineAtStart`) and the player makes its own (`gameSettings`): what was compiled is
  // what it draws with, and its settings followed find nothing to write until they change.
  const world: World = openEditorWorld(options => engine.createWorld(canvas, options), made)
  // Every gesture is the editor's own (`navigation.ts`): `none` is the engine's word for a page
  // that poses the camera itself.
  world.controls.kind = 'none'
  const stopWatching = watchFrames(world, engine)
  // Its loading's faults in the Output Log: no engine indicator says them over the view.
  const viewName =
    (made.reference && 'The reference image') ||
    (events.avatar && 'The avatar view') ||
    (events.model && 'The model view') ||
    (events.stage && 'The sequence stage') ||
    'The scene view'
  const stopFaults = sayWorldFaults(world, viewName, text => writeLog('error', 'viewport', text))
  // The editor's own tools whatever the project says: its guides and handles, and the measure of
  // this machine its view's Auto quality reads (`keeps`); the selection's outline, drawn by the
  // engine's effects, kept while the project switches the effects off, its bloom, depth of field
  // and motion blur gone (`keepsParts`).
  const stopModules = followProjectModules(world, {
    keeps: ['guides', 'benchmark'],
    keepsParts: { effects: ['outline'] },
  })
  const { scene } = world
  /** The editor's own eye. The first pane of the quad layout may look through a side instead. */
  const main = world.camera
  const root = engine.object.group()
  root.name = 'Level'
  scene.add(root)
  /**
   * A sequence's stand-ins (its spawnables), drawn by the sequence's own view alone (`addView`):
   * every eye of the scene's own tab leaves them out (`Camera.hidden`), and its clicks, drops and
   * framing pass them by. A sequence's stage draws them in its own eye: it is the sequence's view.
   */
  const standInRoot = engine.object.group()
  standInRoot.name = 'Sequence stand-ins'
  root.add(standInRoot)
  const unseenByScene: readonly Object3D[] = events.stage ? [] : [standInRoot]
  main.hidden = unseenByScene
  const levelSky = createLevelSky(engine, world, {
    assets,
    warn: text => writeLog('warning', 'engine', text),
    watch: events.watchSky,
    painted: events.paintedSkies,
  })
  /** What a ray through the level passes by, `extra` with it: the editor's bodies, and the
   *  sequence's stand-ins, which nothing of the level lands on. */
  const passedBy = (...extra: Object3D[]): Object3D[] => [...extra, ...markersIn(root), standInRoot]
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
  /** Actors in no scene file, built for a sequence's preview (its spawnables), each dressed by the
   *  display mode as it comes and as its model lands. */
  const standIns = createStandIns({
    engine,
    scene,
    parent: standInRoot,
    assets,
    options: { editor: true, world },
    landed: () => display.refresh(),
  })
  const display = createDisplay(engine, world, root, {
    group: standInRoot,
    standing: standIns.standing,
  })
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
  /**
   * The level to the terrain's and the foliage's views as the project's modules build it
   * (`sceneBuilt`): no landscape while it switches the terrain off, no placed foliage while it
   * switches the foliage off, the scene kept whole: the very object `syncLevel` builds the scene's
   * objects from, made once for both.
   */
  const syncWorldViews = (level: Level) => {
    const built = sceneBuilt(level, projectModules())
    for (const view of worldViews) view.sync(built)
  }
  const worldViewsMade = Promise.all([import('./terrainBrush'), import('./foliageView')])
    .then(([{ createTerrainView }, { createFoliageView }]) => {
      if (!viewsWanted) return
      // A brush aims through the view it is pressed in, any pane of the quad layout.
      const viewRay = (x: number, y: number) => quad.rayAt(x, y)
      // A reference image's world and a sequence's stage stand beside their document's own view.
      const document = made.reference || events.stage ? null : events.document
      const terrain = createTerrainView(engine, world, canvas, root, scene, viewRay, document)
      worldViews.push(
        terrain,
        createFoliageView(engine, world, canvas, root, scene, viewRay, terrain.layers, document),
      )
      if (synced) syncWorldViews(synced)
    })
    // A dev server restarted under the page, a chunk gone after a new build: said, not silent.
    .catch((error: unknown) =>
      writeLog('error', 'engine', `Terrain and foliage cannot be shown: ${messageOf(error)}`),
    )
  underWay(world, worldViewsMade)
  // A picture saved — by the image editor, an agent, an import — or painted and not saved yet
  // shows at once on what wears it: a mesh's own maps, a terrain's ground; a model compiled again
  // is loaded again. A material file's pictures are `materialLive`'s.
  const stopFiles = events.watchFiles((path, exact) => {
    levelSync.fileChanged(path, exact)
    for (const view of worldViews) view.fileChanged?.(path)
    post.pictureChanged(path)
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
  const post = createPost(engine, world, assets, (path, reading, why = '') => {
    noteKernel(path, reading)
    if (reading === 'failed') writeLog('warning', 'engine', kernelFailure(path, why))
  })
  let postKey: string | null = null
  // A sequence's camera cut that focuses lays its focus over the level's (`focusThrough`).
  const focus = createCameraFocus(engine, post)
  /** The eye whose camera's focus the world's depth of field takes now. */
  let focusedBy: Eye | null = null
  // A cinema camera's focus plane, where it focuses before each frame: a sequence's cut's as its
  // tab previews it (`lendFocus`), the one a view looks through where its focus has eased to.
  const focusPlanes = createFocusPlanes(engine, root, levelSync.objectOf, world, focus.focused)
  world.beforeFrame(() => focusPlanes.place())
  const fogCages = createFogCages(levelSync.objectOf, standIns.standing)
  world.beforeFrame(() => fogCages.place())
  const captureMarks = createCaptureMarks(levelSync.objectOf, standIns.standing)
  world.beforeFrame(() => captureMarks.place())
  // Nor does a mirror show what this view hides of itself: a sequence's stand-ins.
  const mirrorMarks = createMirrorMarks(levelSync.objectOf, () => [
    ...markersIn(root),
    ...unseenByScene,
  ])
  world.beforeFrame(() => mirrorMarks.place())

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
  /** Every eye, the world's own first (`mainEye`), then the views of other canvases (`addView`). */
  const eyes: Eye[] = []
  const gizmos = (): TransformControls[] => eyes.flatMap(eye => eye.handles())
  const anyDragging = (): boolean => gizmos().some(one => one.dragging)

  /**
   * ADS's « Taille des poignées » (`three.gizmoSize`): the handles' scale (`TransformControls`
   * size), the most they take.
   */
  let handleSize = DEFAULT_SETTINGS.three.gizmoSize
  const heldBox = engine.math.box3()
  const span = engine.math.vector3()
  const eyeAt = engine.math.vector3()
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
    camera.getWorldPosition(eyeAt)
    camera.getWorldDirection(ahead)
    held.getWorldPosition(spot)
    // The MODE decides how far the outermost handle stands: a ring reaches further than an arrow.
    const factor = screenFactor(camera, eyeAt, spot)
    const size = gizmoSizeFor(handleSize, heldRadius(heldBox, span), factor, gizmoMode)
    const share = handleShareOf(size, factor, gizmoMode, viewHeightAt(camera, eyeAt, ahead, spot))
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
  /** Game view (`scene.gameView`): the image as the game shows it, no grid, no handles, no aids. */
  let gameView = false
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

  /** The actor of its own a sequence previewed here has picked (`setSpawnPicked`), or null. */
  let spawnPicked: string | null = null
  /**
   * Its stand-in, held as the selection is while nothing of the level is selected — and while it
   * is in the world: out of it (its Spawned track, or the one it hangs on out), it hangs from
   * nothing that reaches the view, and nothing holds it.
   */
  const pickedStandIn = (): Object3D | null => {
    const standing =
      spawnPicked !== null && selection.size === 0 ? standIns.objectOf(spawnPicked) : null
    return standing && firstUp(standing, up => up === standInRoot) ? standing : null
  }
  /** Where the stand-in picked stood as the handles took it: what a drag of it moved from. */
  let spawnTaken: Transform | null = null
  /** What the handles carry in the drag under way, none between two drags. */
  let carriedNow: ReadonlySet<Object3D> = NOTHING_CARRIED

  const selectedObjects = (): Object3D[] => {
    const standing = pickedStandIn()
    if (standing) return [standing]
    return chosen()
      .list.map(id => levelSync.objectOf(id))
      .filter((o): o is Object3D => o !== null)
  }
  /** Where an actor hangs: under its parent actor, on its mount where it has one (an arm camera's
   *  socket, a camera rail's mount), or the level's root — never the bare scene. */
  const parentObjectOf = (id: string): Object3D => {
    const parentId = levelSync.actorOf(id)?.parentId
    const parent = parentId ? levelSync.objectOf(parentId) : null
    return parent ? holderOf(parent) : root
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
    const objects = carried.map(one => one.object)
    carriedNow = new Set(objects)
    gesture = `move:${anchor.id}:${++gestureSerial}`
    // A sequence's stand-in is no actor of the level: what it moved is keyed as the drag lets go,
    // and the level's objects are left be — one of them may share its id.
    spawnTaken = object === pickedStandIn() ? transformOf(object) : null
    // Held, every one: the document follows the objects until the drag lets go.
    if (!spawnTaken) for (const { id } of carried) levelSync.hold(id, true)
    // Held first: the copies join the level while the originals are already the drag's.
    if (altPressed && !spawnTaken) events.onDuplicateDrag([...grabbed.keys()], gesture)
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
    // A pivot's selection is reported once, on release, as ADS does: one drag, one undo — and so
    // is a stand-in's, one key.
    if (!object || !id || !gesture || object === pivot || spawnTaken) return
    keepHeld(object, id)
    events.onMove(new Map([[id, transformOf(object)]]), gesture)
  }
  function letGo(handles: TransformControls) {
    const object = handles.object
    const ended = gesture
    const ids = [...grabbed.keys()]
    gesture = null
    const from = spawnTaken
    spawnTaken = null
    if (object === pivot) releaseSelection(ended)
    else {
      const id = object ? actorIdOf(object) : null
      if (object && id && from) {
        // Written nowhere — every channel it moved keyed, Auto Key off —, nothing draws it again.
        if (!(dragged && events.onMoveSpawn?.(id, from, transformOf(object))))
          applyTransform(object, from)
      } else if (object && id && ended) events.onMove(new Map([[id, transformOf(object)]]), ended)
    }
    if (!from)
      for (const id of ids) {
        levelSync.hold(id, false)
        levelSync.settled(id)
      }
    grabbed = new Map()
    carriedNow = NOTHING_CARRIED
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
        if (actor && moved) applyTransform(moved, actor.transform)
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

  /** What the level shows, for the marquee: its actors, a group by its origin alone. */
  let shown: { id: string; atOrigin: boolean }[] = []

  /** How a pane's camera sees the world: what a point is projected on its rectangle by. */
  const paneView = (eye: Eye, { camera: seen, rect }: PaneSurface): CameraView => {
    const camera = seen()
    return {
      ...cameraPoseOf(camera),
      fov: camera.fov,
      near: camera.near,
      orthographic:
        camera.projection === 'orthographic'
          ? (camera.top - camera.bottom) / camera.zoom
          : undefined,
      width: rect?.width ?? eye.canvas.clientWidth,
      height: rect?.height ?? eye.canvas.clientHeight,
    }
  }

  /** The skeleton's stretches as a pane sees them: each bone's joint and its child's. */
  const bonesOnScreen = (eye: Eye, pane: PaneSurface): BoneOnScreen[] => {
    if (!synced) return []
    const view = paneView(eye, pane)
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
  const screenBodies = (eye: Eye, pane: PaneSurface): ScreenBody[] => {
    const view = paneView(eye, pane)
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

  /** On the chord the navigation scheme gives it, and the walk's in a flat view. */
  const marqueeAllowed = (eye: Eye, event: PointerEvent, pane: PaneSurface): boolean => {
    const editor = useEditorStore.getState()
    return (
      event.button === 0 &&
      event.pointerType !== 'touch' &&
      !anyDragging() &&
      !eye.navigation.navigating &&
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

  /** Picks under a point of an eye's canvas, read in the pane's rectangle through its camera. */
  const pickAt = async (eye: Eye, pane: PaneSurface, x: number, y: number, additive: boolean) => {
    const mode = useEditorStore.getState().mode
    // A model's skeleton and motions pick its bones, which no ray meets: by the screen instead.
    if (events.model && showsBones(mode)) {
      events.onPick(
        boneAt(bonesOnScreen(eye, pane), {
          x: x - (pane.rect?.x ?? 0),
          y: y - (pane.rect?.y ?? 0),
        }),
        additive,
      )
      return
    }
    // The point stays the canvas's: the engine reads it in the pane's rectangle itself.
    const ray = engine.canvasRay(
      pane.camera(),
      eye.canvas,
      { x, y },
      undefined,
      pane.rect ?? undefined,
    )
    // What the eye does not draw is no pick: the scene's own tab passes a stand-in by.
    const hit = await world.raycast(ray, {
      objects: [root],
      skip: [...markerOutlines(root), ...eye.unseen],
    })
    const id = hit ? actorIdOf(hit.object) : null
    // A stand-in the eye draws is the sequence's own, picked as such; another's is empty space.
    // Told by where it hangs: an actor of the scene may share its id.
    const standIn = hit !== null && firstUp(hit.object, up => up === standInRoot) !== null
    if (id && standIn && events.onPickSpawn) {
      if (!events.onPickSpawn(id)) events.onPick(null, additive)
      return
    }
    // A model's mesh lists its parts alone: a bone there is no pick.
    const shows = modeShows(mode, events.model)
    const actor = id ? levelSync.actorOf(id) : null
    events.onPick(actor && (!shows || shows(actor)) ? id : null, additive)
  }

  /**
   * The pointer over one eye, heard on what holds its canvases, whichever pane a press lands in:
   * a click picks in the pane it lands in, through that pane's camera (ADS's `cameraInHand`), and
   * a rectangle selects what it crosses (AI Desktop Studio's `SceneRendererMarquee.ts`). Answers
   * what stops hearing it.
   */
  const hearPointer = (eye: Eye): (() => void) => {
    /** What holds its canvases: the pointer is read here, whichever pane it lands in. */
    const surface = eye.canvas.parentElement ?? eye.canvas
    /** The view a pointer event landed in: the rectangle of the canvas under it, and its eye. */
    const paneOf = (event: MouseEvent): PaneSurface | null =>
      event.target !== eye.canvas
        ? null
        : (eye
            .surfaces()
            .find(pane => !pane.rect || inRect(pane.rect, event.offsetX, event.offsetY)) ?? null)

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
    const movesNow = (): number => eye.navigation.moves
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
      if (
        pressed &&
        !withinClick(event.clientX - pressed.client.x, event.clientY - pressed.client.y)
      )
        pressed.strayed = true
    }
    const release = (event: PointerEvent) => {
      const from = pressed
      const pane = paneOf(event)
      pressed = null
      if (!from || from.strayed || !pane || movesNow() !== from.moves) return
      if (!wasClick(from, { x: event.offsetX, y: event.offsetY })) return
      void pickAt(eye, pane, event.offsetX, event.offsetY, marqueeAdds(event, spendsCtrl(event)))
    }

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

    /** What letting go now would select: added to the selection when extending, else alone. */
    const marqueeTakes = (held: NonNullable<typeof marquee>): string[] =>
      idsTouching(boxBetween(held.from, held.to), (held.bodies ??= screenBodies(eye, held.pane)))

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
      eye.onMarquee(null)
      refreshSelection()
      world.invalidate()
    }

    const armMarquee = (event: PointerEvent) => {
      const pane = paneOf(event)
      if (!pane || !marqueeAllowed(eye, event, pane)) return
      const drawn = eye.canvas.getBoundingClientRect()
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
        if (wasClick(now.from, now.to)) return eye.onMarquee(null)
        const { x, y } = now.offset
        eye.onMarquee(
          boxBetween(
            { x: now.from.x + x, y: now.from.y + y },
            { x: now.to.x + x, y: now.to.y + y },
          ),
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

    surface.addEventListener('pointerdown', noteAlt, { capture: true })
    surface.addEventListener('pointerdown', press)
    surface.addEventListener('pointerdown', armMarquee)
    surface.addEventListener('pointerup', release)
    window.addEventListener('pointermove', moveMarquee)
    window.addEventListener('pointermove', notePressMove)
    window.addEventListener('pointerup', endMarquee)
    window.addEventListener('pointercancel', dropMarquee)
    return () => {
      surface.removeEventListener('pointerdown', noteAlt, { capture: true })
      surface.removeEventListener('pointerdown', press)
      surface.removeEventListener('pointerdown', armMarquee)
      surface.removeEventListener('pointerup', release)
      window.removeEventListener('pointermove', moveMarquee)
      window.removeEventListener('pointermove', notePressMove)
      window.removeEventListener('pointerup', endMarquee)
      window.removeEventListener('pointercancel', dropMarquee)
      dropMarquee()
    }
  }

  /**
   * An eye of the world, made from what sets it apart: its projection, its navigation — moved by
   * the preset's gestures — and the pointer over it heard. `close` runs `before` while all of it
   * still stands, lets them go, then runs `after`.
   */
  const eyeOf = (
    spec: EyeSpec,
    { before = () => {}, after = () => {} }: { before?: () => void; after?: () => void } = {},
  ): Eye => {
    const { canvas: on, sight, unseen } = spec
    let open = true
    const eye: Eye = {
      canvas: on,
      sight,
      own: spec.own,
      projection: createMainProjection(engine, sight, on, unseen),
      navigation: attachNavigation(engine, world, on, {
        root,
        // The cameras' focus planes, seen through: their group stands from the viewport's start.
        unseen: [...unseen, ...markersIn(root).filter(isSeeThrough)],
        // Its own rectangle: the whole canvas, or the first pane of the quad layout.
        area: () => sight.viewport ?? null,
        objectOf: levelSync.objectOf,
        selection: () => chosen().list,
        sight,
        edited: () => currentViewport()?.navigation === eye.navigation,
      }),
      surfaces: spec.surfaces,
      rayAt: spec.rayAt,
      unseen,
      onMarquee: spec.onMarquee,
      handles: spec.handles,
      aside: false,
      close() {
        if (!open) return
        open = false
        before()
        unhear()
        eye.navigation.dispose()
        eye.projection.dispose()
        after()
      },
      followed: null,
      pilot: null,
      lensAsked: { fov: null, near: null },
    }
    const unhear = hearPointer(eye)
    return eye
  }

  /**
   * What `root` holds that an eye draws, as one box: the level, a stand-in where it is seen — never
   * what one sees it through (the cameras' focus planes, a kilometre across at a lens's default
   * focus), which the engine's box would count, hidden or not.
   */
  const levelBox = (unseen: readonly Object3D[]) => {
    const box = engine.math.box3()
    const part = engine.math.box3()
    for (const child of root.children)
      if (!unseen.includes(child) && !isSeeThrough(child)) box.union(part.setFromObject(child))
    return box
  }

  const quad = createQuadView(engine, world, canvas, {
    levelSize() {
      const box = levelBox(unseenByScene)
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
    unseen: unseenByScene,
  })

  /** The world's own view: the scene's tab, the whole canvas or the quad layout's four views. */
  const mainEye = eyeOf({
    canvas,
    sight: worldSight(world),
    own: main,
    surfaces: () => quad.surfaces(),
    rayAt: (x, y) => quad.rayAt(x, y),
    unseen: unseenByScene,
    onMarquee: events.onMarquee,
    handles: () => [gizmo, ...paneGizmos.values()],
  })
  eyes.push(mainEye)

  /** The HLOD level an eye forces, and every model drawn whole while nothing stands in. */
  const streaming = createEditStreaming(world, { gameView: () => gameView })
  const hlodViewer = createHlodViewer(world, streaming)

  const refreshSelection = () => {
    const objects = gameView ? [] : selectedObjects()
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
    // A stand-in is held by the eyes that draw it alone: a sequence's own view, its stage.
    const standIn = held !== null && held === pickedStandIn()
    for (const eye of eyes) {
      // A view looking through a camera cut holds nothing: its eye is the cut's.
      const wanted = eye.aside || (standIn && eye.unseen.includes(standInRoot)) ? null : held
      for (const one of eye.handles()) {
        if (wanted && one.object !== wanted) one.attach(wanted)
        if (!wanted && one.object) one.detach()
        // At once rather than a frame late: an attach and a mode both move where the cap lands.
        fitHandleSize(one)
      }
    }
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
    const hides = isolating(isolation) || !flags.icons || !flags.volumes || gameView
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
      const flag = !gameView && (volume ? flags.volumes : flags.icons)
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
    if (!flags.bounds || gameView) return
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
    grid.setVisible(gridShown && !gameView)
    rigAids.setVisible(!gameView)
    refreshSelection()
    applyVisibility()
    drawBounds()
    world.invalidate()
  }

  /** The world's own passes while Post Processing is off, and where each stood in the chain, in its
   *  order: the bloom and the motion blur, which draw with their defaults once a post lets go. */
  let aside: { pass: EffectPass; at: number }[] = []
  /** The level's exposure, curve, vignette, bloom and depth of field, or none of them. */
  const applyPost = (level: Level) => {
    const nextPost = flags.postProcess ? JSON.stringify(level.settings.post ?? null) : POST_OFF
    if (nextPost === postKey) return
    postKey = nextPost
    if (!flags.postProcess) {
      post.apply(undefined)
      world.toneMapping = 'none'
      world.vignette = 0
      if (aside.length > 0) return
      aside = world.effects.passes.flatMap((pass, at) =>
        pass.kind === 'bloom' || pass.kind === 'motionBlur' ? [{ pass, at }] : [],
      )
      for (const { pass } of aside) world.effects.remove(pass)
      return
    }
    for (const { pass, at } of aside) world.effects.add(pass, at)
    aside = []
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

  /** Which selection is followed: the level's actors, or the stand-in picked — told apart from the
   *  level's, and from another stand-in. */
  const followedKey = (): string => (pickedStandIn() ? `spawn:${spawnPicked}` : chosen().key)
  /** Whether `eye` follows the selection there is: one that never draws the stand-ins follows none
   *  of them (the scene's own tab). */
  const follows = (eye: Eye): boolean => !(pickedStandIn() && eye.unseen.includes(standInRoot))

  /**
   * ADS's `followSelection`, in each eye that follows: the camera and what it looks at shift
   * together by however far the selection moved, so the angle and the distance stay the hand's.
   * Another selection is seated afresh, never leapt to — one an eye does not draw, once it comes
   * back.
   */
  world.onFrame(() => {
    // Measured once a frame, as the first eye that follows asks: every eye sees one selection.
    let centre: V3 | null | undefined
    let ids: string | undefined
    for (const eye of eyes) {
      const held = eye.followed
      if (!held) continue
      ids ??= followedKey()
      if (!follows(eye)) {
        held.ids = ids
        continue
      }
      if (centre === undefined) centre = selectionCentre()
      if (!centre) continue
      if (ids !== held.ids) {
        eye.followed = { centre, ids }
        continue
      }
      const [dx, dy, dz] = [
        centre.x - held.centre.x,
        centre.y - held.centre.y,
        centre.z - held.centre.z,
      ]
      if (dx === 0 && dy === 0 && dz === 0) continue
      eye.projection.shift(dx, dy, dz)
      held.centre = centre
    }
  })

  /** Puts an object where an eye's camera stands, turned as it looks, and reads it back in its
   *  parent's frame. */
  const onCamera = (eye: Eye, id: string, object: Object3D): Transform => {
    const seen = eye.projection.eye()
    seen.updateWorldMatrix(true, false)
    const at = seen.getWorldPosition()
    const turn = seen.getWorldQuaternion()
    scene.attach(object)
    object.position.set(at.x, at.y, at.z)
    object.quaternion.set(turn.x, turn.y, turn.z, turn.w)
    parentObjectOf(id).attach(object)
    return transformOf(object)
  }
  world.onFrame(() => {
    for (const eye of eyes) {
      const { pilot } = eye
      if (!pilot) continue
      const object = levelSync.objectOf(pilot.id)
      // Gone from the level under the camera: there is nothing left to carry.
      if (!object) {
        eye.pilot = null
        useEditorStore.setState({ piloting: null })
        continue
      }
      const { quaternion: q, position: p } = eye.projection.eye()
      const pose = [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map(round).join(',')
      if (pose === pilot.pose) continue
      pilot.pose = pose
      events.onMove(new Map([[pilot.id, onCamera(eye, pilot.id, object)]]), pilot.gesture)
    }
  })

  /** The engine's own lens, what `setLens` gives back for a field left to it. */
  const lensRest = { fov: main.fov, near: main.near }

  /** The open project's game mode, which a scene naming no mode of its own plays. */
  let gameMode: GameMode | undefined

  const syncLevel = (level: Level, nextSelection: readonly string[]) => {
    // A fetch of the film camera that failed — at the project's opening, say — is tried again here
    // rather than at the next module switch alone: lenses, focus planes and lens keys then show.
    if (!cineLoaded()) askCine()
    // The scene as the project's modules build it (`sceneBuilt`): with the animation off, its
    // cameras with no lens and no focus plane, its Sequence Players with no sequence; with the
    // effects off, no focus plane; the views of its terrain and foliage told the same scene
    // (`syncWorldViews`). The scene kept whole.
    const built = sceneBuilt(level, projectModules())
    levelSync.sync(built)
    lightMarkers.dress(level, levelSync.objectOf)
    focusPlanes.sync(built)
    fogCages.sync(built)
    captureMarks.sync(built)
    mirrorMarks.sync(built)
    shown = level.actors
      .filter(actor => actor.visible)
      // A group and a bone stand at their origin: their box would be their children's.
      .map(actor => ({ id: actor.id, atOrigin: actor.kind === 'group' || actor.kind === 'bone' }))
    display.refresh()
    syncWorldViews(level)
    const aids = rigAidsOf(level, placed, world.controls, gameMode, events.avatar)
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
  /** The ask under way, none once it settled: one at a time, asked again after one that failed. */
  let askingCine: Promise<void> | null = null
  /** The film camera a lens is drawn through, asked while the project leaves the animation on. */
  const askCine = () => {
    askingCine ??= filmCameraAsked(engine)
      // Drawn again with it, unless the view went meanwhile (`viewsWanted`, false once disposed).
      .then(() => {
        if (viewsWanted) world.invalidate()
      })
      .catch((error: unknown) =>
        writeLog('error', 'engine', `Camera lenses cannot be shown: ${messageOf(error)}`),
      )
      .finally(() => {
        askingCine = null
      })
  }
  askCine()
  // A module switched off or back on (Edit › Modules, another project) — the animation, the
  // effects, the terrain, the foliage —: the scene and its terrain's and foliage's views built
  // again at once.
  const stopRebuilds = onProjectModules(() => {
    askCine()
    if (synced) syncLevel(synced, [...selection])
  })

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

  /** An eye's own camera placed, whatever it draws through now (a side, the flat projection). */
  const placeCamera = (eye: Eye, position: Vec3, target: Vec3) => {
    eye.own.position.set(...position)
    eye.sight.target.set(...target)
    eye.own.lookAt(...target)
    // A flat view is placed the same: it takes the perspective camera's new placement.
    eye.projection.followMain()
  }

  /**
   * Frames, in an eye, the level's actors `ids` and a sequence's stand-ins `spawns` (where the eye
   * draws them: its view, its stage) — told apart, as they may share an id —, or the whole level
   * it draws when given none.
   */
  const frameIn = (eye: Eye, ids: readonly string[], spawns: readonly string[] = []) => {
    const objects = [
      ...ids.map(id => levelSync.objectOf(id)),
      ...spawns.map(id => standIns.objectOf(id)),
    ]
    const box = objects.length ? engine.math.box3() : levelBox(eye.unseen)
    for (const object of objects) {
      if (!object) continue
      const own = engine.math.box3().setFromObject(object)
      // A node picked that draws nothing — a bone, an empty group — is framed on where it stands.
      if (own.isEmpty())
        own
          .expandByPoint(object.getWorldPosition(engine.math.vector3()))
          .expandByScalar(EMPTY_FRAME)
      box.union(own)
    }
    if (box.isEmpty()) return
    const seen = eye.projection.pose()
    const direction = framingSideOf(seen.position, seen.target)
    // The camera's lens and the canvas's shape: the engine frames a square at its default lens.
    const pose = engine.pose.fromBounds(box, {
      direction,
      fov: eye.own.fov,
      aspect: pictureAspect(eye.canvas, eye.sight.viewport),
    })
    placeCamera(eye, asVec3(pose.position), asVec3(pose.target))
  }

  /** What every view of the scene shares: its world, its level, the tools that work on it. */
  const shared = {
    engine,
    world,
    sync: syncLevel,
    /** The project's game mode changed: only the rig aids it decides are drawn again. */
    setGameMode(next: GameMode | undefined) {
      gameMode = next
      if (!synced) return
      const aids = rigAidsOf(synced, placed, world.controls, next, events.avatar)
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
      if (on === gameView) return
      gameView = on
      applyAids()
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
    /** The object of the level's actor `id`: never a stand-in, which may share its id. */
    objectOf: (id: string): Object3D | null => levelSync.objectOf(id),
    /**
     * The stand-in of the actor `id` a sequence previewed here carries (`spawnPreview`): never the
     * level's actor of that id, which a file written by hand may give it.
     */
    standInOf: (id: string): Object3D | null => standIns.objectOf(id),
    /**
     * Whether the handles carry `object` in a drag under way: what a sequence's preview leaves where
     * the drag puts it — a camera that aims, rather than stood where it aims —, the release reading
     * where it was dragged to.
     */
    heldByHandles: (object: Object3D): boolean => carriedNow.has(object),
    drawnInView,
    /** Has the engine capture these Cube Captures again; those it did, which one hidden is not of. */
    captureReflections(ids: readonly string[]): string[] {
      const captured = ids.filter(id => {
        const actor = levelSync.actorOf(id)
        const object = levelSync.objectOf(id)
        if (actor?.kind !== 'cubeCapture' || !object || !drawnInView(object)) return false
        recapture(object, actor)
        return true
      })
      if (captured.length > 0) world.invalidate()
      return captured
    },
    /** The group the document's actors hang under: a model's tree, which its motions play on. */
    root,
    /** The level document it shows. */
    document: events.document,
    /**
     * An actor that is in no scene file, built in the world while a sequence that carries it is
     * previewed: a spawnable stands in the editor's world only then, drawn by the sequence's own
     * view alone (`addView`), in it or out of it as its Spawned track says (`presence`). What
     * takes it out of the view or away does nothing once the view closed (`createStandIns`).
     */
    spawnPreview: (actor: Actor) => {
      const made = standIns.add(actor)
      // The one picked, built again (its template changed) or taken away, is what the handles
      // hold, or none.
      const followed = () => {
        if (actor.id === spawnPicked) refreshSelection()
      }
      followed()
      return {
        detach() {
          made.detach()
          followed()
        },
        remove() {
          made.remove()
          followed()
        },
        presence: {
          get spawned() {
            return made.presence.spawned
          },
          // In or out, it takes with it what hangs on it: the one picked may be among them.
          set spawned(on: boolean) {
            if (on === made.presence.spawned) return
            made.presence.spawned = on
            if (spawnPicked !== null) refreshSelection()
          },
        },
      }
    },
    /**
     * The actor of its own the sequence previewed here has picked (`levelSequence.selectSpawn`),
     * null for none: while nothing of the level is selected, its stand-in is outlined and held by
     * the handles of the eyes that draw it, a drag of them told as `onMoveSpawn`.
     */
    setSpawnPicked(id: string | null) {
      if (id === spawnPicked) return
      spawnPicked = id
      refreshSelection()
      world.invalidate()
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
    /**
     * The handles' scale (`TransformControls` size), the most they take (`three.gizmoSize`);
     * applied at once.
     */
    setHandleSize(size: number) {
      if (size === handleSize) return
      handleSize = size
      for (const one of gizmos()) fitHandleSize(one)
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
      grid.setVisible(visible && !gameView)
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
    /** Settles once every model asked for so far has loaded, or failed (which the log reports). */
    idle: levelSync.idle,
    /**
     * As `idle`, and all the rest of the level: its materials and pictures, its sky, its landscape
     * and its foliage near the eye. For a picture nothing refines after, which may wait long.
     */
    settled: async () => {
      await worldSettled(world)
      await levelSync.lightsReady()
    },
  }

  /**
   * The world's shots, one after the other: each hides the aids and lends the world's view its
   * eye's camera until it is taken, which a shot taken meanwhile would read as the scene's own and
   * leave in place.
   */
  let shots: Promise<unknown> = Promise.resolve()
  const shotInTurn = <T>(shot: () => Promise<T>): Promise<T> => {
    const taken = shots.then(shot)
    shots = taken.catch(() => undefined)
    return taken
  }

  /** What one eye of the scene answers for: its camera, its lens, what is under a point of it. */
  const eyeMembers = (eye: Eye) => ({
    /** Its gestures, which the commands drive while it is the view the actions reach. */
    navigation: eye.navigation,
    /** The editor camera's vertical field of view (degrees) and near plane (metres). */
    setLens(fov: number | null, near: number | null) {
      // Written on a change only: a sequence looking through its camera sets the lens too.
      if (fov === eye.lensAsked.fov && near === eye.lensAsked.near) return
      eye.lensAsked = { fov, near }
      eye.own.fov = fov ?? lensRest.fov
      eye.own.near = near ?? lensRest.near
      eye.projection.refit()
    },
    /** The size its image is drawn into, in pixels of its canvas. */
    size: () => ({ width: eye.canvas.width, height: eye.canvas.height }),
    /** The editor camera's lens as it stands. */
    lens: () => ({ fov: eye.own.fov, near: eye.own.near }),
    /** The engine's own lens: what a field given back (`null`) returns to. */
    lensDefaults: () => lensRest,
    /** ADS's « Suivre la sélection »: frames the selection and keeps it framed, or lets go. */
    setFollowing(on: boolean) {
      if (!on) {
        eye.followed = null
        return
      }
      if (eye.followed) return
      // The stand-in picked framed where the eye draws it, as F frames it.
      const spawns = spawnPicked !== null && pickedStandIn() && follows(eye) ? [spawnPicked] : []
      frameIn(eye, chosen().list, spawns)
      const centre = selectionCentre()
      eye.followed = centre ? { centre, ids: followedKey() } : null
    },
    /**
     * Pilot: the camera jumps to the actor, looking where it faces, and from then on the actor
     * goes wherever the camera is flown — one undo step for the whole flight. `null` ejects.
     */
    setPilot(id: string | null) {
      if (id === (eye.pilot?.id ?? null)) return
      eye.pilot = null
      const object = id ? levelSync.objectOf(id) : null
      if (!id || !object) return
      object.updateWorldMatrix(true, false)
      const at = object.getWorldPosition()
      // Where its -Z points: the way the level's cameras and lamps face, and the camera looks.
      const tip = object.localToWorld(engine.math.vector3(0, 0, -1))
      const ahead = engine.math.vector3(tip.x - at.x, tip.y - at.y, tip.z - at.z)
      const reach = PILOT_REACH / (Math.hypot(ahead.x, ahead.y, ahead.z) || 1)
      placeCamera(
        eye,
        [at.x, at.y, at.z],
        [at.x + ahead.x * reach, at.y + ahead.y * reach, at.z + ahead.z * reach],
      )
      const { quaternion: q, position: p } = eye.projection.eye()
      eye.pilot = {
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
        if (object) moves.set(id, onCamera(eye, id, object))
      }
      world.invalidate()
      return moves
    },
    /** ADS's projection of the view: perspective, or orthographic keeping the view still. */
    setProjection(kind: Projection) {
      eye.projection.set(kind)
    },
    /**
     * Every view drawn now, the first one first: its rectangle of the canvas (null for the whole)
     * and its eye. Read at each frame: the layout and the rectangles change with no event.
     */
    panes(): PaneSurface[] {
      return eye.surfaces()
    },
    /** The world ray through a point of the view, as the pane under it draws it. */
    rayAt(x: number, y: number) {
      return eye.rayAt(x, y)
    },
    /**
     * What a point of the view lands on: the scene, the cameras' and lamps' bodies passed by — and
     * a sequence's stand-ins where this eye draws them (a sequence's view, its stage), the scene's
     * own tab passing them by.
     */
    sceneryAt(x: number, y: number) {
      return world.raycast(eye.rayAt(x, y), { skip: [...markersIn(root), ...eye.unseen] })
    },
    placeCamera: (position: Vec3, target: Vec3) => placeCamera(eye, position, target),
    /**
     * Where a point's ray meets the ground (the grid, y = 0), through the pane under it, or `null`
     * when it looks up at the sky: what a drop on empty space lands on, right under the cursor.
     */
    groundAt(x: number, y: number): Vec3 | null {
      const ray = eye.rayAt(x, y)
      const along = groundDistance(ray)
      if (along === null) return null
      const { origin, direction } = ray
      return [round(origin.x + direction.x * along), 0, round(origin.z + direction.z * along)]
    },
    cameraPose(): { position: Vec3; target: Vec3 } {
      const { position: p, target: t } = eye.projection.pose()
      return {
        position: [round(p.x), round(p.y), round(p.z)],
        target: [round(t.x), round(t.y), round(t.z)],
      }
    },
    /**
     * Frames the level's actors `ids` and a sequence's stand-ins `spawns`, or the whole level when
     * given none.
     */
    frame(ids: readonly string[], spawns: readonly string[] = []) {
      frameIn(eye, ids, spawns)
    },
    screenshot(width = 1280, height = 720, type: 'image/png' | 'image/jpeg' = 'image/png') {
      return shotInTurn(async () => {
        // Right after an open or an edit, the world may still be starting and models loading.
        await world.ready
        await levelSync.idle()
        grid.setVisible(false)
        rigAids.setVisible(false)
        bounds?.setVisible(false)
        // The cameras', lamps' and other editor actors' bodies, as ADS hides its markers from a
        // shot.
        const markers = markersIn(root).filter(marker => marker.visible)
        for (const marker of markers) marker.visible = false
        for (const one of gizmos()) one.detach()
        outline.objects = []
        // The engine captures the world's own view: another canvas's is taken through its eye,
        // lent to the world's for the shot (`docs/fr/ecarts-moteur.md`), then given back — unless
        // the scene's tab looked through another camera meanwhile, which stays.
        const drawing = world.camera
        const lent = eye === mainEye ? null : eye.sight.camera
        if (lent) world.camera = lent
        try {
          return await engine.capture.surface(world, { width, height, type })
        } finally {
          if (lent && world.camera === lent) world.camera = drawing
          for (const marker of markers) marker.visible = true
          applyAids()
        }
      })
    },
  })

  /**
   * What a sequence's preview asks of the view it plays in (`sequencePreview.ts`): a view of the
   * scene's world drawn in the sequence's tab (`addView`), or a sequence's own stage (`stage`).
   */
  const sequenceMembers = (
    eye: Eye,
    closing: ReturnType<typeof listeners>,
    drawn: () => boolean = () => true,
  ) => {
    return {
      /** What a sequence's camera cuts are lent to (`SequenceView`): this view alone. */
      sight: eye.sight,
      /**
       * Once a frame, the camera the view looks through, null for its own eye: a film camera that
       * focuses (a camera cut, a blend wearing one's look) drives the level's depth of field while
       * the view is drawn and Post Processing is on — the world's one pass, which every view of the
       * world takes (`docs/fr/ecarts-moteur.md`). `seconds` as the focus's `step` reads them.
       */
      focusThrough(camera: Camera | null, seconds: number) {
        const through = camera && flags.postProcess && drawn() ? camera : null
        // Another view's focus is not this one's to give back.
        if (!through && focusedBy !== eye) return
        focusedBy = through ? eye : null
        focus.step(through, seconds)
      },
      /**
       * The cameras a sequence's cuts look through, by camera actor, as its preview plays them: each
       * focus plane stands where its cut focuses; null gives each its actor's own (`focusPlane.ts`).
       */
      lendFocus(lenses: ((actorId: string) => Camera | null) | null) {
        focusPlanes.lend(lenses)
        world.invalidate()
      },
      /**
       * Whether the view looks through a sequence's camera cut: its handles are put away while it
       * does. The scene's own tab keeps its own, and its grid and outline (the world's, which every
       * view draws: `docs/fr/ecarts-moteur.md`).
       */
      setHandlesAside(on: boolean) {
        if (on === eye.aside) return
        eye.aside = on
        refreshSelection()
        world.invalidate()
      },
      /**
       * Runs `listener` as the view closes, while it still stands — before its eye and its handles
       * go —: what was lent to it given back first. Answers what takes it off.
       */
      onClose: closing.on,
    }
  }
  /** The world's own eye closing: what was lent to it as a sequence's stage given back first. */
  const mainClosing = listeners()

  /** The views of other canvases on screen (`setDrawn`), and who hears whether any is. */
  const seenViews = new Set<Eye>()
  const viewsSeen = listeners()
  const seeView = (eye: Eye, seen: boolean) => {
    const before = seenViews.size > 0
    if (seen) seenViews.add(eye)
    else seenViews.delete(eye)
    if (before !== seenViews.size > 0) viewsSeen.emit()
  }

  /**
   * Another canvas's view of this world (`world.addView`), as a sequence's tab looks at the scene
   * its own tab shows — ONE scene, one level synced: its own eye, opened where the scene's stands,
   * its navigation, its handles and the pointer over it, and the stand-ins every eye of the scene's
   * tab leaves out. `onMarquee` draws its own rectangle. What it answers is what the actions reach
   * while its tab is in front; `dispose` takes the view away, the world staying.
   */
  const addView = (into: HTMLCanvasElement, onMarquee: (box: ScreenBox | null) => void) => {
    const own: Camera = engine.camera.perspective({ fov: lensRest.fov, near: lensRest.near })
    const from = mainEye.projection.pose()
    own.position.set(from.position.x, from.position.y, from.position.z)
    own.lookAt(from.target.x, from.target.y, from.target.z)
    const view = world.addView({ canvas: into, camera: own })
    const seen: Sight = {
      get camera() {
        return view.camera
      },
      set camera(camera: Camera) {
        view.camera = camera
      },
      target: engine.math.vector3(from.target.x, from.target.y, from.target.z),
      viewport: undefined,
      invalidate: () => world.invalidate(),
    }
    // One pane, the whole canvas, through whichever camera the view draws now.
    const panes: PaneSurface[] = [{ index: 0, rect: null, camera: () => view.camera }]
    const handles = handlesOn(view)
    const held = [handles]
    const closing = listeners()
    const eye = eyeOf(
      {
        canvas: into,
        sight: seen,
        own,
        surfaces: () => panes,
        rayAt: (x, y) => engine.canvasRay(view.camera, into, { x, y }),
        unseen: [],
        onMarquee,
        handles: () => held,
      },
      {
        before: () => {
          closing.emit()
          closing.clear()
        },
        after: () => {
          eyes.splice(eyes.indexOf(eye), 1)
          seeView(eye, false)
          // A preview left without its end: the level's depth of field back all the same.
          if (focusedBy === eye) {
            focusedBy = null
            focus.release()
          }
          handles.dispose()
          view.dispose()
          world.invalidate()
        },
      },
    )
    eyes.push(eye)
    // Seen once its tab says so (`setDrawn`): one mounting hidden builds nothing for its world.
    refreshSelection()
    return {
      ...shared,
      ...eyeMembers(eye),
      // Lent no camera's focus while its tab hides it (`setDrawn`).
      ...sequenceMembers(eye, closing, () => seenViews.has(eye)),
      /**
       * Whether the view is drawn: its tab hidden, the world's frames leave it out. The engine has
       * no pause for a view: it is capped at the least rate there is, whose wait between two images
       * overflows to forever (`capSkips`); shown again, it is drawn from the world's next frame on
       * (`docs/fr/ecarts-moteur.md`).
       */
      setDrawn(drawn: boolean) {
        seeView(eye, drawn)
        view.maxFrameRate = drawn ? Number.POSITIVE_INFINITY : Number.MIN_VALUE
        if (drawn) world.invalidate()
      },
      dispose: () => eye.close(),
    }
  }

  return {
    ...shared,
    ...eyeMembers(mainEye),
    ...sequenceMembers(mainEye, mainClosing),
    addView,
    /**
     * Whether a view of this world drawn into another canvas (`addView`) is on screen — a
     * sequence's tab —: what keeps the scene's models moving there while another document is edited.
     */
    viewSeen: () => seenViews.size > 0,
    /** Hears `viewSeen` change. */
    onViewSeen: viewsSeen.on,
    /**
     * One view or the four of a modelling package (ADS's `setQuadView`), in the world's own
     * canvas: the engine lays views over rectangles of that canvas alone (`ViewOptions.viewport`).
     */
    setLayout(layout: PaneLayout) {
      if (layout !== 'single') mainEye.projection.alone(false)
      quad.setLayout(layout)
      // The quad layout hands the world its own eye back: a flat main view takes it again.
      mainEye.projection.alone(layout === 'single')
    },
    /** What each of the four views shows (ADS's `setPaneViews`). */
    setPaneViews(views: readonly PaneView[]) {
      quad.setPaneViews(views)
    },
    dispose() {
      // Its stand-ins go with it: none held any more, none to follow.
      spawnPicked = null
      // What a stage's preview was lent given back first, while the world stands.
      mainClosing.emit()
      mainClosing.clear()
      // The views drawn into other canvases first: they leave with the world.
      for (const eye of eyes.slice(1)) eye.close()
      // A rebuild still on its way is dropped, not placed in a world that is going.
      levelSync.stop()
      stopWatching()
      stopFaults()
      stopModules()
      stopRebuilds()
      stopFiles()
      // Its navigation and projection with the pointer over it, as an added view's go.
      mainEye.close()
      display.dispose()
      // The speed the walk and the flight were given is the session's, gone with its view — a
      // document's own, not a sequence's stage nor a reference image, which leave the scene's walk.
      if (!events.stage && !made.reference) useEditorStore.setState({ flySpeed: null })
      viewsWanted = false
      for (const view of worldViews) view.dispose()
      rigAids.dispose()
      lightMarkers.dispose()
      focusPlanes.dispose()
      offPalette()
      quad.dispose()
      for (const one of gizmos()) one.dispose()
      // A look landing later draws nothing more, and tells no one.
      synced = null
      landings.clear()
      resized.clear()
      viewsSeen.clear()
      closeViewport({ post, standIns, levelSync, levelSky }, world)
    },
  }
}

/** A level document's own view, its world with it: the scene's tab, a model's, an avatar's. */
export type SceneViewport = ReturnType<typeof createViewport>

/**
 * A view the actions reach: a document's own, or one drawn in another canvas (`addView`) — what
 * both answer, the quad layout and the views of other canvases being the world's own canvas's.
 */
export type Viewport = Omit<
  SceneViewport,
  'addView' | 'setLayout' | 'setPaneViews' | 'viewSeen' | 'onViewSeen'
>

/** A view of a scene's world drawn into a canvas of its own: a sequence's tab. */
export type BorrowedViewport = ReturnType<SceneViewport['addView']>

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

/** `carriedNow` while no drag is under way. */
const NOTHING_CARRIED: ReadonlySet<Object3D> = new Set()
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
