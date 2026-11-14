import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { EngineSchema } from '@/engine/engineSchema'
import { createActor } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import {
  CAMERA_FOV,
  LIGHT_COLOR,
  LIGHT_INTENSITY,
  MATERIAL_COLOR,
  type FieldTarget,
  type FieldTrack,
  type TrackKind,
} from '@/model/sequence'
import { newKey } from '@/runtime/sequenceCurve'
import schemaText from '../../../public/engine/schema.json?raw'
import { channelSchema, keyableField, keyableFields, skippedBecause } from './keyableFields'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

const lamp = createActor('light', { name: 'Lamp' })
const box = createActor('mesh', { name: 'Box' })
const lens = createActor('camera', { name: 'Lens' })

const named = (actor: Actor) =>
  new Map(keyableFields(schema, actor).map(field => [`${field.target}.${field.field}`, field]))

/** A number field of `target`, as a track names it. */
const number = (
  target: FieldTarget,
  field: string,
): Pick<FieldTrack, 'target' | 'field' | 'type'> => ({
  target,
  field,
  type: 'number',
})

const trackOn = (kind: TrackKind): FieldTrack => {
  if (kind.property !== 'field') throw new Error('a field track')
  return { ...kind, id: 'track', channels: [] }
}

describe('the engine settings of an actor a sequence keys', () => {
  it('lists a light’s numbers, flags and colours from the engine’s table, with what it says of each', () => {
    const fields = named(lamp)
    expect(fields.get('light.intensity')).toMatchObject({ type: 'number', channels: ['value'] })
    // A colour as its keys hold it: sRGB from 0 to 1, the engine's linear white.
    expect(fields.get('light.color')).toMatchObject({ type: 'color', default: [1, 1, 1] })
    expect(fields.get('light.castShadow')).toMatchObject({ type: 'bool', default: [1] })
    expect(fields.get('light.shadowCascades')).toMatchObject({ type: 'integer', minimum: 0 })
    expect(fields.get('light.innerConeAngle')?.unit).toBe('radians')
    expect(fields.get('light.diffuseShare')).toMatchObject({ minimum: 0, maximum: 1 })
    expect(fields.get('light.cloudScatteredLuminanceScale')?.type).toBe('linearColor')
    // A set of switches, a name and the actor's visibility (its own track) are not keyed.
    for (const left of ['lightingChannels', 'name', 'visible', 'editorHelper'])
      expect(fields.has(`light.${left}`), left).toBe(false)
    // Only a light's own target: a light holds no material.
    expect([...fields.values()].every(field => field.target === 'light')).toBe(true)
  })

  it('lists a mesh’s node and the fields its material’s kind reads', () => {
    const fields = named(box)
    expect(fields.get('object.castShadow')?.type).toBe('bool')
    expect(fields.get('object.customDepthStencilValue')).toMatchObject({
      type: 'integer',
      minimum: 0,
      maximum: 255,
    })
    expect(fields.get('material.color')?.type).toBe('color')
    expect(fields.get('material.roughness')?.type).toBe('number')
    // A standard surface reads no shininess, a phong one does; a lobe the engine has not, none.
    expect(fields.has('material.shininess')).toBe(false)
    expect(fields.has('material.iridescence')).toBe(false)
    if (box.kind !== 'mesh') throw new Error('a mesh actor')
    const phong = named({ ...box, material: { ...box.material, kind: 'phong' } })
    expect(phong.get('material.shininess')).toMatchObject({ type: 'number', unset: true })
  })

  it('lists a camera’s own optics, none of a node’s: its cut camera is never drawn', () => {
    const fields = named(lens)
    expect(fields.get('camera.fov')).toMatchObject({
      type: 'number',
      unit: 'degrees',
      default: [50],
    })
    expect(fields.get('camera.zoom')?.type).toBe('number')
    expect(fields.get('camera.constrainAspectRatio')?.type).toBe('bool')
    for (const node of ['castShadow', 'renderOrder', 'visible', 'holdout'])
      expect(fields.has(`camera.${node}`), node).toBe(false)
  })

  // Its Details' « Post-traitement »: every world setting its post-process may set, by its table.
  it('lists a camera’s look from the engine’s table of what its post-process sets', () => {
    const fields = named(lens)
    const look = [...fields.values()].filter(field => field.target === 'post')
    expect(look.map(field => field.field).sort()).toEqual(
      Object.keys(schema.cameraPostProcess).sort(),
    )
    expect(fields.get('post.vignette')).toMatchObject({
      type: 'number',
      minimum: 0,
      default: [0.4],
    })
    expect(fields.get('post.colorSaturationMaster')).toMatchObject({ type: 'number', default: [1] })
    expect(fields.get('post.tonemappingMethod')).toMatchObject({
      type: 'enum',
      options: ['filmic', 'standardAces'],
    })
    expect(fields.get('post.exposureApplyPhysicalCamera')?.type).toBe('bool')
    // Its weight is its camera's own field, keyed on it.
    expect(fields.get('camera.postProcessBlendWeight')?.type).toBe('number')
    expect(channelSchema(schema, number('post', 'sharpness'))).toMatchObject({
      minimum: 0,
      maximum: 10,
    })
    // Played whether the camera sets the field or leaves it to the world's.
    const vignette = trackOn({
      property: 'field',
      target: 'post',
      field: 'vignette',
      type: 'number',
    })
    expect(skippedBecause(schema, lens, null, vignette)).toBeNull()
  })

  it('lists a choice of the engine’s list as an enum, its options in the engine’s order', () => {
    // Its default as the rank a key holds: the engine's stationary light.
    expect(named(lamp).get('light.mobility')).toMatchObject({
      type: 'enum',
      options: ['static', 'stationary', 'movable'],
      channels: ['value'],
      default: [1],
    })
    expect(named(lens).get('camera.projection')).toMatchObject({
      type: 'enum',
      options: ['perspective', 'orthographic'],
      default: [0],
    })
    const mesh = named(box)
    expect(mesh.get('material.side')).toMatchObject({ options: ['front', 'back', 'double'] })
    // What the engine takes no write of — a material's domain, set as it is made — is no track.
    expect(mesh.has('material.domain')).toBe(false)
  })

  it('gives each field the bounds and notch the engine’s table gives, on the floor a track holds', () => {
    const fields = named(lamp)
    // The engine sets no floor to a light's strength: the one its track holds it to (`FLOORS`).
    expect(fields.get('light.intensity')?.minimum).toBe(0)
    expect(fields.get('light.shadowBias')).toMatchObject({ minimum: 0, maximum: 4 })
    expect(fields.get('light.angularRadius')).toMatchObject({
      minimum: 0,
      exclusiveMaximum: Math.PI / 2,
      unit: 'radians',
    })
    const light = (field: string) => channelSchema(schema, number('light', field))
    expect(light('intensity')).toMatchObject({ type: 'number', minimum: 0 })
    expect(light('diffuseShare')).toMatchObject({ minimum: 0, maximum: 1 })
    // A lens's angle has none in the engine's table.
    expect(channelSchema(schema, number('camera', 'fov'))).not.toHaveProperty('maximum')
    expect(light('wattage')).toBeUndefined()
    // A colour's channel: one of its numbers.
    expect(channelSchema(schema, { ...number('light', 'color'), type: 'color' })).toMatchObject({
      type: 'number',
      minimum: 0,
    })
  })

  it('lists none for an actor whose engine object takes no field track', () => {
    expect(keyableFields(schema, createActor('group'))).toEqual([])
    expect(keyableFields(schema, createActor('model'))).toEqual([])
  })

  it('holds the editor’s own field tracks to the engine’s types', () => {
    const pairs: [Actor, TrackKind][] = [
      [lamp, LIGHT_INTENSITY],
      [lamp, LIGHT_COLOR],
      [box, MATERIAL_COLOR],
      [lens, CAMERA_FOV],
    ]
    for (const [actor, kind] of pairs) {
      if (kind.property !== 'field') throw new Error('a field track')
      const found = keyableField(schema, actor, null, kind.target, kind.field)
      expect(typeof found === 'string' ? found : found.type, kind.field).toBe(kind.type)
    }
  })

  it('says why a name is no keyable field of the actor', () => {
    expect(keyableField(schema, lamp, null, 'material', 'color')).toMatch(/has no material/)
    expect(keyableField(schema, lamp, null, 'light', 'lightingChannels')).toMatch(
      /no keyable light field/,
    )
  })
})

describe('a field track that plays nothing', () => {
  it('says why: a field the actor has not, of another type, or left unset', () => {
    expect(skippedBecause(schema, lamp, null, trackOn(LIGHT_INTENSITY))).toBeNull()
    const gone = trackOn({ property: 'field', target: 'light', field: 'wattage', type: 'number' })
    expect(skippedBecause(schema, lamp, null, gone)).toMatch(/no keyable field wattage/)
    const retyped = trackOn({ ...LIGHT_INTENSITY, type: 'bool' })
    expect(skippedBecause(schema, lamp, null, retyped)).toMatch(/holds a number now/)
    expect(skippedBecause(schema, box, null, trackOn(LIGHT_INTENSITY))).toMatch(/no light/)
    if (box.kind !== 'mesh') throw new Error('a mesh actor')
    const phong: ActorOf<'mesh'> = { ...box, material: { ...box.material, kind: 'phong' } }
    const shine = trackOn({
      property: 'field',
      target: 'material',
      field: 'shininess',
      type: 'number',
    })
    expect(skippedBecause(schema, phong, null, shine)).toMatch(/unset/)
    // Given a value, it plays.
    expect(
      skippedBecause(
        schema,
        { ...phong, material: { ...phong.material, shininess: 40 } },
        null,
        shine,
      ),
    ).toBeNull()
  })

  // A key holds its option by name in the track's own list: one the engine dropped sets nothing.
  it('says which option its keys hold that the engine no longer lists', () => {
    const mobility = (options: string[], ranks: number[]): FieldTrack => ({
      id: 'track',
      property: 'field',
      target: 'light',
      field: 'mobility',
      type: 'enum',
      options,
      channels: [{ keys: ranks.map((rank, at) => newKey(at * SECOND, rank, 'constant')) }],
    })
    const dropped = mobility(['static', 'hovering', 'movable'], [0, 1])
    expect(skippedBecause(schema, lamp, null, dropped)).toMatch(
      /no longer lists hovering among the options of light\.mobility \(static, stationary, movable\)/,
    )
    // An option of its list no key holds sets nothing either way; another order is still its own.
    expect(skippedBecause(schema, lamp, null, mobility(['static', 'hovering'], [0]))).toBeNull()
    expect(
      skippedBecause(schema, lamp, null, mobility(['movable', 'static', 'stationary'], [0, 2])),
    ).toBeNull()
  })
})
