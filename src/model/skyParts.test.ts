import { describe, expect, it } from 'vitest'
import type { LevelSettings } from './level'
import {
  fieldsOf,
  isOn,
  partsOf,
  partsTakenDown,
  physicalSkyOn,
  pictureAlone,
  REPLACED_BY_PICTURE,
  withSkyParts,
} from './skyParts'

describe('a sky read part by part', () => {
  it('says every part in one word, or each as the level names it', () => {
    expect(partsOf(true)).toEqual({
      atmosphere: true,
      sun: true,
      skyLight: true,
      heightFog: true,
      clouds: true,
    })
    expect(partsOf({ clouds: false })).toEqual({ clouds: false })
  })

  it('keeps a part on unless it says off, and reads its fields', () => {
    expect(isOn(undefined)).toBe(true)
    expect(isOn({ intensity: 2 })).toBe(true)
    expect(isOn(false)).toBe(false)
    expect(fieldsOf({ intensity: 2 })).toEqual({ intensity: 2 })
    expect(fieldsOf(true)).toEqual({})
  })

  it('stands the physical sky while a part a picture stands for is drawn, unnamed or said', () => {
    expect(physicalSkyOn(true)).toBe(true)
    expect(physicalSkyOn({ ...REPLACED_BY_PICTURE, heightFog: { fogDensity: 0.02 } })).toBe(true)
    expect(physicalSkyOn({ sun: false, heightFog: false, clouds: false })).toBe(true)
    expect(physicalSkyOn({ ...REPLACED_BY_PICTURE, skyLight: true })).toBe(false)
    expect(physicalSkyOn(false)).toBe(false)
  })

  // Clouds wait on the air (`skyAsDrawn`): left on without it, they draw nothing.
  it('reads no physical sky in clouds the air does not draw', () => {
    expect(physicalSkyOn({ ...REPLACED_BY_PICTURE, clouds: { thicknessKm: 3 } })).toBe(false)
    expect(physicalSkyOn({ atmosphere: false, sun: false, heightFog: false })).toBe(false)
  })
})

const ALL_ON = { atmosphere: true, sun: true, heightFog: true, clouds: true }

describe('the parts as something comes to hang', () => {
  it('hangs a picture behind the physical sky, every part as it is and nothing aside', () => {
    expect(withSkyParts({ sky: true }, { skybox: 'Images/a.png' })).toEqual({
      skybox: 'Images/a.png',
      skyAside: {},
    })
    const sky = { atmosphere: { rayleighScale: 2 }, sun: false, clouds: { thicknessKm: 3 } }
    expect(withSkyParts({ sky }, { skybox: 'a.png' })).toEqual({ skybox: 'a.png', skyAside: {} })
  })

  it('stands it alone where no part it stands for is on, the sky light on with its fields', () => {
    expect(withSkyParts({ sky: false }, { skybox: 'a.png' })).toEqual({
      skybox: 'a.png',
      sky: { ...REPLACED_BY_PICTURE, skyLight: true },
      skyAside: { skyLight: false },
    })
    const sky = { ...REPLACED_BY_PICTURE, skyLight: { intensity: 2 } }
    expect(withSkyParts({ sky }, { skybox: 'a.png' })).toEqual({
      skybox: 'a.png',
      sky,
      skyAside: {},
    })
  })

  it('sets aside each part a patch turns as a picture alone does, as it stood, fields included', () => {
    const sky = { atmosphere: { rayleighScale: 2 }, clouds: false, skyLight: true }
    const patch = { skybox: 'a.png', sky: pictureAlone(partsOf(sky)) }
    expect(withSkyParts({ sky }, patch)).toEqual({
      ...patch,
      skyAside: { atmosphere: { rayleighScale: 2 }, sun: true, heightFog: true },
    })
  })

  // Taken down, a part the patch wrote otherwise stays as it wrote it: nothing to give back.
  it('sets aside only what a patch turns as a picture alone does', () => {
    const patch = { skybox: 'a.png', sky: { atmosphere: false, sun: { intensity: 3 } } }
    expect(withSkyParts({ sky: true }, patch).skyAside).toEqual({ atmosphere: true })
    const given = { skybox: 'Images/a.png', sky: true }
    expect(withSkyParts({ sky: true }, given)).toEqual({ ...given, skyAside: {} })
  })

  it('joins what a patch sets aside to what waits, as the same picture comes to stand alone', () => {
    const settings = {
      sky: { ...REPLACED_BY_PICTURE, atmosphere: { rayleighScale: 2 }, skyLight: true },
      skybox: 'a.png',
      skyAside: { sun: { intensity: 3 }, heightFog: true },
    }
    const patch = { skybox: 'a.png', sky: pictureAlone(partsOf(settings.sky)) }
    expect(withSkyParts(settings, patch).skyAside).toEqual({
      sun: { intensity: 3 },
      heightFog: true,
      atmosphere: { rayleighScale: 2 },
    })
  })

  it('leaves the parts a person chose when one file replaces another', () => {
    const patch = { skybox: 'Images/b.png' }
    expect(withSkyParts({ sky: { clouds: {} }, skybox: 'Images/a.png' }, patch)).toBe(patch)
  })
})

describe('the parts as what hangs comes down', () => {
  /**
   * Hung alone, as the backdrop's « Skybox » hangs it, then taken down, each patch landing as
   * `updateSettings` lands it.
   */
  function roundTrip(sky: LevelSettings['sky'], meanwhile: Partial<LevelSettings> = {}) {
    const alone = { skybox: 'Images/a.png', sky: pictureAlone(partsOf(sky)) }
    const hung = { sky, ...withSkyParts({ sky }, alone), ...meanwhile }
    return { ...hung, ...withSkyParts(hung, { skybox: null }) }
  }

  it('gives back each part exactly as it stood: a tuned air, clouds that were off', () => {
    const sky = {
      atmosphere: { rayleighScale: 2 },
      sun: { intensity: 3 },
      heightFog: true,
      clouds: false,
      skyLight: { intensity: 2 },
    }
    expect(roundTrip(sky)).toEqual({ skybox: null, sky, skyAside: undefined })
  })

  it('gives a level of one colour back its colour, the sky light off again', () => {
    expect(roundTrip(false).sky).toEqual({ ...REPLACED_BY_PICTURE, skyLight: false })
  })

  // On or off is the change: the sky light the picture lit goes with it, however tuned since.
  it('keeps a part turned on while it hung as it was turned, the picture’s light going off', () => {
    const sky = { atmosphere: { rayleighScale: 2 }, clouds: false, skyLight: false }
    const meanwhile = {
      sky: { ...REPLACED_BY_PICTURE, clouds: { thicknessKm: 3 }, skyLight: { intensity: 4 } },
    }
    expect(roundTrip(sky, meanwhile).sky).toEqual({
      atmosphere: { rayleighScale: 2 },
      sun: true,
      heightFog: true,
      clouds: { thicknessKm: 3 },
      skyLight: false,
    })
  })

  // An agent's patch: a sky light it turns on is the picture's, whatever fields it gives it.
  it('gives back a sky light a hanging patch turned on with fields, off again', () => {
    const sky = { skyLight: false }
    const lit = { ...REPLACED_BY_PICTURE, skyLight: { intensity: 2 } }
    const hung = { sky, ...withSkyParts({ sky }, { skybox: 'Images/a.png', sky: lit }) }
    expect(hung.skyAside).toEqual({ ...ALL_ON, skyLight: false })
    expect(withSkyParts(hung, { skybox: null }).sky).toEqual({ ...ALL_ON, skyLight: false })
  })

  // A part left unnamed stands on, set aside or given back: the sky light was on all along.
  it('gives back a sky light that was off, though the parts written meanwhile leave it out', () => {
    expect(roundTrip(false, { sky: REPLACED_BY_PICTURE }).sky).toEqual({
      ...REPLACED_BY_PICTURE,
      skyLight: false,
    })
  })

  it('gives nothing back for a picture hung behind the physical sky, every part as it was', () => {
    const sky = { atmosphere: { rayleighScale: 2 }, heightFog: true, clouds: { thicknessKm: 3 } }
    const hung = { sky, ...withSkyParts({ sky }, { skybox: 'Images/a.png' }) }
    expect({ ...hung, ...withSkyParts(hung, { skybox: null }) }).toEqual({
      skybox: null,
      sky,
      skyAside: undefined,
    })
  })

  it('says the parts what hangs would leave, without taking it down', () => {
    expect(partsTakenDown({ sky: { ...REPLACED_BY_PICTURE, skyLight: true } })).toEqual({
      ...ALL_ON,
      skyLight: true,
    })
    expect(
      partsTakenDown({
        sky: { ...REPLACED_BY_PICTURE, skyLight: true },
        skyAside: { skyLight: false },
      }),
    ).toEqual({ ...REPLACED_BY_PICTURE, skyLight: false })
  })

  // Hung before `skyAside` was written: nothing says how the parts stood, the whole sky comes back.
  it('turns the parts a picture stands for back on for a level that kept none aside', () => {
    const hung = { ...REPLACED_BY_PICTURE, skyLight: { intensity: 2 } }
    expect(withSkyParts({ sky: hung, skybox: 'Images/a.png' }, { skybox: null })).toEqual({
      skybox: null,
      sky: { ...ALL_ON, skyLight: { intensity: 2 } },
      skyAside: undefined,
    })
  })

  it('gives back what a hanging patch turned off, the rest as the patch said it', () => {
    const sky = { atmosphere: false, sun: { intensity: 3 }, skyLight: false }
    const hanging = withSkyParts({ sky: true }, { skybox: 'Images/a.png', sky })
    const hung = { sky: true, ...hanging }
    expect({ ...hung, ...withSkyParts(hung, { skybox: null }) }).toEqual({
      skybox: null,
      sky: { ...sky, atmosphere: true },
      skyAside: undefined,
    })
  })

  it('takes the parts the same call gives, and empties what was aside', () => {
    const settings = { sky: REPLACED_BY_PICTURE, skybox: 'Images/a.png', skyAside: ALL_ON }
    expect(withSkyParts(settings, { skybox: null, sky: false })).toEqual({
      skybox: null,
      sky: false,
      skyAside: undefined,
    })
  })

  it('touches nothing where nothing hung', () => {
    const patch = { skybox: null }
    expect(withSkyParts({ sky: false }, patch)).toBe(patch)
    expect(withSkyParts({ sky: false, skybox: null }, patch)).toBe(patch)
  })
})

describe('the parts turned back on while a picture hangs', () => {
  const ALONE = { ...REPLACED_BY_PICTURE, skyLight: true }
  const hung = {
    sky: ALONE,
    skybox: 'Images/a.png',
    skyAside: { atmosphere: { rayleighScale: 2 }, sun: true, skyLight: false },
  }

  it('gives a part said on bare its kept fields, and forgets it aside', () => {
    expect(withSkyParts(hung, { sky: { ...ALONE, atmosphere: true } })).toEqual({
      sky: { ...ALONE, atmosphere: { rayleighScale: 2 } },
      skyAside: { sun: true, skyLight: false },
    })
  })

  it('keeps the fields a part is turned on with, and forgets it aside all the same', () => {
    const patch = { sky: { ...ALONE, atmosphere: { rayleighScale: 5 } } }
    expect(withSkyParts(hung, patch)).toEqual({
      ...patch,
      skyAside: { sun: true, skyLight: false },
    })
  })

  // Kept off, the sky light is the picture's: it goes off as the picture comes down.
  it('leaves aside a part kept off, and touches nothing where none comes back on', () => {
    const relit = { sky: { ...ALONE, skyLight: { intensity: 2 } } }
    expect(withSkyParts({ ...hung, sky: { ...ALONE, skyLight: false } }, relit)).toBe(relit)
    const tuned = { sky: { ...ALONE, skyLight: { intensity: 2 } } }
    expect(withSkyParts(hung, tuned)).toBe(tuned)
  })

  // An agent's call that names what hangs, the same picture or a new one, beside the parts.
  it.each(['Images/a.png', 'Images/b.png'])(
    'gives the air its kept fields in a call hanging %s, and nothing stale as it comes down',
    skybox => {
      const aired = {
        ...hung,
        ...withSkyParts(hung, { skybox, sky: { ...ALONE, atmosphere: true } }),
      }
      expect(aired).toEqual({
        skybox,
        sky: { ...ALONE, atmosphere: { rayleighScale: 2 } },
        skyAside: { sun: true, skyLight: false },
      })
      // Off again while the picture hangs, the air stays off as it comes down.
      const unaired = { ...aired, ...withSkyParts(aired, { sky: ALONE }) }
      expect(withSkyParts(unaired, { skybox: null }).sky).toEqual({
        ...ALONE,
        sun: true,
        skyLight: false,
      })
    },
  )

  // An agent's take-down that says the parts lands them as the same parts said just before it.
  it('gives the air its kept fields in the call that takes the picture down, as before it', () => {
    const sky = { ...ALONE, atmosphere: true, sun: true, skyLight: false }
    const oneCall = withSkyParts(hung, { skybox: null, sky })
    const aired = { ...hung, ...withSkyParts(hung, { sky }) }
    expect(oneCall.sky).toEqual({ ...sky, atmosphere: { rayleighScale: 2 } })
    expect(withSkyParts(aired, { skybox: null }).sky).toEqual(oneCall.sky)
  })

  // Hung before `skyAside` was written: the parts a picture stands for were on, without fields.
  it('forgets a part turned back on for a level that kept none aside', () => {
    const patch = { sky: { ...ALONE, atmosphere: true } }
    expect(withSkyParts({ sky: ALONE, skybox: 'Images/a.png' }, patch)).toEqual({
      ...patch,
      skyAside: { sun: true, heightFog: true, clouds: true },
    })
  })
})
