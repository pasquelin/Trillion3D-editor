import { describe, expect, it } from 'vitest'
import { NEUTRAL_ADJUSTMENTS } from '@shared/domain/adjustments'
import { anglesFromDirection, directionFromAngles, POLE_LIMIT } from '@shared/domain/angles'
import {
  createSkyboxContent,
  DEFAULT_SUN,
  exportedFaces,
  faceFileNames,
  type SkyboxContent,
} from '@shared/domain/skybox'
import { STUDIO_METADATA_KEY } from '@shared/domain/studioMetadata'
import { isRecord } from '@shared/guards'
import {
  canHang,
  directionOfQuaternion,
  followSkyText,
  gltfSkyOf,
  isSkyDocument,
  isSkySource,
  isSkyVideo,
  KHR_LIGHTS_PUNCTUAL,
  opensAsSky,
  parseSkybox,
  SKY_SOURCE_KINDS,
  SkyboxContentSchema,
  skyFromGltf,
  skyHoldsMore,
  skyLinkOf,
  skyPathOfLink,
  skySourceIn,
} from './skybox'

const PATH = 'Skyboxes/Dusk.gltf'
const toRadians = (degrees: number): number => (degrees * Math.PI) / 180

const sky = (over: Partial<SkyboxContent> = {}): SkyboxContent => ({
  ...createSkyboxContent(),
  source: { path: 'Images/dusk.hdr' },
  sun: { elevation: toRadians(35), azimuth: toRadians(120), intensity: 2.5, color: '#ffcc66' },
  ...over,
})

const written = (
  content: SkyboxContent,
  sourceUri: string | null = '../Images/dusk.hdr',
): unknown =>
  JSON.parse(
    JSON.stringify(gltfSkyOf(content, { name: 'Crépuscule', sourceUri, documentId: 'sky-1' })),
  )

/** The file with the studio's own half taken out: what another application is left holding. */
function foreign(payload: unknown): unknown {
  if (!isRecord(payload)) return payload
  return Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'extras'))
}

const nodeNamed = (payload: unknown, name: string): Record<string, unknown> | undefined => {
  const nodes = isRecord(payload) && Array.isArray(payload.nodes) ? payload.nodes : []
  return nodes.filter(isRecord).find(node => node.name === name)
}

describe('a sky written as glTF', () => {
  it('declares the extension it uses and hangs the sun off a light', () => {
    const file = written(sky())

    expect(file).toMatchObject({
      asset: { version: '2.0' },
      extensionsUsed: [KHR_LIGHTS_PUNCTUAL],
      scene: 0,
    })
    expect(nodeNamed(file, 'Sun')?.extensions).toEqual({ [KHR_LIGHTS_PUNCTUAL]: { light: 0 } })
  })

  /** The file layer's stamp, which is what makes ADS open a `.gltf` as a sky and not as a scene. */
  it('says it is a sky, first in the file and on its scene, as ADS reads a listing', () => {
    const stamp = { [STUDIO_METADATA_KEY]: { documentId: 'sky-1', documentKind: 'skybox' } }
    const file = written(sky())

    expect(file).toMatchObject({ asset: { extras: stamp }, scenes: [{ extras: stamp }] })
    expect(isRecord(file) && Object.keys(file)[0]).toBe('asset')
  })

  it('aims the sun node where the angles say the sun stands', () => {
    const content = sky()
    const rotation = nodeNamed(written(content), 'Sun')?.rotation
    const aimed = directionOfQuaternion(Array.isArray(rotation) ? rotation : [])
    const expected = directionFromAngles(content.sun)

    expect(aimed.x).toBeCloseTo(expected.x, 6)
    expect(aimed.y).toBeCloseTo(expected.y, 6)
    expect(aimed.z).toBeCloseTo(expected.z, 6)
  })

  /** The one direction whose cross product with `+Z` is the zero vector. */
  it('aims a sun that stands exactly opposite the reference axis', () => {
    const content = sky({ sun: { elevation: 0, azimuth: Math.PI, intensity: 1, color: '#ffffff' } })
    const rotation = nodeNamed(written(content), 'Sun')?.rotation
    const aimed = directionOfQuaternion(Array.isArray(rotation) ? rotation : [])

    expect(aimed.z).toBeCloseTo(-1, 6)
    expect(Math.hypot(aimed.x, aimed.y)).toBeCloseTo(0, 6)
  })

  it('turns the horizon by a node rotation rather than by a field of its own', () => {
    const file = written(sky({ adjustments: { ...NEUTRAL_ADJUSTMENTS, rotationY: 1 } }))

    expect(nodeNamed(file, 'Horizon')?.rotation).toEqual([0, Math.sin(0.5), 0, Math.cos(0.5)])
  })

  it('points at the source picture without claiming it is a glTF image', () => {
    const file = written(sky())

    expect(file).not.toHaveProperty('images')
    expect(nodeNamed(file, 'Horizon')?.extras).toEqual({
      [STUDIO_METADATA_KEY]: { source: '../Images/dusk.hdr' },
    })
  })

  it('names no picture at all for a sky that has none yet', () => {
    expect(nodeNamed(written(sky({ source: null }), null), 'Horizon')).not.toHaveProperty('extras')
  })

  it('carries the whole state where glTF reserves room for it, the path being the link’s', () => {
    const { source: _source, ...state } = sky()

    expect(written(sky())).toMatchObject({ extras: { [STUDIO_METADATA_KEY]: state } })
    expect(isRecord(written(sky())) && JSON.stringify(written(sky()))).not.toContain('"path"')
  })
})

describe('a sky read back', () => {
  it('gives back what it was handed', () => {
    const content = sky()

    expect(skyFromGltf(written(content), PATH)).toEqual(content)
  })

  /** As ADS writes one: its state names the picture by a catalogue id the editor has none of. */
  it('reads a file of ADS by its link, whatever id its state carries', () => {
    const file = written(sky())
    const ads = isRecord(file) ? file : {}
    const state = { ...sky(), source: { assetId: 'asset-dusk' } }

    expect(skyFromGltf({ ...ads, extras: { [STUDIO_METADATA_KEY]: state } }, PATH).source).toEqual({
      path: 'Images/dusk.hdr',
    })
  })

  it('holds no source when the link names another machine', () => {
    expect(skyFromGltf(written(sky(), 'file:///Volumes/Other/dusk.hdr'), PATH).source).toBeNull()
  })
})

describe('a sky written by another application', () => {
  const rebuilt = (content: SkyboxContent): SkyboxContent =>
    skyFromGltf(foreign(written(content)), PATH)

  it('takes the sun back off the light and the node that aims it', () => {
    const content = sky()
    const read = rebuilt(content)

    expect(read.sun.intensity).toBeCloseTo(content.sun.intensity, 6)
    expect(read.sun.color).toBe(content.sun.color)
    expect(read.sun.elevation).toBeCloseTo(content.sun.elevation, 6)
    expect(read.sun.azimuth).toBeCloseTo(content.sun.azimuth, 6)
  })

  it('takes the horizon back off the node that turns it', () => {
    const content = sky({ adjustments: { ...NEUTRAL_ADJUSTMENTS, rotationY: 2 } })

    expect(rebuilt(content).adjustments.rotationY).toBeCloseTo(2, 6)
  })

  it('leaves the dials no glTF field holds at their neutral value', () => {
    const read = rebuilt(sky({ adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1.5, blur: 0.4 } }))

    expect(read.adjustments.exposure).toBe(0)
    expect(read.adjustments.blur).toBe(0)
  })

  it('finds the picture by the path the file points at', () => {
    expect(rebuilt(sky())).toMatchObject({ source: { path: 'Images/dusk.hdr' } })
  })

  it('opens on the default sun when the file names no light of ours', () => {
    const read = skyFromGltf({ asset: { version: '2.0' } }, PATH)

    expect(read.sun).toEqual(createSkyboxContent().sun)
    expect(read.source).toBeNull()
  })

  it('keeps the default sun for a light whose node states no rotation of its own', () => {
    const read = skyFromGltf(
      {
        asset: { version: '2.0' },
        nodes: [{ name: 'Sun', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }],
        extensions: { [KHR_LIGHTS_PUNCTUAL]: { lights: [{ type: 'directional', intensity: 7 }] } },
      },
      PATH,
    )

    expect(read.sun).toEqual(createSkyboxContent().sun)
  })

  it('gives a node the light its index names, even past an entry that is not one', () => {
    const read = skyFromGltf(
      {
        asset: { version: '2.0' },
        nodes: [
          {
            name: 'Sun',
            rotation: [0, 0, 0, 1],
            extensions: { [KHR_LIGHTS_PUNCTUAL]: { light: 1 } },
          },
        ],
        extensions: {
          [KHR_LIGHTS_PUNCTUAL]: { lights: [null, { type: 'directional', intensity: 7 }] },
        },
      },
      PATH,
    )

    expect(read.sun.intensity).toBe(7)
  })

  it('reads a colour channel that is not a number as full rather than as its neighbour', () => {
    const read = skyFromGltf(
      {
        asset: { version: '2.0' },
        nodes: [
          {
            name: 'Sun',
            rotation: [0, 0, 0, 1],
            extensions: { [KHR_LIGHTS_PUNCTUAL]: { light: 0 } },
          },
        ],
        extensions: {
          [KHR_LIGHTS_PUNCTUAL]: { lights: [{ type: 'directional', color: [0, 'x', 0] }] },
        },
      },
      PATH,
    )

    expect(read.sun.color).toBe('#00ff00')
  })
})

describe('the angles a quaternion carries', () => {
  it.each([
    [0, 0],
    [80, 0],
    [-80, 359],
    [45, 90],
    [45, 270],
    [0, 180],
  ])('carries an elevation of %s° at an azimuth of %s°', (elevation, azimuth) => {
    const angles = { elevation: toRadians(elevation), azimuth: toRadians(azimuth) }
    const content = sky({ sun: { ...angles, intensity: 1, color: '#ffffff' } })
    const rotation = nodeNamed(written(content), 'Sun')?.rotation
    const read = anglesFromDirection(
      directionOfQuaternion(Array.isArray(rotation) ? rotation : []),
      { elevation: 0, azimuth: 0 },
    )

    expect(read.elevation).toBeCloseTo(angles.elevation, 6)
    expect(read.azimuth).toBeCloseTo(angles.azimuth, 6)
  })
})

describe('a sky whose file holds more than this editor composes', () => {
  const file = (): Record<string, unknown> => {
    const read = written(sky())
    return isRecord(read) ? read : {}
  }
  const enriched = (over: Record<string, unknown>): unknown => ({ ...file(), ...over })
  const listed = (key: string): unknown[] => {
    const held = file()[key]
    return Array.isArray(held) ? held : []
  }

  it('finds nothing in a file it wrote itself', () => {
    expect(skyHoldsMore(written(sky()))).toEqual([])
  })

  it('finds nothing in a file that has been through ADS’s file layer', () => {
    const stamped = enriched({
      scenes: [
        { name: 'Crépuscule', nodes: [0, 1], extras: { [STUDIO_METADATA_KEY]: { id: 'a' } } },
      ],
    })

    expect(skyHoldsMore(stamped)).toEqual([])
  })

  it('names the second scene of a file holding two', () => {
    const two = enriched({ scenes: [...listed('scenes'), { name: 'Nuit', nodes: [0] }] })

    expect(skyHoldsMore(two)).toEqual(['scenes'])
  })

  it('names the node a file gained beside the horizon and the sun', () => {
    expect(skyHoldsMore(enriched({ nodes: [...listed('nodes'), { name: 'Vide' }] }))).toEqual([
      'nodes',
    ])
  })

  it('names the second light of a file declaring two under one node', () => {
    const lit = enriched({
      extensions: {
        [KHR_LIGHTS_PUNCTUAL]: {
          lights: [
            { type: 'directional', name: 'Sun', intensity: 1 },
            { type: 'point', name: 'Lampe', intensity: 30 },
          ],
        },
      },
    })

    expect(skyHoldsMore(lit)).toEqual(['lights'])
  })

  it('names an extension the file declares beside the lights one', () => {
    const declared = file().extensions
    const variants = enriched({
      extensionsUsed: [KHR_LIGHTS_PUNCTUAL, 'KHR_materials_variants'],
      extensions: {
        ...(isRecord(declared) ? declared : {}),
        KHR_materials_variants: { variants: [] },
      },
    })

    expect(skyHoldsMore(variants)).toEqual(['KHR_materials_variants'])
  })

  it('names an extension the file REQUIRES', () => {
    expect(skyHoldsMore(enriched({ extensionsRequired: ['KHR_draco_mesh_compression'] }))).toEqual([
      'extensionsRequired',
    ])
  })

  it('names an asset field beyond the two a save writes back', () => {
    const credited = enriched({ asset: { version: '2.0', copyright: 'Atelier' } })

    expect(skyHoldsMore(credited)).toEqual(['asset.copyright'])
  })

  it('names a key another application left in the root extras', () => {
    const extras = file().extras
    const marked = enriched({
      extras: { ...(isRecord(extras) ? extras : {}), blender: { version: '4.2' } },
    })

    expect(skyHoldsMore(marked)).toEqual(['extras.blender'])
  })

  it('names a key another application left in the default scene extras', () => {
    const marked = enriched({
      scenes: [{ name: 'Crépuscule', nodes: [0, 1], extras: { blender: { collection: 'Ciel' } } }],
    })

    expect(skyHoldsMore(marked)).toEqual(['scene.extras.blender'])
  })

  it('names a root member this editor never writes', () => {
    expect(skyHoldsMore(enriched({ meshes: [{ primitives: [] }] }))).toEqual(['meshes'])
  })

  it('answers nothing at all for a payload that is not a glTF document', () => {
    expect(skyHoldsMore({ nodes: [], meshes: [] })).toEqual([])
  })
})

/** Ported from ADS's `skyboxState.test.ts`, the source being the Horizon node's to say. */
describe('the state read back', () => {
  const filled: SkyboxContent = {
    source: null,
    adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1.5, rotationY: 0.25 },
    sun: { elevation: 0.4, azimuth: 1.2, intensity: 2, color: '#ffcc88' },
    environment: { intensity: 0.5, showBackground: false },
    generation: { modelId: 'model-a', modelLabel: 'Model A', prompt: 'a dawn', seed: 7 },
  }

  it('survives a serialize/parse round trip unchanged', () => {
    expect(parseSkybox(JSON.parse(JSON.stringify(filled)))).toEqual(filled)
  })

  it('falls back to a fresh sky rather than throwing on a shape it cannot read', () => {
    expect(parseSkybox('not a record')).toEqual(createSkyboxContent())
    expect(parseSkybox(null)).toEqual(createSkyboxContent())
  })

  it('fills in every section a file left out', () => {
    expect(parseSkybox({})).toEqual(createSkyboxContent())
  })

  it('clamps a sun elevation off the pole, where the azimuth stops meaning anything', () => {
    expect(parseSkybox({ sun: { elevation: 99 } }).sun.elevation).toBe(POLE_LIMIT)
  })

  it('wraps a negative azimuth, so two suns aiming the same way compare equal', () => {
    const { azimuth } = parseSkybox({ sun: { azimuth: -Math.PI / 2 } }).sun
    expect(azimuth).toBeCloseTo((3 * Math.PI) / 2)
  })

  it('refuses a negative intensity for the sun and for the environment', () => {
    expect(parseSkybox({ sun: { intensity: -3 } }).sun.intensity).toBe(0)
    expect(parseSkybox({ environment: { intensity: -3 } }).environment.intensity).toBe(0)
  })

  it('takes the stored defaults for a sun field that is not a number', () => {
    expect(parseSkybox({ sun: { intensity: 'loud' } }).sun.intensity).toBe(DEFAULT_SUN.intensity)
  })

  it('takes the stored default for a sun colour this studio would not have written', () => {
    expect(parseSkybox({ sun: { color: '#fff' } }).sun.color).toBe(DEFAULT_SUN.color)
    expect(parseSkybox({ sun: { color: 'banana' } }).sun.color).toBe(DEFAULT_SUN.color)
  })

  it('drops a provenance naming no model', () => {
    expect(parseSkybox({ generation: { prompt: 'a dawn' } }).generation).toBeUndefined()
  })

  it('keeps a provenance without a seed rather than inventing one', () => {
    expect(parseSkybox({ generation: { modelId: 'model-a' } }).generation).toEqual({
      modelId: 'model-a',
      modelLabel: 'model-a',
      prompt: '',
    })
  })

  it('reads back what the format allows', () => {
    expect(SkyboxContentSchema.safeParse(filled).success).toBe(true)
    expect(SkyboxContentSchema.safeParse(createSkyboxContent()).success).toBe(true)
    expect(SkyboxContentSchema.safeParse({ ...filled, source: { path: '' } }).success).toBe(false)
  })
})

describe('the link a sky names its picture by', () => {
  it('is relative to the document’s own folder, as ADS writes it', () => {
    expect(skyLinkOf('Images/dusk.hdr', PATH)).toBe('../Images/dusk.hdr')
    expect(skyLinkOf('Skyboxes/dusk.hdr', PATH)).toBe('dusk.hdr')
    expect(skyLinkOf('Images/dusk 1.hdr', PATH)).toBe('../Images/dusk%201.hdr')
  })

  it('reads back into the project path it was made from', () => {
    expect(skyPathOfLink('../Images/dusk%201.hdr', PATH)).toBe('Images/dusk 1.hdr')
    expect(skyPathOfLink('dusk.hdr', PATH)).toBe('Skyboxes/dusk.hdr')
    expect(skyPathOfLink('..\\Images\\dusk.hdr', PATH)).toBe('Images/dusk.hdr')
  })

  it('names nothing here when it names another machine', () => {
    expect(skyPathOfLink('/Volumes/Other/dusk.hdr', PATH)).toBeNull()
    expect(skyPathOfLink('C:/Media/dusk.hdr', PATH)).toBeNull()
    expect(skyPathOfLink('file:///Volumes/Other/dusk.hdr', PATH)).toBeNull()
  })

  it('is read out of a file’s text', () => {
    expect(skySourceIn(JSON.stringify(written(sky())), PATH)).toBe('Images/dusk.hdr')
    expect(skySourceIn('not json', PATH)).toBeNull()
  })
})

describe('a move', () => {
  const text = JSON.stringify(written(sky()))
  const uriOf = (next: string | null): unknown =>
    nodeNamed(JSON.parse(next ?? '{}'), 'Horizon')?.extras

  it('follows the picture that moved', () => {
    const next = followSkyText(text, PATH, PATH, path =>
      path === 'Images/dusk.hdr' ? 'Art/dusk.hdr' : undefined,
    )

    expect(uriOf(next)).toEqual({ [STUDIO_METADATA_KEY]: { source: '../Art/dusk.hdr' } })
  })

  it('follows the file itself: its link reads from where it stands now', () => {
    const next = followSkyText(text, 'Skyboxes/Old/Dusk.gltf', PATH, () => undefined)

    expect(uriOf(next)).toEqual({ [STUDIO_METADATA_KEY]: { source: '../../Images/dusk.hdr' } })
  })

  it('leaves the file as it is when nothing it names moved', () => {
    expect(followSkyText(text, PATH, PATH, () => undefined)).toBeNull()
  })
})

describe('what a sky hangs', () => {
  it('is a picture of any folder, or a 360° video', () => {
    expect(isSkySource('Images/dusk.png')).toBe(true)
    expect(isSkySource('Skyboxes/dusk.hdr')).toBe(true)
    // OpenEXR is no picture to the project, a heightmap being one, but a sky decodes it.
    expect(isSkySource('Skyboxes/dusk.exr')).toBe(true)
    expect(isSkySource('Video/dusk.mp4')).toBe(true)
    expect(isSkySource('Video/dusk.webm')).toBe(true)
    expect(isSkySource('Audio/dusk.wav')).toBe(false)
    expect(isSkySource('Models/dusk.gltf')).toBe(false)
    expect(isSkyVideo('Images/dusk.png')).toBe(false)
    expect(isSkyVideo('Video/dusk.mov')).toBe(true)
    expect(SKY_SOURCE_KINDS).toEqual(['texture', 'video'])
  })

  it('tells a sky document by its extension, wherever the project keeps it', () => {
    expect(isSkyDocument('Anywhere/Dusk.GLTF')).toBe(true)
    expect(isSkyDocument('Images/dusk.png')).toBe(false)
    expect(isSkyDocument('Video/dusk.webm')).toBe(false)
  })

  it('is what a level may hang: a sky document, or what a sky hangs', () => {
    for (const path of ['Skyboxes/Dusk.gltf', 'Images/dusk.png', 'Sky/dusk.exr', 'Video/dusk.mp4'])
      expect(canHang(path)).toBe(true)
    for (const path of ['Models/robot.glb', 'Audio/wind.wav', 'Data/table.json'])
      expect(canHang(path)).toBe(false)
  })

  // The slot's rule: a `.gltf` is a sky by its folder, and anywhere else a model levelSky cannot read.
  it('refuses a glTF outside the skyboxes folder, which is a model', () => {
    expect(canHang('Models/Hero.gltf')).toBe(false)
    expect(canHang('Skyboxes/Evening/Dusk.gltf')).toBe(true)
  })

  // ADS's `filingTypeOf`: the folder says the role, where the extension alone says « image ».
  it('opens as its sky when a picture is filed under the skyboxes folder', () => {
    const none = new Set<string>()
    expect(opensAsSky('Skyboxes/dusk.png', 'Skyboxes', none)).toBe(true)
    expect(opensAsSky('Skyboxes/Evening/dusk.hdr', 'Skyboxes', none)).toBe(true)
    expect(opensAsSky('Images/dusk.png', 'Skyboxes', none)).toBe(false)
    expect(opensAsSky('Skyboxes/dusk.mp4', 'Skyboxes', none)).toBe(false)
    expect(opensAsSky('Skyboxes/Dusk.gltf', 'Skyboxes', none)).toBe(false)
  })

  // Six of them in the folder an export wrote: one sixth of a sky is no panorama to hang. The rule
  // the sky's own slot keeps (`useSkyFiles`): a lone `_Up` picture is a sky like any other.
  it('leaves a face of an exported set a picture, and a lone one a sky', () => {
    const set = faceFileNames('Dusk').map(face => `Skyboxes/Dusk/${face.name}.png`)
    const faces = exportedFaces([...set, 'Skyboxes/Peak_Up.png', 'Skyboxes/Dusk/Dusk.hdr'])

    expect([...faces].sort()).toEqual([...set].sort())
    expect(opensAsSky('Skyboxes/Dusk/Dusk_Rt.png', 'Skyboxes', faces)).toBe(false)
    expect(opensAsSky('Skyboxes/Peak_Up.png', 'Skyboxes', faces)).toBe(true)
    expect(opensAsSky('Skyboxes/Dusk/Dusk.hdr', 'Skyboxes', faces)).toBe(true)
  })
})
