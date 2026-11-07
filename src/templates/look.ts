import type { JsonValue, LevelSettings, PostSettings } from '@/model/level'
import { hexToLinear } from '@shared/color'

/**
 * ADS's scene world (`SceneWorld`: environment, background, fog, tone mapping, exposure) as a
 * level's sky, background, engine settings and post. The mapping, once for every template:
 * - an environment drawn behind the scene is the engine's air, its sky light the environment's
 *   light; a background colour is the level's background with no air;
 * - ADS's own lights stay the level's, so the sky module's sun is off: the brightest directional
 *   light of the level is the air's sun;
 * - a linear fog is the height fog's linear law, its colour in linear RGB;
 * - ACES is the filmic curve's `standardAces` method, AgX the plain film curve;
 * - the exposure is ADS's fixed multiplier; nothing glows, darkens corners or is occluded that
 *   ADS does not draw (the engine's own bloom, vignette, local exposure and SSAO are off).
 */

export type Fog = { color: string; near: number; far: number }

export type World = {
  /** A colour, or `environment`: the environment drawn behind the scene. */
  background: string
  envIntensity: number
  fog?: Fog
  toneMapping: 'agx' | 'aces' | 'none'
  exposure: number
}

/** ADS's `NEW_SCENE_WORLD`: the studio environment, drawn behind, under AgX. */
export const NEW_SCENE: World = {
  background: 'environment',
  envIntensity: 1,
  toneMapping: 'agx',
  exposure: 1,
}

/** ADS's environment presets (`environmentPresets.ts`), the fields a template reads. */
export const PRESETS = {
  studio: { background: '#2b2f36', envIntensity: 1.4, toneMapping: 'aces', exposure: 1 },
  product: { background: '#e8e8ea', envIntensity: 1.6, toneMapping: 'aces', exposure: 1 },
  outdoor: {
    background: 'environment',
    envIntensity: 1.8,
    fog: { color: '#b6c6d8', near: 25, far: 140 },
    toneMapping: 'aces',
    exposure: 1,
  },
  night: { background: '#0b0e14', envIntensity: 0.15, toneMapping: 'aces', exposure: 1.6 },
} satisfies Record<string, World>

export function look(world: World): Pick<LevelSettings, 'sky' | 'background' | 'engine' | 'post'> {
  const drawn = world.background === 'environment'
  return {
    sky: {
      atmosphere: drawn,
      sun: false,
      skyLight: { intensity: world.envIntensity },
      heightFog: world.fog
        ? { color: hexToLinear(world.fog.color), near: world.fog.near, far: world.fog.far }
        : false,
      clouds: false,
    },
    background: drawn ? '#33363b' : world.background,
    engine: {
      values: {
        ...(world.toneMapping === 'none'
          ? {}
          : { tonemappingMethod: world.toneMapping === 'aces' ? 'standardAces' : 'filmic' }),
        ambientOcclusion: false,
        localExposureHighlightContrast: 1,
        localExposureShadowContrast: 1,
      },
    },
    post: {
      exposure: world.exposure,
      toneMapping: world.toneMapping === 'none' ? 'none' : 'filmic',
      vignette: 0,
      bloom: { intensity: 0 },
    },
  }
}

type Fields = Record<string, JsonValue>

/**
 * A scene mood: ADS's world and what it has no room for, each by the engine's own field names. These
 * scenes are the editor's own, so the ambient occlusion ADS does not draw stays on.
 */
export type Mood = World & {
  /** The air's fields, over the engine's Earth (a `background` of `environment` draws it). */
  air?: Fields
  skyLight?: Fields
  /** The height fog's own law, in place of `fog`: left black, an atmosphere gives it its colour. */
  heightFog?: Fields
  /** Clouds: the engine's layer, or its fields. They need the air. */
  clouds?: true | Fields
  /** Engine settings by field (`engine.schema`). */
  values?: Fields
  post?: PostSettings
}

export function mood({
  air,
  skyLight,
  heightFog,
  clouds,
  values,
  post,
  ...world
}: Mood): Pick<LevelSettings, 'sky' | 'background' | 'engine' | 'post'> {
  const base = look(world)
  return {
    ...base,
    sky: {
      ...(typeof base.sky === 'object' ? base.sky : {}),
      ...(air ? { atmosphere: air } : {}),
      skyLight: { intensity: world.envIntensity, ...skyLight },
      ...(heightFog ? { heightFog } : {}),
      ...(clouds ? { clouds } : {}),
    },
    engine: { values: { ...base.engine?.values, ambientOcclusion: true, ...values } },
    post: { ...base.post, ...post },
  }
}
