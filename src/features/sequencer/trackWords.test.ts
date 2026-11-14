import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import fieldWords from '@/i18n/fr/engineFields.json'
import { createActor } from '@/model/factory'
import schemaText from '../../../public/engine/schema.json?raw'
import { keyableFields } from './keyableFields'
import { trackChoices } from './trackWords'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

// The words Details shows an engine field by, loaded as a form asks for them.
i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)

const choicesOf = (kind: 'light' | 'mesh' | 'model', held: readonly string[] = []) => {
  const actor = createActor(kind, { name: 'Actor' })
  const fields = keyableFields(schema, actor)
  return { fields, choices: trackChoices(i18n.t, actor.kind, fields, new Set(held)) }
}

describe('« + Track » of a bound actor', () => {
  it('lists its own tracks, then every engine setting it can key, under what holds it', () => {
    const { fields, choices } = choicesOf('light')
    expect(fields.length).toBeGreaterThan(80)
    expect(choices.map(choice => choice.key)).toEqual([
      'transform',
      'visible',
      ...fields.map(field => `light.${field.field}`),
    ])
    expect([...new Set(choices.map(choice => choice.group))]).toEqual(['Acteur', 'Lumière'])
    // Named as Details names the field, and asked of `levelSequence.addTrack` by it.
    expect(choices.find(choice => choice.key === 'light.intensity')).toMatchObject({
      label: 'Intensité',
      ask: { target: 'light', field: 'intensity' },
    })
    expect(choices.find(choice => choice.key === 'light.mobility')?.label).toBe('Mobilité')
    expect(choices.every(choice => choice.hint !== '' && choice.hint !== choice.label)).toBe(true)
  })

  it('groups a mesh’s settings by its node and its material, and a model’s animation under it', () => {
    const mesh = choicesOf('mesh').choices
    expect([...new Set(mesh.map(choice => choice.group))]).toEqual(['Acteur', 'Objet', 'Matériau'])
    expect(mesh.find(choice => choice.key === 'material.side')?.label).toBe('Faces dessinées')
    expect(mesh.find(choice => choice.key === 'object.castShadow')?.group).toBe('Objet')
    const model = choicesOf('model').choices
    expect(model.map(choice => choice.key)).toEqual(['transform', 'visible', 'animation'])
  })

  // The reference's Spawned track: an actor the sequence builds itself, never one of the scene.
  it('offers a Spawned track to a spawnable alone', () => {
    const actor = createActor('mesh', { name: 'Crate' })
    const own = (spawnable: boolean) =>
      trackChoices(i18n.t, actor.kind, [], new Set(), spawnable).map(choice => choice.key)
    expect(own(false)).toEqual(['transform', 'visible'])
    expect(own(true)).toEqual(['transform', 'visible', 'spawned'])
  })

  // The reference Sequencer keeps one track per property: the one held stays listed, greyed.
  it('lists a track the binding has as taken, saying so', () => {
    const { choices } = choicesOf('light', ['transform', 'light.intensity'])
    const taken = choices.filter(choice => choice.taken !== undefined).map(choice => choice.key)
    expect(taken).toEqual(['transform', 'light.intensity'])
    expect(choices.find(choice => choice.key === 'light.intensity')?.taken).toMatch(/déjà/)
  })
})
