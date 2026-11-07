import { isPlainRecord } from '@shared/guards'
import { SKY_PARTS, type JsonValue, type LevelSettings, type Sky, type SkyPartName } from './level'
import { skyAsDrawn } from './skyDrawn'

/**
 * A level's sky read part by part, one way for every reader: the panel, the action that writes
 * the settings, and the scene a game and the editor draw.
 */

/** The sky said part by part. */
type SkyParts = Exclude<Sky, boolean>

/** One part: on, off, or on with its fields. */
export type SkyPart = SkyParts[keyof SkyParts]

/** The sky as parts: `true` turns every part on, `false` none; an object says each part. */
export const partsOf = (sky: Sky): SkyParts =>
  typeof sky === 'boolean' ? Object.fromEntries(SKY_PARTS.map(part => [part, sky])) : sky

/** Whether a part is on: one left unnamed stays on, as the engine reads it. */
export const isOn = (part: SkyPart): boolean => part !== false

/** A part's own fields: none for a part said in one word. */
export const fieldsOf = (part: SkyPart): Record<string, JsonValue> =>
  isPlainRecord(part) ? part : {}

/**
 * What a picture stands for, hung alone: the air, the module's sun, the fog and the clouds, each
 * named off because a part left unnamed stays on. The sky light stays, to take its radiance from it.
 */
export const REPLACED_BY_PICTURE: SkyParts = {
  atmosphere: false,
  sun: false,
  heightFog: false,
  clouds: false,
}

/** A part on, keeping the fields it has. */
const onWithFields = (part: SkyPart): true | Record<string, JsonValue> =>
  isPlainRecord(part) ? part : true

/** The parts under a picture alone: those it stands for off, the sky light on with its fields. */
export const pictureAlone = (parts: SkyParts): SkyParts => ({
  ...REPLACED_BY_PICTURE,
  skyLight: onWithFields(parts.skyLight),
})

/** The parts a picture stands for, by name. */
const PICTURE_PARTS = SKY_PARTS.filter(part => REPLACED_BY_PICTURE[part] !== undefined)

/**
 * Whether the physical sky stands: one of the parts a picture stands for drawn, unnamed or said.
 * Clouds without the air draw nothing (`skyAsDrawn`): a picture would go behind an empty sky.
 */
export const physicalSkyOn = (sky: Sky): boolean => {
  const parts = partsOf(skyAsDrawn(sky))
  return PICTURE_PARTS.some(part => isOn(parts[part]))
}

/** A part as it stands, as it is set aside: one left unnamed stands on. */
const standing = (parts: SkyParts, part: SkyPartName): NonNullable<SkyPart> => parts[part] ?? true

/** Whether a part is on under a picture alone: the sky light, unnamed there, reads on. */
const onAlone = (part: SkyPartName): boolean => isOn(REPLACED_BY_PICTURE[part])

/**
 * Each part `written` turns on or off as a picture alone does, as it stood. A part it leaves as it
 * was, clouds already off or a sky light already on, has nothing to give back; nor has one it
 * writes otherwise, which taken down stays as written (`givenBack`). On or off is what counts: a
 * sky light turned on with fields of its own is the picture's all the same.
 */
function asideOf(parts: SkyParts, written: SkyParts): SkyParts {
  const changed = SKY_PARTS.filter(
    part => isOn(parts[part]) !== onAlone(part) && isOn(written[part]) === onAlone(part),
  )
  return Object.fromEntries(changed.map(part => [part, standing(parts, part)]))
}

/** What a level hung before `skyAside` existed had aside: the parts a picture stands for, on. */
const ASIDE_UNKNOWN: SkyParts = Object.fromEntries(PICTURE_PARTS.map(part => [part, true]))

/** What waits aside while a picture hangs, `ASIDE_UNKNOWN` for a level hung before `skyAside`. */
const keptAside = (settings: Pick<LevelSettings, 'skyAside'>): SkyParts =>
  settings.skyAside ?? ASIDE_UNKNOWN

/**
 * The parts as a picture comes down: each part it set aside comes back as it stood, unless it was
 * turned on or off while the picture hung, which keeps the change; the others stay as they are.
 * The sky light it lit goes off with it, however tuned since.
 */
function givenBack(parts: SkyParts, aside: SkyParts): SkyParts {
  const untouched = SKY_PARTS.filter(
    part => aside[part] !== undefined && isOn(parts[part]) === onAlone(part),
  )
  return { ...parts, ...Object.fromEntries(untouched.map(part => [part, aside[part]])) }
}

/** Whether a part is on with no field of its own: `true`, `{}`, or left unnamed. */
const onBare = (part: SkyPart): boolean => isOn(part) && Object.keys(fieldsOf(part)).length === 0

/**
 * A patch that says the parts while a picture hangs: each part it turns back on that `skyAside`
 * keeps on comes back as kept when said bare, keeps its own fields otherwise, and `skyAside`
 * forgets it, which would otherwise give it back stale as the picture comes down.
 */
function turnedBackOn(
  settings: Pick<LevelSettings, 'sky' | 'skyAside'>,
  patch: Partial<LevelSettings>,
): Partial<LevelSettings> {
  if (patch.sky === undefined) return patch
  const parts = partsOf(settings.sky)
  const written = partsOf(patch.sky)
  const aside = keptAside(settings)
  const back = SKY_PARTS.filter(
    part =>
      !isOn(parts[part]) && isOn(written[part]) && aside[part] !== undefined && isOn(aside[part]),
  )
  if (!back.length) return patch
  const kept = back.filter(part => onBare(written[part]))
  const left = SKY_PARTS.filter(part => aside[part] !== undefined && !back.includes(part))
  return {
    ...patch,
    sky: { ...written, ...Object.fromEntries(kept.map(part => [part, aside[part]])) },
    skyAside: Object.fromEntries(left.map(part => [part, aside[part]])),
  }
}

/** The parts once what hangs comes down, each set aside given back (`withSkyParts`). */
export const partsTakenDown = (settings: Pick<LevelSettings, 'sky' | 'skyAside'>): SkyParts =>
  givenBack(partsOf(settings.sky), keptAside(settings))

/**
 * A settings patch as it lands. A picture hung where nothing hung goes behind the physical sky
 * while it is drawn (`physicalSkyOn`), every part left as it is and nothing set aside; with none of
 * those parts drawn, it stands alone: the parts it stands for off and the sky light on, keeping its
 * fields, for the picture is what lights it, what that changed waiting in `skyAside`. A patch that
 * says the parts keeps its own; one that also hangs a picture sets aside, beside what already
 * waits, each part it turns as a picture alone does. While a picture hangs, every patch, a
 * take-down too, first gives a part it turns back on bare its kept fields, and `skyAside` forgets
 * every part it turns back on (`turnedBackOn`). What hung taken down gives back each part set aside
 * as it stood, and empties `skyAside`; a replacement leaves the parts as they are.
 */
export function withSkyParts(
  settings: Pick<LevelSettings, 'sky' | 'skybox' | 'skyAside'>,
  patch: Partial<LevelSettings>,
): Partial<LevelSettings> {
  if (settings.skybox) {
    const landed = turnedBackOn(settings, patch)
    if (patch.skybox !== undefined && !patch.skybox)
      return { ...landed, sky: landed.sky ?? partsTakenDown(settings), skyAside: undefined }
    if (!patch.skybox || patch.sky === undefined) return landed
    const aside = asideOf(partsOf(settings.sky), partsOf(patch.sky))
    return { ...landed, skyAside: { ...(landed.skyAside ?? keptAside(settings)), ...aside } }
  }
  if (!patch.skybox) return patch
  const parts = partsOf(settings.sky)
  if (patch.sky !== undefined) return { ...patch, skyAside: asideOf(parts, partsOf(patch.sky)) }
  // Nothing set aside, written: left absent, it would read as a level hung before `skyAside`.
  if (physicalSkyOn(parts)) return { ...patch, skyAside: {} }
  const alone = pictureAlone(parts)
  return { ...patch, sky: alone, skyAside: asideOf(parts, alone) }
}
