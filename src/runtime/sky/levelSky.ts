import { messageOf } from '@shared/guards'
import { isAtOrUnder } from '@shared/domain/folder'
import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { LevelSettings, Sky } from '@/model/level'
import { isSkyDocument } from '@/model/skybox'
import type { PaintedSkies } from './hungPanorama'
import { skyAsDrawn } from '@/model/skyDrawn'
import { fetchBytes } from '../assetRead'
import type { AssetSource } from '../build'
import type { HungPanorama } from './hungPanorama'
import {
  dressOfDocument,
  dressOfFile,
  dressSun,
  skyContentOf,
  skyLitBy,
  type SkyDress,
} from './skyDress'
import type { SkyCube } from './skyLight'
import { createSkyWrites, withBackdrop } from './skyBackdrop'
import { underWay } from '../worldWork'

/**
 * How wide a level's picture hangs. Twice what the sky's viewer works at: a game looks at a quarter
 * of a turn over a whole screen, and at 2048 that is a screen of stretched pixels.
 */
const LEVEL_SKY_WIDTH = 4096

/** What a level's sky reads through, the editor's or a game's. */
type LevelSkyHost = {
  assets: AssetSource
  warn: (text: string) => void
  /**
   * Told a path whose content may have moved: a sky's open tab, a file written or taken away. The
   * editor's alone: a game's files do not change, and Play plays the level as it stood.
   */
  watch?: (listen: (path: string) => void) => () => void
  /** The editor's float pictures painted unsaved, which its backdrop shows as painted. */
  painted?: PaintedSkies
}

type Hanging = {
  panorama: HungPanorama
  applySun: (dress: SkyDress) => void
  letGo: () => void
}

/**
 * A level's sky for the life of a world: the module's parts, and among them what the level hangs
 * (`LevelSettings.skybox`) as the module's backdrop, drawn at infinity, with its grading, its sun
 * and the light it gives the module's sky light. The one writer of `scene.sky` and
 * `scene.background`.
 *
 * What hangs is built with the first level that hangs something and goes with the last: a level
 * without a skybox holds nothing more than its parts.
 */
export function createLevelSky(engine: Engine, world: World, host: LevelSkyHost) {
  const { scene } = world
  const { assets, warn, watch, painted } = host
  let parts: Sky = false
  let wanted: string | null = null
  let dress: SkyDress | null = null
  let hanging: Hanging | null = null
  /**
   * The panorama hung let go, none left hanging: the sky written without it first, so it never
   * names a texture freed — the world may outlive it, and its own dispose may still read its sky.
   */
  const takeDown = () => {
    const gone = hanging
    hanging = null
    writeSky()
    gone?.letGo()
  }
  /** Bumped by every read of what the level names, and by `dispose`: an older one lands nowhere. */
  let reads = 0
  let reading: Promise<void> = Promise.resolve()
  /** The backdrop turns at once; the light, which costs a rebuild, once the hand settles. */
  let settledTurn = 0

  /**
   * Written when it moved (`createSkyWrites`): what hangs is its backdrop, the module on for it
   * alone where the level switches every other part off.
   */
  const writeSky = () => {
    const cube: SkyCube | null = hanging?.panorama.cube() ?? null
    const light = cube && dress && { intensity: dress.intensity, rotationY: settledTurn }
    const backdrop = hanging?.panorama.backdrop.part() ?? null
    if (!writes.due([parts, light], cube, backdrop)) return
    scene.sky = withBackdrop(skyLitBy(parts, cube && light && { cube, ...light }), backdrop)
    world.invalidate()
  }
  const writes = createSkyWrites(writeSky)

  const hangingOf = async (): Promise<Hanging> => {
    const [{ createHungPanorama }, { createSkySun }] = await Promise.all([
      import('./hungPanorama'),
      import('./skySun'),
    ])
    const panorama = createHungPanorama(engine, {
      maxWidth: LEVEL_SKY_WIDTH,
      read: async path => fetchBytes(await assets.url(path)),
      // A film behind a hidden backdrop has nothing to draw; its light follows through `onLight`.
      onFrame: () => {
        if (panorama.backdrop.part()?.visible) world.invalidate()
      },
      onBackdrop: writes.request,
      onHung: () => world.invalidate(),
      onLight: () => {
        settledTurn = dress?.adjustments.rotationY ?? 0
        writes.request()
      },
      onProblem: (path, _problem, message) => warn(`The sky ${path} cannot be shown: ${message}`),
      watch,
      // 4096 wide, regraded at each step of a slider in the sky's tab: once the hand settles.
      settleGrade: true,
      painted,
    })
    const sun = createSkySun(engine, scene)
    return {
      panorama,
      applySun: worn => sun.apply(dressSun(parts, worn)),
      letGo() {
        panorama.dispose()
        sun.dispose()
      },
    }
  }

  /** Puts `next` on: a read that a newer one overtook while what hangs was fetched lands nowhere. */
  const wear = async (next: SkyDress | null, read: number) => {
    if (next && !hanging) {
      const made = await hangingOf()
      if (read !== reads) return made.letGo()
      hanging = made
    }
    dress = next
    const worn = hanging
    if (!worn) return writeSky()
    if (!next) return takeDown()
    const { panorama } = worn
    // One sky for all of it: each write has the engine read the light's whole cube again.
    writes.together(() => {
      worn.applySun(next)
      panorama.backdrop.setIntensity(next.intensity)
      panorama.backdrop.setVisible(next.showBackground)
      // Asked for first, so a grade that comes with another file waits for it rather than
      // regrading the picture on its way out.
      panorama.load(next.source)
      panorama.grade(next.adjustments)
    })
    world.invalidate()
    await panorama.settled()
  }

  /** What the level names, read again: the open tab's first, the file otherwise. */
  const refresh = () => {
    const read = ++reads
    const path = wanted
    reading = (async () => {
      let next: SkyDress | null = null
      if (path) {
        try {
          next = isSkyDocument(path)
            ? dressOfDocument(skyContentOf(await assets.read(path), path))
            : dressOfFile(path)
        } catch (error) {
          if (read === reads) warn(`The sky ${path} cannot be read: ${messageOf(error)}`)
        }
      }
      if (read === reads) await wear(next, read)
    })().catch((error: unknown) => {
      if (read === reads)
        warn(`${path ? `The sky ${path}` : 'The sky'} cannot be shown: ${messageOf(error)}`)
    })
    underWay(world, reading)
  }

  // What hangs reads its own file again (`createHungPanorama`); this reads what names it, taken
  // away alone or with its folder.
  const stopWatching = watch?.(path => {
    if (wanted && isAtOrUnder(wanted, path)) refresh()
  })

  return {
    /**
     * The level's backdrop as its settings say. `sky` is for a view that takes a part away, the
     * Fog show flag; a game passes the level's own.
     */
    apply(settings: LevelSettings, sky: Sky = settings.sky) {
      scene.background = engine.math.color(settings.background)
      parts = skyAsDrawn(sky)
      const path = settings.skybox ?? null
      if (path !== wanted) {
        wanted = path
        refresh()
      }
      if (dress) hanging?.applySun(dress)
      writeSky()
    },
    /** Once what the level names has been read and hung, or found wanting and said so. */
    settled: () => reading,
    dispose() {
      reads++
      stopWatching?.()
      takeDown()
      writes.forget()
    },
  }
}
