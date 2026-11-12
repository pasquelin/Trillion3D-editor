import { describe, expect, it } from 'vitest'
import { NEUTRAL_ADJUSTMENTS } from '@shared/domain/adjustments'
import { createSkyboxContent, DEFAULT_SUN } from '@shared/domain/skybox'
import { gltfSkyOf } from '@/model/skybox'
import {
  dressOfDocument,
  dressOfFile,
  dressSun,
  readableSkyState,
  skyContentOf,
  skyLitBy,
} from './skyDress'

const SKY = 'Skyboxes/Dusk.gltf'
const cube = { size: 2, texels: new Float32Array(72) }

describe('what a level hangs is worth', () => {
  it('shows a picture or a video on its own as it is: no grading, no sun, intensity 1', () => {
    for (const path of ['Images/dusk.png', 'Video/dusk.mp4']) {
      expect(dressOfFile(path)).toEqual({
        source: path,
        adjustments: NEUTRAL_ADJUSTMENTS,
        sun: null,
        intensity: 1,
        showBackground: true,
      })
    }
  })

  it('takes from a sky document its grading, its sun, its intensity and whether it shows', () => {
    const sky = {
      ...createSkyboxContent(),
      source: { path: 'Images/dusk.png' },
      adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1, rotationY: 0.5 },
      sun: { ...DEFAULT_SUN, intensity: 3 },
      environment: { intensity: 2, showBackground: false },
    }
    expect(dressOfDocument(sky)).toEqual({
      source: 'Images/dusk.png',
      adjustments: sky.adjustments,
      sun: sky.sun,
      intensity: 2,
      showBackground: false,
    })
  })

  it('hangs nothing for a sky that names no picture, and keeps its sun', () => {
    const dress = dressOfDocument(createSkyboxContent())
    expect(dress.source).toBeNull()
    expect(dress.sun).toEqual(DEFAULT_SUN)
  })
})

describe('a sky document as a game or a tab reads it', () => {
  const content = { ...createSkyboxContent(), source: { path: 'Images/dusk.png' } }

  it('reads what a tab holds as it holds it', () => {
    expect(skyContentOf(content, SKY)).toEqual(content)
  })

  it('reads a file, its picture named relative to where it stands', () => {
    const file = gltfSkyOf(content, {
      name: 'Dusk',
      sourceUri: '../Images/dusk.png',
      documentId: 'dusk',
    })
    expect(skyContentOf(JSON.stringify(file), SKY).source).toEqual({ path: 'Images/dusk.png' })
  })

  it('refuses what is no sky, for the log to say so', () => {
    expect(() => skyContentOf('{"scene":0}', SKY)).toThrow(/not a glTF file/)
    expect(() => skyContentOf('not json', SKY)).toThrow()
    expect(() => skyContentOf({ source: 3 }, SKY)).toThrow()
  })
})

describe('the sky module beside a panorama', () => {
  const lit = { cube, intensity: 1, rotationY: 0 }

  it('writes the level’s parts as they stand with nothing lit', () => {
    const sky = { atmosphere: false, clouds: { thicknessKm: 3 } }
    expect(skyLitBy(sky, null)).toBe(sky)
    expect(skyLitBy(true, null)).toBe(true)
  })

  it('leaves every other part on under a sky said in one word', () => {
    const merged = skyLitBy(true, lit)
    expect(merged).toEqual({
      atmosphere: true,
      sun: true,
      heightFog: true,
      clouds: true,
      skyLight: expect.objectContaining({ sourceType: 'specifiedCubemap', cubemap: cube }),
    })
  })

  it('touches nothing when the sky light is off: the picture lights no one', () => {
    expect(skyLitBy(false, lit)).toBe(false)
    const sky = { skyLight: false, clouds: true }
    expect(skyLitBy(sky, lit)).toBe(sky)
  })

  it('leaves the other parts as the level says', () => {
    const sky = { atmosphere: false, clouds: { thicknessKm: 3 }, skyLight: true }
    expect(skyLitBy(sky, lit)).toMatchObject({ atmosphere: false, clouds: { thicknessKm: 3 } })
  })

  it('gives way only where the sky light would read another source', () => {
    const sky = {
      skyLight: {
        realTimeCapture: true,
        sourceType: 'capturedScene',
        cubemapResolution: 512,
        sourceCubemapAngle: 40,
        lowerHemisphereIsSolidColor: true,
        volumetricScatteringIntensity: 2,
      },
    }
    expect(skyLitBy(sky, lit)).toEqual({
      skyLight: {
        realTimeCapture: false,
        sourceType: 'specifiedCubemap',
        cubemapResolution: 2,
        cubemap: cube,
        sourceCubemapAngle: expect.closeTo(0),
        lowerHemisphereIsSolidColor: true,
        volumetricScatteringIntensity: 2,
        intensity: 1,
      },
    })
  })

  it('scales the level’s intensity by the sky’s, rather than one replacing the other', () => {
    expect(skyLitBy({ skyLight: { intensity: 2 } }, { ...lit, intensity: 1.5 })).toMatchObject({
      skyLight: { intensity: 3 },
    })
    expect(skyLitBy(true, { ...lit, intensity: 1.5 })).toMatchObject({
      skyLight: { intensity: 1.5 },
    })
  })

  it('turns the cube opposite to the backdrop, as the sky’s viewer does', () => {
    expect(skyLitBy(true, { ...lit, rotationY: Math.PI / 2 })).toMatchObject({
      skyLight: { sourceCubemapAngle: expect.closeTo(-90) },
    })
  })
})

describe('the module’s state as an agent reads it', () => {
  it('says how many numbers a cube holds rather than saying them', () => {
    const state = { enabled: true, parts: { skyLight: { intensity: 1, cubemap: cube } } }
    expect(readableSkyState(state)).toEqual({
      enabled: true,
      parts: { skyLight: { intensity: 1, cubemap: { size: 2, texels: '72 numbers' } } },
    })
  })

  it('leaves a state with no cube as it is', () => {
    const state = { enabled: false, by: 'scene', parts: {} }
    expect(readableSkyState(state)).toEqual(state)
  })
})

describe('the sun of what hangs', () => {
  const dress = dressOfDocument(createSkyboxContent())

  it('stands aside for the module’s sun, the one sun of a level', () => {
    expect(dressSun(true, dress)).toBeNull()
    expect(dressSun({ sun: {} }, dress)).toBeNull()
    expect(dressSun({ clouds: false }, dress)).toBeNull()
  })

  it('lights the level once the module’s is off', () => {
    expect(dressSun(false, dress)).toEqual(DEFAULT_SUN)
    expect(dressSun({ sun: false }, dress)).toEqual(DEFAULT_SUN)
  })

  it('is no one when nothing hangs, or what hangs brings none', () => {
    expect(dressSun({ sun: false }, null)).toBeNull()
    expect(dressSun({ sun: false }, dressOfFile('Images/dusk.png'))).toBeNull()
  })
})
