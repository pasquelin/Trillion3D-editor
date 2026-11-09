import { messageOf } from '@shared/guards'
import { isAtOrUnder } from '@shared/domain/folder'
import type { Object3D, World } from 'trillion3d'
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

/**
 * Metres. A sky material is drawn after the opaque surfaces with no depth of its own: the air, the
 * fog and the clouds lie over it at any distance (measured), and only what stands beyond it is
 * covered. A perspective camera draws to infinity, whatever its `far`; an orthographic one stops at
 * its plane, so a side view of the quad layout shows no dome.
 */
const DOME_RADIUS = 100_000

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
  /** The editor's float pictures painted unsaved, which its dome shows as painted. */
  painted?: PaintedSkies
}

type Hanging = {
  panorama: HungPanorama
  applySun: (dress: SkyDress) => void
  letGo: () => void
}

/**
 * A level's sky for the life of a world: the module's parts, and beside them what the level hangs
 * (`LevelSettings.skybox`) on a dome that follows the camera, with its grading, its sun and the
 * light it gives the module's sky light. The one writer of `scene.sky` and `scene.background`.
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
  /** Bumped by every read of what the level names, and by `dispose`: an older one lands nowhere. */
  let reads = 0
  let reading: Promise<void> = Promise.resolve()
  let writtenKey: string | null = null
  let writtenCube: SkyCube | null = null
  /** The dome turns at once; the light, which costs a rebuild, once the hand settles. */
  let settledTurn = 0

  /** Written on a change only: `scene.sky` rebuilds the module. */
  const writeSky = () => {
    const cube = hanging?.panorama.cube() ?? null
    const light = cube && dress && { intensity: dress.intensity, rotationY: settledTurn }
    // The cube by identity: a million numbers say nothing a key could hold.
    const key = JSON.stringify([parts, light])
    if (key === writtenKey && cube === writtenCube) return
    writtenKey = key
    writtenCube = cube
    scene.sky = skyLitBy(parts, cube && light && { cube, ...light })
    world.invalidate()
  }

  const hangingOf = async (): Promise<Hanging> => {
    const [{ createHungPanorama }, { createSkySun }] = await Promise.all([
      import('./hungPanorama'),
      import('./skySun'),
    ])
    const panorama = createHungPanorama(engine, {
      radius: DOME_RADIUS,
      maxWidth: LEVEL_SKY_WIDTH,
      read: async path => fetchBytes(await assets.url(path)),
      // A film behind a hidden dome has nothing to draw; its light follows through `onLight`.
      onFrame: () => {
        if (panorama.dome.mesh.visible) world.invalidate()
      },
      onHung: () => world.invalidate(),
      onLight: () => {
        settledTurn = dress?.adjustments.rotationY ?? 0
        writeSky()
      },
      onProblem: (path, _problem, message) => warn(`The sky ${path} cannot be shown: ${message}`),
      watch,
      // 4096 wide, regraded at each step of a slider in the sky's tab: once the hand settles.
      settleGrade: true,
      painted,
    })
    scene.add(panorama.dome.mesh)
    const sun = createSkySun(engine, scene)
    let at: { x: number; y: number; z: number } | null = null
    const stopFollowing = world.beforeFrame(() => {
      const { x, y, z } = world.camera.getWorldPosition()
      if (at?.x === x && at.y === y && at.z === z) return
      at = { x, y, z }
      panorama.dome.follow(x, y, z)
    })
    return {
      panorama,
      applySun: worn => sun.apply(dressSun(parts, worn)),
      letGo() {
        stopFollowing()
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
    if (!hanging) return writeSky()
    if (!next) {
      hanging.letGo()
      hanging = null
      return writeSky()
    }
    hanging.applySun(next)
    const { panorama } = hanging
    panorama.dome.setIntensity(next.intensity)
    panorama.dome.setVisible(next.showBackground)
    // Asked for first, so a grade that comes with another file waits for it rather than regrading
    // the picture on its way out.
    panorama.load(next.source)
    panorama.grade(next.adjustments)
    writeSky()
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
    })()
  }

  // What hangs reads its own file again (`createHungPanorama`); this reads what names it, taken
  // away alone or with its folder.
  const stopWatching = watch?.(path => {
    if (wanted && isAtOrUnder(wanted, path)) refresh()
  })

  return {
    /** What a ray through the level must pass by: what hangs is no surface of it. */
    surfaces(): Object3D[] {
      return hanging ? [hanging.panorama.dome.mesh] : []
    },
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
      hanging?.letGo()
      hanging = null
    },
  }
}
