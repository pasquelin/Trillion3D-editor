import { describe, expect, it } from 'vitest'
import { createSkyboxContent } from '@shared/domain/skybox'
import type { LevelSettings } from '@/model/level'
import { partsOf, REPLACED_BY_PICTURE, withSkyParts } from '@/model/skyParts'
import { backdropOf, backdropPatch, skyboxHidesColor } from './backdrop'

const FIRST = 'Skyboxes/Dusk.gltf'
const PICTURE = 'Images/dusk.png'

type Backed = Pick<LevelSettings, 'sky' | 'skybox' | 'skyAside'>

/** A patch landed as `updateSettings` lands it, for the panel and for an agent alike. */
const land = (settings: Backed, patch: Partial<LevelSettings> | null): Backed => {
  if (!patch) throw new Error('nothing to write')
  return { ...settings, ...withSkyParts(settings, patch) }
}

/** A physical sky tuned part by part, each named. */
const TUNED = {
  atmosphere: { rayleighScale: 2 },
  sun: true,
  heightFog: { fogDensity: 0.02 },
  clouds: { thicknessKm: 3 },
  skyLight: { intensity: 2 },
}

describe('the kind of backdrop a level has', () => {
  // Clouds without the air draw nothing: the picture is all there is to see.
  it('reads a picture alone as a skybox, one behind a physical part drawn as the sky', () => {
    expect(backdropOf({ sky: { ...REPLACED_BY_PICTURE, skyLight: true }, skybox: PICTURE })).toBe(
      'skybox',
    )
    expect(backdropOf({ sky: false, skybox: PICTURE })).toBe('skybox')
    expect(backdropOf({ sky: true, skybox: PICTURE })).toBe('sky')
    expect(backdropOf({ sky: { ...REPLACED_BY_PICTURE, clouds: {} }, skybox: PICTURE })).toBe(
      'skybox',
    )
    expect(backdropOf({ sky: { ...REPLACED_BY_PICTURE, heightFog: {} }, skybox: PICTURE })).toBe(
      'sky',
    )
  })

  it('reads the sky while a part is on, the colour once none is', () => {
    expect(backdropOf({ sky: true })).toBe('sky')
    expect(backdropOf({ sky: { clouds: false } })).toBe('sky')
    expect(backdropOf({ sky: false, skybox: null })).toBe('color')
    expect(backdropOf({ sky: { ...REPLACED_BY_PICTURE, skyLight: false } })).toBe('color')
  })
})

describe('a picture chosen in the sky’s row', () => {
  it('goes behind the physical sky, its clouds and fog kept, the level reading the sky', () => {
    const behind = land({ sky: TUNED }, { skybox: PICTURE })
    expect(behind.sky).toBe(TUNED)
    expect(backdropOf(behind)).toBe('sky')
  })

  it('gives nothing back as it comes down, every part as it was', () => {
    const behind = land({ sky: TUNED }, { skybox: PICTURE })
    const down = land(behind, { skybox: null })
    expect(down).toEqual({ sky: TUNED, skybox: null, skyAside: undefined })
  })

  it('stands alone under the colour, the level reading a skybox', () => {
    expect(backdropOf(land({ sky: false }, { skybox: PICTURE }))).toBe('skybox')
  })

  // Clouds left on with the air off draw nothing: no physical sky to go behind.
  it('stands alone before clouds the air does not draw, set aside as under the colour', () => {
    const sky = { ...REPLACED_BY_PICTURE, clouds: { thicknessKm: 3 } }
    const hung = land({ sky }, { skybox: PICTURE })
    expect(hung).toEqual({
      sky: { ...REPLACED_BY_PICTURE, skyLight: true },
      skybox: PICTURE,
      skyAside: { clouds: { thicknessKm: 3 } },
    })
    expect(backdropOf(hung)).toBe('skybox')
    expect(land(hung, { skybox: null }).sky).toEqual({ ...sky, skyLight: true })
  })
})

describe('choosing a kind of backdrop', () => {
  it('opens a skybox on the project’s first, the physical parts off until the sky comes back', () => {
    const patch = backdropPatch('skybox', { sky: TUNED }, FIRST)
    expect(patch).toEqual({
      skybox: FIRST,
      sky: { ...REPLACED_BY_PICTURE, skyLight: { intensity: 2 } },
    })
    const alone = land({ sky: TUNED }, patch)
    expect(backdropOf(alone)).toBe('skybox')

    const back = land(alone, backdropPatch('sky', alone, FIRST))
    expect(back).toEqual({ sky: TUNED, skybox: null, skyAside: undefined })
  })

  it('stands the picture behind the sky alone, kept, and gives the parts back the same way', () => {
    const behind = land({ sky: TUNED }, { skybox: PICTURE })
    const patch = backdropPatch('skybox', behind, FIRST)
    expect(patch).toEqual({
      skybox: PICTURE,
      sky: { ...REPLACED_BY_PICTURE, skyLight: { intensity: 2 } },
    })
    const alone = land(behind, patch)
    expect(backdropOf(alone)).toBe('skybox')
    expect(alone.skybox).toBe(PICTURE)

    expect(land(alone, backdropPatch('sky', alone, FIRST)).sky).toEqual(TUNED)
  })

  // Under a skybox, the air on again brings the physical sky back with its picture behind.
  it('reads the sky as the air comes back on under a skybox, the picture still behind', () => {
    const alone = land({ sky: TUNED }, backdropPatch('skybox', { sky: TUNED }, FIRST))
    const aired = land(alone, { sky: { ...REPLACED_BY_PICTURE, atmosphere: true } })
    expect(backdropOf(aired)).toBe('sky')
    expect(aired.skybox).toBe(FIRST)
  })

  // The panel's switch writes a part on bare: its fields wait in `skyAside`, not in the switch.
  it('gives the air turned back on under a skybox its fields, and forgets them aside', () => {
    const alone = land({ sky: TUNED }, backdropPatch('skybox', { sky: TUNED }, FIRST))
    const parts = partsOf(alone.sky)
    const aired = land(alone, { sky: { ...parts, atmosphere: {} } })
    expect(aired.sky).toEqual({ ...parts, atmosphere: { rayleighScale: 2 } })
    expect(aired.skyAside).toEqual({
      sun: true,
      heightFog: { fogDensity: 0.02 },
      clouds: { thicknessKm: 3 },
    })
    expect(land(aired, { skybox: null }).sky).toEqual(TUNED)

    // Off again while the picture hangs, the air stays off as it comes down: nothing stale.
    const unaired = land(aired, { sky: { ...parts, atmosphere: false } })
    expect(land(unaired, { skybox: null }).sky).toEqual({ ...TUNED, atmosphere: false })
  })

  it('writes nothing with no file to offer: the choice stays as it was', () => {
    expect(backdropPatch('skybox', { sky: true }, undefined)).toBeNull()
  })

  it('writes nothing for the kind the level already reads', () => {
    const alone = { sky: { ...REPLACED_BY_PICTURE, skyLight: true }, skybox: PICTURE }
    expect(backdropPatch('skybox', alone, FIRST)).toBeNull()
    expect(backdropPatch('sky', { sky: true, skybox: PICTURE }, FIRST)).toBeNull()
    expect(backdropPatch('sky', { sky: true }, FIRST)).toBeNull()
    expect(backdropPatch('color', { sky: false }, FIRST)).toBeNull()
  })

  it('takes what hangs down when it goes to the sky or the colour', () => {
    const hung = { sky: { ...REPLACED_BY_PICTURE, skyLight: true }, skybox: 'Images/a.png' }
    expect(backdropPatch('sky', hung, FIRST)).toEqual({ skybox: null })
    expect(backdropPatch('color', hung, FIRST)).toEqual({ sky: false, skybox: null })
    expect(backdropPatch('color', { sky: true, skybox: PICTURE }, FIRST)).toEqual({
      sky: false,
      skybox: null,
    })
  })

  // Taken down alone, it would give a level of one colour back its colour, against the click.
  it('lights the whole sky when what hangs would leave no part on', () => {
    const hung = land({ sky: false, skybox: null }, { skybox: 'Images/a.png' })
    const patch = backdropPatch('sky', hung, FIRST)
    expect(patch).toEqual({ skybox: null, sky: true })
    expect(backdropOf(land(hung, patch))).toBe('sky')
  })

  // A sky light alone would come back: the level would show its colour, against the click.
  it('lights the whole sky when only the sky light would come back', () => {
    const sky = { ...REPLACED_BY_PICTURE, skyLight: { intensity: 2 } }
    const alone = land({ sky }, backdropPatch('skybox', { sky }, FIRST))
    expect(backdropOf(alone)).toBe('skybox')
    const patch = backdropPatch('sky', alone, FIRST)
    expect(patch).toEqual({ skybox: null, sky: true })
    expect(backdropOf(land(alone, patch))).toBe('sky')
  })

  // The whole sky lit turns on what waits aside: clouds tuned with the air off keep their fields.
  it('lights the whole sky with the fields of the parts kept aside', () => {
    const sky = { ...REPLACED_BY_PICTURE, clouds: { thicknessKm: 3 } }
    const hung = land({ sky }, { skybox: PICTURE })
    const patch = backdropPatch('sky', hung, FIRST)
    expect(patch).toEqual({ skybox: null, sky: true })
    expect(land(hung, patch)).toEqual({
      sky: { ...partsOf(true), clouds: { thicknessKm: 3 } },
      skybox: null,
      skyAside: undefined,
    })
  })

  it('never adds the setting to a level that does not have it', () => {
    expect(backdropPatch('sky', { sky: false }, FIRST)).toEqual({ sky: true })
    expect(backdropPatch('color', { sky: true }, FIRST)).toEqual({ sky: false })
  })
})

describe('the colour behind what hangs', () => {
  const sky = createSkyboxContent()
  const shown = { ...sky, source: { path: 'Images/a.png' } }

  it('is hidden by a file, or by a sky showing a picture', () => {
    expect(skyboxHidesColor('Images/a.png', null)).toBe(true)
    expect(skyboxHidesColor('Skyboxes/Dusk.gltf', shown)).toBe(true)
  })

  it('shows under a sky hanging nothing, or one that hides its picture', () => {
    expect(skyboxHidesColor('Skyboxes/Dusk.gltf', sky)).toBe(false)
    expect(
      skyboxHidesColor('Skyboxes/Dusk.gltf', {
        ...shown,
        environment: { intensity: 1, showBackground: false },
      }),
    ).toBe(false)
  })

  it('shows with nothing hung', () => {
    expect(skyboxHidesColor(null, null)).toBe(false)
    expect(skyboxHidesColor(undefined, null)).toBe(false)
  })
})
