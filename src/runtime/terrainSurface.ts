import type { Material, Object3D, Terrain, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { GrassType } from '@/model/foliage'
import { NO_INFOS, type LayerInfo } from '@/model/landscape'
import type { ReliefLayer, TerrainEditLayer, WorldLayer } from '@/model/world'
import {
  joinPixelRects,
  paintLayersOf,
  type GroundPaint,
  type PixelRect,
} from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import {
  chunkLayout,
  sameExtent,
  unpackDeltas,
  type ReliefExtent,
  type ReliefRead,
  type ReliefSculpt,
} from '@/shared/domain/relief'
import { chunkKey, payloadsOf } from '@/shared/domain/reliefPacking'
import { chunkDeltaReader, fastReliefReader } from '@/shared/domain/reliefFastRead'
import { rayHitSurface, type Point3, type ReliefSurfaceRead } from '@/shared/domain/reliefRay'
import { enabledTerrains } from '@/shared/domain/world'
import { messageOf } from '@shared/guards'
import { clamp } from '@/shared/numeric'
import type { AssetSource } from './build'
import { createBladesField, type BladesTerrain } from './bladesField'
import { blendChanged, dirtiedChunks, paintedWeights } from './reliefSurfaceEdits'
import { changedRect, expandRect, grownTo, wholeRect, type SampleRect } from './terrainGeometry'
import { engineGround, type EngineGround } from './groundLayers'
import type { TerrainFiles } from './terrainFiles'
import { engineGrid, heightsOver, paddingHoles, type EngineTerrainGrid } from './terrainGrid'
import {
  createTerrainMaterial,
  groundSignature,
  type TerrainMaterial,
  type TerrainTint,
} from './terrainMaterial'
import { createTerrainWeights, gridOf, type WeightsView } from './terrainWeights'
import { underWay } from './worldWork'

/**
 * The terrains a level draws, each the engine's own terrain (`engine.terrain`): components drawn at
 * the level of detail their screen size asks, stitched to their neighbours, written in place by
 * region — a stroke writes the heights of the rectangle it moved, and the engine uploads them and
 * lights them again. The editor keeps the relief document and its combined read: the heights it
 * writes, and what a brush's ray reads on the pointer's own event (`reliefRay.ts`). In a game the
 * terrain is solid, its components height fields; in the editor nothing simulates it.
 */

export type TerrainHit = Point3 & { terrainId: string; distance: number }

export type TerrainSurfaceHost = {
  engine: Engine
  world: World
  assets: AssetSource
  files: TerrainFiles
  /** The editor's view: the painted-mask tint is drawn, and nothing is solid. */
  editor: boolean
  /** The editor theme's accent, which a painted mask is tinted in. */
  accent?: string
  /** Something new to draw: a load landed, a stroke moved vertices. */
  onChange(): void
  warn(text: string): void
  /** The editor's region mask on a terrain of this many samples, 0 to 1 a sample, tinted apart. */
  region?(
    terrainId: string,
    width: number,
    height: number,
  ): ((sx: number, sz: number) => number) | null
}

type Held = {
  samples: HeightmapSamples
  extent: ReliefExtent
  grain: number
  edits: readonly TerrainEditLayer[]
  read: ReliefRead
}

/** The editor's tint, its bytes the brush rewrites in place. */
type TintPicture = TerrainTint & { pixels: Uint8Array; tinted: boolean }

type TerrainView = WeightsView & {
  /** Where the engine's terrain hangs, once made: named after the layer, under the level's root. */
  holder: Object3D
  /** The terrain drawn, and its grid and layers: kept until another one asked for is in. */
  terrain: Terrain | null
  drawn: { grid: EngineTerrainGrid; ground: EngineGround } | null
  /** Bumped by each terrain asked for, and when the view goes: an older one lands nowhere. */
  serial: number
  /** The terrain asked for and its grid, until it is in. */
  making: { promise: Promise<void>; grid: EngineTerrainGrid; ground: EngineGround } | null
  /** What the engine last said refusing a terrain: said once, however often it is asked again. */
  refused: string | null
  /** The layers the engine refused to make a terrain with: asked again only for other ones. */
  refusedGround: string | null
  held: Held | null
  /** The layers last asked for and what they came from, so the same inputs ask nothing again. */
  asked: {
    materials: ReliefLayer['groundMaterials']
    infos: readonly LayerInfo[]
    ground: EngineGround
  } | null
  /** The Layer Infos the level holds now, for a heightmap that lands later. */
  infos: readonly LayerInfo[]
  loading: string | null
  wanted: ReliefLayer | null
  look: TerrainMaterial | null
  /** A look read again for a picture changed, put on in `look`'s place once its pictures are in. */
  pending: TerrainMaterial | null
  signature: string | null
  tint: TintPicture | null
  /** The lowest and highest height written: a ray and the rings march within it. */
  range: { min: number; max: number }
}

/** The layers of a view until its first apply: none. */
const NO_GROUND: EngineGround = { layers: [], reading: paintLayersOf([]), key: '' }

/** The painted-mask tint: the host's accent, mixed this far over white where a mask is full. */
const TINT_RATIO = 0.55

/** The region mask's tint, warm so a region reads apart from an edit layer's painted mask. */
const REGION_TINT = { color: '#e8a33d', ratio: 0.5 }

/** How long a game waits for its terrains' components before it starts anyway. */
const BUILT_WITHIN_MS = 20_000

export function createTerrainSurface(root: Object3D, host: TerrainSurfaceHost) {
  const { engine } = host
  const group = engine.object.group()
  group.name = 'Terrain'
  root.add(group)
  const views = new Map<string, TerrainView>()
  const accent = engine.math.color(host.accent ?? '#ffffff')
  const regionTint = engine.math.color(REGION_TINT.color)

  /** The wait on each terrain's components (`built`), ended when the terrain goes. */
  const waits = new Map<Terrain, { until: Promise<void>; end: () => void }>()
  const letGo = (terrain: Terrain | null) => {
    if (!terrain) return
    waits.get(terrain)?.end()
    terrain.dispose()
  }

  /** The grass's blades, grown by the engine on each terrain drawn (`bladesField.ts`). */
  const blades = createBladesField(host)
  let grass: readonly GrassType[] = []
  /** Every blade drawn, whatever the quality: the Foliage mode painting them (`allDrawn`). */
  let allDrawn = false
  /** The blades over the terrains drawn now, each with the layers it was made with. */
  const regrow = () => {
    const drawn: BladesTerrain[] = []
    for (const [id, view] of views)
      if (view.terrain && view.drawn)
        drawn.push({
          id,
          terrain: view.terrain,
          layers: view.drawn.ground.layers.map(layer => layer.name),
        })
    blades.sync(drawn, grass, allDrawn)
  }

  const drop = (id: string, view: TerrainView) => {
    view.serial++
    view.alive = false
    letGo(view.terrain)
    view.terrain = null
    view.look?.dispose()
    view.pending?.dispose()
    view.tint?.texture.dispose()
    view.holder.destroy()
    views.delete(id)
    regrow()
  }

  const viewOf = (layer: ReliefLayer): TerrainView => {
    const held = views.get(layer.id)
    if (held) return held
    const made: TerrainView = {
      holder: engine.object.group(),
      alive: true,
      name: `relief-${layer.id}`,
      terrain: null,
      drawn: null,
      serial: 0,
      making: null,
      refused: null,
      refusedGround: null,
      held: null,
      ground: NO_GROUND,
      infos: NO_INFOS,
      asked: null,
      weights: undefined,
      weightsLoading: null,
      weightsFailed: null,
      live: null,
      applied: null,
      loading: null,
      wanted: null,
      look: null,
      pending: null,
      signature: null,
      tint: null,
      range: { min: 0, max: 0 },
    }
    made.holder.name = made.name
    group.add(made.holder)
    views.set(layer.id, made)
    return made
  }

  const sync = (layers: readonly WorldLayer[], infos: readonly LayerInfo[]) => {
    const wanted = enabledTerrains(layers)
    const ids = new Set(wanted.map(layer => layer.id))
    for (const [id, view] of [...views]) if (!ids.has(id)) drop(id, view)
    for (const layer of wanted) {
      const view = viewOf(layer)
      view.wanted = layer
      view.infos = infos
      const path = layer.heightmap.assetId
      const samples = host.files.heightmap(path)
      if (samples) {
        apply(view, layer, samples)
        continue
      }
      if (view.loading === path) continue
      view.loading = path
      const read = host.files
        .loadHeightmap(path)
        .then(() => {
          // The view of now: the layer may have gone and come back while its file was read.
          const current = views.get(layer.id)
          const latest = current?.wanted
          if (!current || !latest || latest.heightmap.assetId !== path) return
          const loaded = host.files.heightmap(path)
          if (loaded) apply(current, latest, loaded)
          host.onChange()
        })
        .catch(error =>
          host.warn(`terrain ${layer.name}: ${path} could not be read (${String(error)})`),
        )
        .finally(() => {
          if (view.loading === path) view.loading = null
        })
      underWay(host.world, read)
    }
  }

  const apply = (view: TerrainView, layer: ReliefLayer, samples: HeightmapSamples) => {
    // The layers asked for, found again only when what they come from changed.
    const from = view.asked
    const asked =
      from && from.materials === layer.groundMaterials && from.infos === view.infos
        ? from.ground
        : engineGround(layer, view.infos, !host.editor)
    view.asked = { materials: layer.groundMaterials, infos: view.infos, ground: asked }
    // Layers the engine refused are not asked for again until the Layer Infos ask for others; what
    // is drawn stays the terrain strokes are written into.
    const ground = asked.key === view.refusedGround && view.drawn ? view.drawn.ground : asked
    // Another layer of the list changed, or a Layer Info that draws nothing different: this
    // terrain keeps its reader and its decoded chunks, and nothing is done.
    if (view.applied === layer && view.held?.samples === samples && sameGround(view.ground, ground))
      return
    view.applied = layer
    view.ground = ground
    if (host.editor) tintFor(view, samples)
    const signature = groundSignature(layer)
    if (signature !== view.signature || !view.look) {
      view.pending?.dispose()
      view.pending = null
      view.signature = signature
      view.look = wear(view, lookOf(view, layer, host.onChange))
      if (view.terrain && view.drawn) view.look.attach(view.terrain, view.drawn.ground.key)
    }
    // Where it lies and its tint: parameters of its graph, nothing read again.
    view.look.place(layer, view.tint)
    const extent: ReliefExtent = layer
    const before = view.held
    const rebuild = needsRebuild(before, samples, layer.grain, extent, layer.edits)
    // The same relief under another name or look reads as before, from the chunks decoded already.
    const read =
      before && !rebuild && before.edits === layer.edits
        ? before.read
        : fastReliefReader(samples, layer.grain, layer.edits, extent)
    const held: Held = { samples, extent, grain: layer.grain, edits: layer.edits, read }
    view.held = held
    const grid = engineGrid(samples, extent, layer.grain)
    // None settled on this grid and none asked for — the last one refused, an older grid still
    // drawn or none —: asked for again at each change, which may mend what was refused.
    if (rebuild || (!beingMade(view, grid) && !drawnFor(view, grid))) {
      build(view, held, layer, grid, view.look.material)
    } else if (before) {
      patch(view, before, held, layer, grid)
    }
    groundWeights.sync(view, grid)
  }

  /** `look` in place of the view's own, which goes, on the terrain drawn: what to hold it by. */
  const wear = (view: TerrainView, look: TerrainMaterial): TerrainMaterial => {
    view.look?.dispose()
    if (view.terrain) view.terrain.material = look.material
    return look
  }

  /** Its look, wearing its tint: put on its terrain's components by the caller. */
  const lookOf = (
    view: TerrainView,
    layer: ReliefLayer,
    onReady: () => void,
    onFailed?: () => void,
  ) =>
    createTerrainMaterial(
      {
        engine,
        world: host.world,
        assets: host.assets,
        tint: view.tint,
        onReady,
        onFailed,
        warn: host.warn,
      },
      layer,
    )

  /** The tint picture of `samples`' size, made again for another size. */
  const tintFor = (view: TerrainView, samples: HeightmapSamples): void => {
    const { width, height } = samples
    if (view.tint && view.tint.width === width && view.tint.height === height) return
    view.tint?.texture.dispose()
    const pixels = new Uint8Array(width * height * 4).fill(255)
    const texture = engine.texture.data(pixels, width, height, 'rgba')
    // Factors multiplied in, as the vertex colours they replace: no sRGB decoding.
    texture.colorSpace = 'linear'
    view.tint = { texture, width, height, pixels, tinted: false }
  }

  /**
   * The terrain drawn when it is laid on `grid` with the layers asked for and no other is being
   * made: the one to write into. A write meanwhile would land in a terrain about to go; the one
   * that lands is given everything.
   */
  const drawnFor = (view: TerrainView, grid: EngineTerrainGrid): Terrain | null =>
    !view.making &&
    view.drawn &&
    sameGround(view.drawn.ground, view.ground) &&
    sameGrid(view.drawn.grid, grid)
      ? view.terrain
      : null

  const groundWeights = createTerrainWeights<TerrainView>(host, drawnFor)

  /** Whether a terrain on this grid with the layers asked for is already being made. */
  const beingMade = (view: TerrainView, grid: EngineTerrainGrid): boolean =>
    !!view.making && sameGrid(view.making.grid, grid) && sameGround(view.making.ground, view.ground)

  const build = (
    view: TerrainView,
    held: Held,
    layer: ReliefLayer,
    grid: EngineTerrainGrid,
    material: Material,
  ) => {
    const { samples, extent } = held
    writeTint(view, layer, samples, [wholeRect(samples)])
    // Being made on this grid: written, placed and ranged as `held` says once it lands — a
    // rebuild brings a reader of its own, which the landing reads whole (`.catch`, if refused).
    if (beingMade(view, grid)) return
    const all = wholeHeights(grid, held)
    // What a ray marches within is `held`'s, whatever terrain is drawn.
    view.range = all.range
    // Drawn on this grid, nothing else asked for: its heights written in place.
    const terrain = drawnFor(view, grid)
    if (terrain) {
      terrain.writeHeights(all.region, all.heights)
      place(terrain, extent, grid)
      view.refused = null
      host.onChange()
      return
    }
    // Another grid: made beside the one drawn, which goes once this one is in.
    const serial = ++view.serial
    const ground = view.ground
    const promise = engine.terrain
      .create(host.world, {
        components: grid.components,
        grain: grid.grain,
        quad: grid.quad,
        heights: all.heights,
        material,
        layers: ground.layers,
        collision: !host.editor,
      })
      .then(
        made => {
          // Another asked for since, or the view dropped (which bumps it): let go.
          if (serial !== view.serial) return made.dispose()
          // In, no longer being made: its weights are written at landing, which a make refuses.
          view.making = null
          // Landed with the layers kept after a refusal: the refusal stands. With any others, it
          // is over and the layers asked for are asked again.
          if (ground.key !== view.refusedGround && ground.key !== view.drawn?.ground.key)
            view.refusedGround = null
          try {
            land(view, made, grid, ground, held.read)
          } catch (error) {
            // Already in the world's scene: let go, not left drawn at its root. The layers are not
            // to blame: the next apply asks again.
            made.dispose()
            fail(view, layer, grid, error)
            return
          }
          host.onChange()
        },
        // Only the engine's refusal of the terrain itself says anything about its layers.
        error => {
          if (serial !== view.serial) return
          view.making = null
          fail(view, layer, grid, error, ground)
        },
      )
      .catch((error: unknown) => host.warn(`terrain ${layer.name}: ${messageOf(error)}`))
    view.making = { promise, grid, ground }
    underWay(host.world, promise)
  }

  /**
   * A terrain that could not be made or put in: said once. What is drawn stays the terrain strokes
   * are written into, whatever was asked for, and shows the dabs and undos made meanwhile. The
   * engine's refusal (`refused`, the layers it was asked for) blames them only when the drawn grid
   * is the one asked for.
   */
  const fail = (
    view: TerrainView,
    layer: ReliefLayer,
    grid: EngineTerrainGrid,
    error: unknown,
    refused?: EngineGround,
  ) => {
    // Nothing lands to range what a ray marches within: `held` as it stands, read whole.
    if (view.held) view.range = wholeHeights(grid, view.held).range
    if (view.drawn) {
      if (refused && sameGrid(view.drawn.grid, grid)) view.refusedGround = refused.key
      view.ground = view.drawn.ground
      rewriteHeights(view)
      groundWeights.syncSafely(view)
    }
    const said = `terrain ${layer.name}: ${messageOf(error)}`
    if (said !== view.refused) host.warn(said)
    view.refused = said
  }

  /** The heights of `held` over the whole of `grid`, in metres, with the range they span. */
  const wholeHeights = (grid: EngineTerrainGrid, held: Held) =>
    heightsOver(grid, wholeRect(held.samples), held.read, held.extent.elevation)

  /** The heights of `held` written whole into the drawn terrain, when it lies on the same grid. */
  const rewriteHeights = (view: TerrainView) => {
    const { held, terrain, drawn } = view
    if (!held || !terrain || !drawn || !sameGrid(drawn.grid, gridOf(held))) return
    try {
      const all = wholeHeights(drawn.grid, held)
      terrain.writeHeights(all.region, all.heights)
      view.range = all.range
    } catch (error) {
      host.warn(`terrain ${view.name}: heights not drawn (${String(error)})`)
    }
  }

  /**
   * Once every component of `terrain` is in, its height field built before it is drawn: a game
   * starts on solid ground. The engine builds them over the frames it asks for; a terrain that
   * holds back past `BUILT_WITHIN_MS` lets the game start and says so.
   */
  const built = (terrain: Terrain): Promise<void> => {
    const { componentsX, componentsZ } = terrain.grid
    const waiting = () => {
      for (let z = 0; z < componentsZ; z++)
        for (let x = 0; x < componentsX; x++)
          if (terrain.hasComponent(x, z) && terrain.levelOf(x, z) < 0) return true
      return false
    }
    if (!waiting()) return Promise.resolve()
    const held = waits.get(terrain)
    if (held) return held.until
    let end = () => {}
    const until = new Promise<void>(resolve => {
      const done = () => {
        stop()
        clearTimeout(late)
        waits.delete(terrain)
        resolve()
      }
      const stop = terrain.onStreaming(() => {
        if (!waiting()) done()
      })
      const late = setTimeout(() => {
        host.warn(`terrain ${terrain.name}: not built after ${BUILT_WITHIN_MS / 1000} s`)
        done()
      }, BUILT_WITHIN_MS)
      end = done
      host.world.invalidate()
    })
    waits.set(terrain, { until, end })
    return until
  }

  /** `made` in place of the terrain drawn: `held` as it stands now, strokes landed meanwhile. */
  const land = (
    view: TerrainView,
    made: Terrain,
    grid: EngineTerrainGrid,
    ground: EngineGround,
    madeFrom: ReliefRead,
  ) => {
    const now = view.held
    if (!now) return made.dispose()
    for (const { region, holes } of paddingHoles(grid)) made.writeHoles(region, holes)
    // Stretched as `held` lies now: a grid alike in quads may have changed its stretch meanwhile.
    const placed = engineGrid(now.samples, now.extent, now.grain)
    place(made, now.extent, placed)
    if (view.look) made.material = view.look.material
    if (now.read !== madeFrom) {
      const fresh = wholeHeights(grid, now)
      made.writeHeights(fresh.region, fresh.heights)
      view.range = fresh.range
    }
    // The old one goes only once the new one is in and recorded: a throw before leaves the view
    // on a terrain still alive.
    const old = view.terrain
    made.name = view.name
    view.holder.add(made)
    view.terrain = made
    view.drawn = { grid: placed, ground }
    view.refused = null
    // Its own failure leaves the new one drawn, said.
    try {
      letGo(old)
    } catch (error) {
      host.warn(`terrain ${view.name}: the old terrain was not let go (${String(error)})`)
    }
    // Swapped in: it is never let go from here on, whatever goes wrong below.
    try {
      view.look?.attach(made, ground.key)
      view.pending?.attach(made, ground.key)
    } catch (error) {
      host.warn(`terrain ${view.name}: look not attached (${String(error)})`)
    }
    // Its weights are its own, written whole: the first layer alone, or the picture's.
    view.weights = undefined
    groundWeights.syncSafely(view)
    // The blades grow on the terrain drawn now, the old one's ended with it.
    regrow()
  }

  const patch = (
    view: TerrainView,
    before: Held,
    held: Held,
    layer: ReliefLayer,
    grid: EngineTerrainGrid,
  ) => {
    const { samples, extent, read: after } = held
    // A terrain asked for writes `held` whole once it lands: nothing to write meanwhile.
    const terrain = drawnFor(view, grid)
    let moved = false
    // Moved: placed again, nothing read or written.
    if (terrain && !sameOrigin(before.extent, extent)) {
      place(terrain, extent, grid)
      moved = true
    }
    // The same edits (a move, a name): no delta moved.
    const edited = before.edits !== layer.edits
    const hints = edited
      ? movedSamples(before.edits, layer.edits, samples, layer.grain)
      : { heights: new Map<string, SampleRect>(), painted: new Map<string, SampleRect>() }
    const tinted: SampleRect[] = []
    for (const { column, row } of edited ? dirtiedChunks(before.edits, layer.edits) : []) {
      const layout = chunkLayout(column, row, samples.width, samples.height, layer.grain)
      const corner = { minX: layout.sampleX, minZ: layout.sampleZ }
      const key = chunkKey(column, row)
      // A painted mask moved only where its deltas did: the tint of those samples alone.
      const paintedHint = hints.painted.get(key)
      if (paintedHint) tinted.push(offset(paintedHint, corner))
      const hint = hints.heights.get(key)
      if (!hint) continue
      // A slope mask reads its neighbours: a moved delta moves the height one sample around it.
      const rect = changedRect(layout, before.read, after, expandRect(hint, layout, 1))
      if (!rect) continue
      const written = heightsOver(grid, offset(rect, corner), after, extent.elevation)
      // A ray marches within it at once, whether a terrain takes the heights now or once it lands.
      view.range = widened(view.range, written.range)
      if (!terrain) continue
      terrain.writeHeights(written.region, written.heights)
      moved = true
    }
    if (writeTint(view, layer, samples, tinted) || moved) host.onChange()
  }

  /** The tint of `rects` (samples) from the painted masks and the region: whether it was sent. */
  const writeTint = (
    view: TerrainView,
    layer: ReliefLayer,
    samples: HeightmapSamples,
    rects: readonly SampleRect[],
  ): boolean => {
    const { tint } = view
    if (!tint || rects.length === 0) return false
    const readers = layer.edits.flatMap(edit =>
      edit.enabled && edit.mask?.kind === 'painted'
        ? [chunkDeltaReader(samples.width, samples.height, layer.grain, edit.mask.weights)]
        : [],
    )
    const region = host.region?.(layer.id, samples.width, samples.height) ?? null
    const painted = readers.length > 0 || region !== null
    // Nothing to tint and nothing tinted: a raise dab must not rewrite a picture of white.
    if (!painted && !tint.tinted) return false
    // Only a whole picture written white is untinted: a stroke's rect leaves the rest as it was.
    const whole = wholeRect(tint)
    if (painted) tint.tinted = true
    else if (rects.some(rect => sameRect(rect, whole))) tint.tinted = false
    const { pixels: into, width } = tint
    for (const rect of rects) {
      for (let sz = rect.minZ; sz <= rect.maxZ; sz++) {
        for (let sx = rect.minX; sx <= rect.maxX; sx++) {
          let peak = 0
          for (const read of readers) peak = Math.max(peak, clamp(read(sx, sz), 0, 1))
          const weight = peak * TINT_RATIO
          const warm = region ? clamp(region(sx, sz), 0, 1) * REGION_TINT.ratio : 0
          const r = 1 - weight + weight * accent.r
          const g = 1 - weight + weight * accent.g
          const b = 1 - weight + weight * accent.b
          const at = (sz * width + sx) * 4
          into[at] = byte(r + (regionTint.r - r) * warm)
          into[at + 1] = byte(g + (regionTint.g - g) * warm)
          into[at + 2] = byte(b + (regionTint.b - b) * warm)
        }
      }
    }
    // The rows the brush crossed alone are sent again.
    tint.texture.writeRows(
      Math.min(...rects.map(rect => rect.minZ)),
      Math.max(...rects.map(rect => rect.maxZ)),
    )
    return true
  }

  return {
    sync,
    /**
     * The level's grass types: their blades grown by the engine on each terrain drawn whose paint
     * layers hold theirs, again where a type changed (`bladesField.ts`). The list is compared by
     * identity: an edit replaces it.
     */
    grass(types: readonly GrassType[]) {
      if (types === grass) return
      grass = types
      regrow()
    },
    /**
     * Whether every blade is drawn at its variety's own density, none thinned by the quality: the
     * editor's Foliage mode, as it draws every copy (`ALL_DRAWN`). Changed live, nothing regrown.
     */
    allDrawn(on: boolean) {
      if (on === allDrawn) return
      allDrawn = on
      regrow()
    },
    /** Every enabled terrain made: what the play mode waits for before it walks on them. */
    async ready(layers: readonly WorldLayer[], infos: readonly LayerInfo[]): Promise<void> {
      const paths = enabledTerrains(layers).map(layer => layer.heightmap.assetId)
      await Promise.allSettled(paths.map(path => host.files.loadHeightmap(path)))
      sync(layers, infos)
      // A terrain asked for again while one was awaited is awaited in its turn.
      for (;;) {
        const making = [...views.values()].flatMap(view =>
          view.making ? [view.making.promise] : [],
        )
        if (making.length === 0) break
        await Promise.allSettled(making)
      }
      await Promise.all(
        [...views.values()].flatMap(view => [
          ...(view.terrain ? [built(view.terrain)] : []),
          ...(view.weightsLoading ? [view.weightsLoading.until] : []),
        ]),
      )
    },
    /** The nearest terrain the ray meets, from the samples (`reliefRay.ts`). */
    rayHit(origin: Point3, direction: Point3, reach = 10_000): TerrainHit | null {
      let best: TerrainHit | null = null
      for (const [terrainId, view] of views) {
        const surface = surfaceOf(view)
        if (!surface) continue
        const hit = rayHitSurface(surface, origin, direction, best?.distance ?? reach)
        if (hit && (!best || hit.distance < best.distance)) best = { ...hit, terrainId }
      }
      return best
    },
    /** The combined surface of one terrain as drawn now, for brushes and placement. */
    surface(terrainId: string): ReliefSurfaceRead | null {
      const view = views.get(terrainId)
      return view ? surfaceOf(view) : null
    },
    /** Tints a terrain again from its masks and the region, once the region moved. */
    retint(terrainId: string): void {
      const view = views.get(terrainId)
      const layer = view?.wanted
      const samples = view?.held?.samples
      if (!view || !layer || !samples) return
      if (writeTint(view, layer, samples, [wholeRect(samples)])) host.onChange()
    },
    /**
     * A picture changed: each terrain whose ground reads it reads it again into a look of its own,
     * put on once its pictures are in — the ground never shows plain between two strokes.
     */
    pictureChanged(path: string): void {
      for (const view of views.values()) {
        const { applied } = view
        // Its albedos are what it reads by URL; the weights come from the decoded cache.
        const reads = applied?.groundMaterials.some(ground => ground.albedo.assetId === path)
        if (!applied || !view.look || !reads) continue
        view.pending?.dispose()
        const next: TerrainMaterial = lookOf(
          view,
          applied,
          () => {
            if (view.pending !== next || !view.applied) return
            // Placed as the terrain stands now, which it may have moved since it was asked for.
            next.place(view.applied, view.tint)
            view.pending = null
            view.look = wear(view, next)
            host.onChange()
          },
          () => {
            // Let go: the look worn stays.
            if (view.pending !== next) return
            view.pending = null
            next.dispose()
          },
        )
        view.pending = next
        // The drawn terrain's layers are what the new look blends.
        if (view.terrain && view.drawn) next.attach(view.terrain, view.drawn.ground.key)
      }
    },
    /**
     * Live ground weights, written by the paint brush before the stroke is saved: over `pixels`,
     * the ones its dabs reach, or where the picture differs from the last written when none.
     */
    paintGround(terrainId: string, paint: GroundPaint, pixels?: PixelRect): boolean {
      const view = views.get(terrainId)
      return view ? groundWeights.paint(view, paint, pixels) : false
    },
    /** A stroke that could not be saved: the terrain draws the document's picture again. */
    releaseGround(terrainId: string): void {
      const view = views.get(terrainId)
      if (view) groundWeights.release(view)
    },
    dispose() {
      blades.dispose()
      grass = []
      for (const [id, view] of [...views]) drop(id, view)
      group.destroy()
    },
  }
}

/** The terrain where the level puts it: its first sample at the origin, scaled to its steps. */
function place(terrain: Terrain, extent: ReliefExtent, grid: EngineTerrainGrid): void {
  terrain.position.set(extent.origin.x, 0, extent.origin.z)
  terrain.scale.set(grid.scaleX, 1, grid.scaleZ)
}

/** Whether two sets of engine layers are made alike. */
const sameGround = (one: EngineGround, other: EngineGround): boolean => one.key === other.key

function sameGrid(one: EngineTerrainGrid, other: EngineTerrainGrid): boolean {
  return (
    one.components[0] === other.components[0] &&
    one.components[1] === other.components[1] &&
    one.grain === other.grain &&
    one.quad === other.quad &&
    one.ownX === other.ownX &&
    one.ownZ === other.ownZ
  )
}

function surfaceOf(view: TerrainView): ReliefSurfaceRead | null {
  const held = view.held
  if (!held) return null
  return { samples: held.samples, extent: held.extent, read: held.read, range: view.range }
}

function needsRebuild(
  held: Held | null,
  samples: HeightmapSamples,
  grain: number,
  extent: ReliefExtent,
  edits: readonly TerrainEditLayer[],
): boolean {
  if (!held || held.samples !== samples || held.grain !== grain) return true
  // The origin only places the terrain (`place`): a move reads and writes nothing again.
  const { size, elevation } = held.extent
  return (
    blendChanged(held.edits, edits) ||
    !sameExtent({ origin: extent.origin, size, elevation }, extent)
  )
}

/** Whether two extents start at the same point. */
const sameOrigin = (one: ReliefExtent, other: ReliefExtent): boolean =>
  one.origin.x === other.origin.x && one.origin.z === other.origin.z

/** Whether two rects cover the same samples. */
const sameRect = (one: SampleRect, other: SampleRect): boolean =>
  one.minX === other.minX &&
  one.maxX === other.maxX &&
  one.minZ === other.minZ &&
  one.maxZ === other.maxZ

/** `range` grown to hold `own`: never narrowed by a stroke, only by a terrain made again. */
function widened(range: { min: number; max: number }, own: { min: number; max: number }) {
  return { min: Math.min(range.min, own.min), max: Math.max(range.max, own.max) }
}

/** `rect`, chunk-local, in the terrain's samples. */
const offset = (rect: SampleRect, by: { minX: number; minZ: number }): SampleRect => ({
  minX: rect.minX + by.minX,
  maxX: rect.maxX + by.minX,
  minZ: rect.minZ + by.minZ,
  maxZ: rect.maxZ + by.minZ,
})

const byte = (value: number) => Math.round(clamp(value, 0, 1) * 255)

/**
 * Per chunk, chunk-local, the samples whose deltas moved between two edit lists: `heights`, sculpt
 * or painted mask — the combined height can move nowhere else (a slope mask aside, one sample
 * around), so a patch compares only there rather than every sample of each dirtied chunk twice —;
 * `painted`, the painted masks' alone, what the tint reads.
 */
function movedSamples(
  before: readonly TerrainEditLayer[],
  after: readonly TerrainEditLayer[],
  samples: HeightmapSamples,
  grain: number,
): { heights: Map<string, SampleRect>; painted: Map<string, SampleRect> } {
  const heights = new Map<string, SampleRect>()
  const painted = new Map<string, SampleRect>()
  const previous = new Map(before.map(edit => [edit.id, edit]))
  const next = new Map(after.map(edit => [edit.id, edit]))
  const compare = (
    left: ReliefSculpt | undefined,
    right: ReliefSculpt | undefined,
    into: readonly Map<string, SampleRect>[],
  ) => {
    const held = payloadsOf(left)
    const wanted = payloadsOf(right)
    for (const [key, chunk] of new Map([...held, ...wanted])) {
      const from = held.get(key)?.payload ?? ''
      const to = wanted.get(key)?.payload ?? ''
      if (from === to) continue
      const { width, height } = chunkLayout(
        chunk.column,
        chunk.row,
        samples.width,
        samples.height,
        grain,
      )
      const rect = differingRect(
        unpackDeltas(from, width * height),
        unpackDeltas(to, width * height),
        width,
      )
      if (!rect) continue
      for (const moved of into) {
        const own = moved.get(key)
        moved.set(key, joinPixelRects(own ?? null, rect))
      }
    }
  }
  for (const id of new Set([...previous.keys(), ...next.keys()])) {
    compare(previous.get(id)?.sculpt, next.get(id)?.sculpt, [heights])
    const masks = [paintedWeights(previous.get(id)?.mask), paintedWeights(next.get(id)?.mask)]
    compare(masks[0], masks[1], [heights, painted])
  }
  return { heights, painted }
}

/** Where two arrays laid row by row `width` wide disagree, or null. */
function differingRect(one: Float32Array, other: Float32Array, width: number): SampleRect | null {
  let rect: SampleRect | null = null
  for (let at = 0; at < one.length; at++) {
    if (one[at] === other[at]) continue
    const x = at % width
    rect = grownTo(rect, x, (at - x) / width)
  }
  return rect
}
