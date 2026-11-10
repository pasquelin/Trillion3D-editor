import { describe, expect, it } from 'vitest'
import { emptyLevel } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { arm, car } from '@/testing/gltfModel-fixtures'
import { jsonRecord, jsonRecords, openGltf } from './gltfContainer'
import type { GeometryBlock } from './geometryBlocks'
import { readModelScene } from './gltfScene'
import { writeModelScene } from './gltfSceneWrite'

const PATH = 'Models/Car.glb'

/** The model read as a scene, its blocks held by id as the editor holds them. */
function opened(bytes: Uint8Array): {
  level: Level
  blocks: Map<string, GeometryBlock>
  nodes: Map<string, number>
} {
  const blocks = new Map<string, GeometryBlock>()
  const nodes = new Map<string, number>()
  const actors = readModelScene(
    bytes,
    PATH,
    block => {
      const id = `g${blocks.size + 1}`
      blocks.set(id, block)
      return id
    },
    (id, node) => nodes.set(id, node),
  )
  return { level: { ...emptyLevel('Car'), actors }, blocks, nodes }
}

const written = (
  level: Level,
  blocks: Map<string, GeometryBlock>,
  from = car(),
  nodes = new Map<string, number>(),
) =>
  writeModelScene(from, PATH, level, {
    geometryOf: actor => (actor.geometry ? (blocks.get(actor.geometry) ?? null) : null),
    pictures: new Map(),
    nodeOf: id => nodes.get(id) ?? null,
  })

const shape = (actors: Actor[]) =>
  actors.map(actor => [actor.name, actor.kind, actors.find(one => one.id === actor.parentId)?.name])

describe('a model written back from its scene', () => {
  it('reads again as it was written: its nodes, their parents and their places', () => {
    const { level, blocks } = opened(car())
    const again = opened(written(level, blocks)).level
    expect(shape(again.actors)).toEqual(shape(level.actors))
    expect(again.actors.map(actor => actor.transform)).toEqual(
      level.actors.map(actor => actor.transform),
    )
  })

  it('keeps a material shared, and a mesh two nodes draw one mesh', () => {
    const { level, blocks } = opened(car())
    const again = opened(written(level, blocks))
    const wheels = again.level.actors.filter(actor => ['Wheel', 'Rim'].includes(actor.name))
    expect(new Set(wheels.map(actor => actor.kind === 'mesh' && actor.geometry)).size).toBe(1)
    expect(new Set(wheels.map(actor => actor.kind === 'mesh' && actor.materialShare)).size).toBe(1)
  })

  it('writes a material as edited, every object wearing it seeing it', () => {
    const { level, blocks } = opened(car())
    const edited: Level = {
      ...level,
      actors: level.actors.map(actor =>
        actor.kind === 'mesh' && actor.materialShare === '1'
          ? { ...actor, material: { ...actor.material, color: '#ff0000', roughness: 0.5 } }
          : actor,
      ),
    }
    const again = opened(written(edited, blocks)).level.actors
    const tyres = again.filter(actor => actor.kind === 'mesh' && actor.materialShare === '1')
    expect(tyres.length).toBeGreaterThan(1)
    for (const tyre of tyres)
      if (tyre.kind === 'mesh')
        expect(tyre.material).toMatchObject({ color: '#ff0000', roughness: 0.5 })
  })

  it('keeps what the file set on its maps, the maps of its extensions and their pictures', () => {
    const textured = car({
      extensionsUsed: ['EXT_texture_webp', 'KHR_texture_transform', 'KHR_materials_clearcoat'],
      extensionsRequired: ['EXT_texture_webp'],
      images: [
        { uri: 'data:image/png;base64,iVBORw0KGgo=' },
        { uri: 'data:image/webp;base64,UklGRg==' },
      ],
      textures: [{ source: 0 }, { extensions: { EXT_texture_webp: { source: 1 } } }],
      materials: [
        {
          name: 'Paint',
          alphaMode: 'BLEND',
          pbrMetallicRoughness: {
            baseColorTexture: {
              index: 0,
              extensions: { KHR_texture_transform: { scale: [2, 2] } },
            },
          },
          extensions: {
            KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatTexture: { index: 1 } },
          },
        },
        { name: 'Tyre', pbrMetallicRoughness: { baseColorTexture: { index: 1 } } },
      ],
    })
    const { level, blocks } = opened(textured)
    const tyre = level.actors.find(actor => actor.kind === 'mesh' && actor.materialShare === '1')
    expect(tyre?.kind === 'mesh' && tyre.material.map).toMatch(/#images\/1/)
    const json = openGltf(written(level, blocks, textured)).json
    const [paint] = jsonRecords(json.materials)
    const textures = jsonRecords(json.textures)
    const imageOf = (index: unknown) => {
      const texture = textures[Number(index)] ?? {}
      return texture.source ?? jsonRecord(jsonRecord(texture.extensions).EXT_texture_webp).source
    }
    expect(paint?.alphaMode).toBe('BLEND')
    const base = jsonRecord(jsonRecord(paint?.pbrMetallicRoughness).baseColorTexture)
    expect(imageOf(base.index)).toBe(0)
    expect(base.extensions).toEqual({ KHR_texture_transform: { scale: [2, 2] } })
    const coat = jsonRecord(
      jsonRecord(jsonRecord(paint?.extensions).KHR_materials_clearcoat).clearcoatTexture,
    )
    expect(imageOf(coat.index)).toBe(1)
    expect(json.extensionsUsed).toEqual(
      expect.arrayContaining([
        'EXT_texture_webp',
        'KHR_texture_transform',
        'KHR_materials_clearcoat',
      ]),
    )
    expect(json.extensionsRequired).toEqual(['EXT_texture_webp'])
  })

  it('reads glass as a physical surface and writes it back over what else its extensions hold', () => {
    const glass = car({
      materials: [
        {
          name: 'Paint',
          extensions: {
            KHR_materials_transmission: { transmissionFactor: 0.85 },
            KHR_materials_volume: { thicknessFactor: 0.1, attenuationDistance: 2 },
          },
        },
        { name: 'Tyre' },
      ],
    })
    const { level, blocks } = opened(glass)
    const paint = level.actors.find(actor => actor.kind === 'mesh' && actor.materialShare === '0')
    expect(paint?.kind === 'mesh' && paint.material).toMatchObject({
      kind: 'physical',
      transmission: 0.85,
      thickness: 0.1,
    })
    const clearer: Level = {
      ...level,
      actors: level.actors.map(actor =>
        actor.kind === 'mesh' && actor.materialShare === '0'
          ? { ...actor, material: { ...actor.material, transmission: 0.5, thickness: 0 } }
          : actor,
      ),
    }
    const [kept] = jsonRecords(openGltf(written(clearer, blocks, glass)).json.materials)
    expect(kept?.extensions).toEqual({
      KHR_materials_transmission: { transmissionFactor: 0.5 },
      KHR_materials_volume: { attenuationDistance: 2 },
    })
  })

  it('keeps a skin bound to its bones, read again as it was', () => {
    const { level, blocks, nodes } = opened(arm())
    const again = opened(written(level, blocks, arm(), nodes)).level.actors
    const skin = again.find(actor => actor.name === 'Skin')
    const bones = again.filter(actor => actor.kind === 'bone').map(actor => actor.id)
    expect(skin?.kind === 'mesh' && skin.skin?.joints).toEqual(bones)
  })

  it("keeps the animations, each channel on its bone's new node, its notifies with it", () => {
    const { level, blocks, nodes } = opened(arm())
    const json = openGltf(written(level, blocks, arm(), nodes)).json
    const [wave] = jsonRecords(json.animations)
    const [channel] = jsonRecords(wave?.channels)
    const node = jsonRecords(json.nodes)[Number(jsonRecord(channel?.target).node)]
    expect([node?.name, jsonRecord(wave?.extras).aidesktopstudio]).toEqual([
      'Lower',
      { notifies: [{ id: 'n1', name: 'Step', time: 0.5 }] },
    ])
  })

  it('drops the channels of a bone deleted since, and an animation left with none', () => {
    const { level, blocks, nodes } = opened(arm())
    const lower = level.actors.find(actor => actor.name === 'Lower')?.id
    const without = { ...level, actors: level.actors.filter(actor => actor.id !== lower) }
    expect(openGltf(written(without, blocks, arm(), nodes)).json.animations).toBeUndefined()
  })
})
