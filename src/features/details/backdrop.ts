import type { SkyboxContent } from '@shared/domain/skybox'
import { SKY_PARTS, type LevelSettings, type Sky } from '@/model/level'
import { isOn, partsOf, partsTakenDown, physicalSkyOn, pictureAlone } from '@/model/skyParts'

/** What stands behind the scene: the engine's sky, a file hung as its backdrop, or one colour. */
export type Backdrop = 'sky' | 'skybox' | 'color'
export const BACKDROPS: readonly Backdrop[] = ['sky', 'skybox', 'color']

/** Whether a part of the sky is on: with none, the colour is what stands behind. */
function anyPartOn(sky: Sky): boolean {
  const parts = partsOf(sky)
  return SKY_PARTS.some(part => isOn(parts[part]))
}

/** A picture alone reads as a skybox; behind the physical sky, it is that sky's backdrop. */
export function backdropOf({ sky, skybox }: Pick<LevelSettings, 'sky' | 'skybox'>): Backdrop {
  if (skybox && !physicalSkyOn(sky)) return 'skybox'
  return anyPartOn(sky) ? 'sky' : 'color'
}

/**
 * What choosing a kind writes, `null` for nothing to write, the kind the level reads included.
 * ADS's `environmentOfKind`: a skybox opens on the picture already behind the sky, else on the
 * project's first sky or picture, `first`, and with none to offer the choice stays as it was, the
 * slot beside it being where one lands. It hangs alone: the parts it stands for go off in the same
 * patch, and `withSkyParts` sets them aside to give back. The setting is written only where it was
 * held: choosing a kind must not change the file of a level that never had one.
 */
export function backdropPatch(
  kind: Backdrop,
  settings: Pick<LevelSettings, 'sky' | 'skybox' | 'skyAside'>,
  first: string | undefined,
): Partial<LevelSettings> | null {
  if (kind === backdropOf(settings)) return null
  if (kind === 'skybox') {
    const skybox = settings.skybox || first
    return skybox ? { skybox, sky: pictureAlone(partsOf(settings.sky)) } : null
  }
  if (kind === 'sky') {
    if (!settings.skybox) return { sky: true }
    // Taking down what hangs gives each part back as it stood (`withSkyParts`): `sky: true` would
    // reset what the level had tuned. With no physical part to come back, a sky light alone or
    // none, the level would show its colour, against the choice: the whole sky then.
    return physicalSkyOn(partsTakenDown(settings)) ? { skybox: null } : { skybox: null, sky: true }
  }
  return { sky: false, ...(settings.skybox ? { skybox: null } : {}) }
}

/**
 * Whether a colour is drawn behind what hangs: a file covers it, and so does a sky document with a
 * picture it shows. `document` is that sky once read, `null` for a file or until it is.
 */
export function skyboxHidesColor(
  skybox: LevelSettings['skybox'],
  document: SkyboxContent | null,
): boolean {
  if (!skybox) return false
  return !document || (document.source !== null && document.environment.showBackground)
}
