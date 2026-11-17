import { describe, expect, it, vi } from 'vitest'
import { loadEngineSchema, type EngineSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import fieldWords from '@/i18n/fr/engineFields.json'
import { createActor } from '@/model/factory'
import schemaText from '../../../public/engine/schema.json?raw'
import { keyableFields, type KeyableField } from './keyableFields'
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

  // Details' « Post-traitement »: its weight at its head, its fields by the words Details shows.
  it('lists a camera’s look under its own group, its weight with it, worded as Details', async () => {
    // Its words by its world family, which the schema the editor fetched says.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(schemaText)),
    )
    await loadEngineSchema()
    const actor = createActor('camera', { name: 'Cam' })
    const fields = keyableFields(schema, actor)
    const choices = trackChoices(i18n.t, actor.kind, fields, new Set())
    expect([...new Set(choices.map(choice => choice.group))]).toEqual([
      'Acteur',
      'Caméra',
      'Post-traitement',
    ])
    const choice = (key: string) => choices.find(one => one.key === key)
    expect(choice('camera.postProcessBlendWeight')?.group).toBe('Post-traitement')
    expect(choice('post.vignette')).toMatchObject({
      label: 'Vignettage',
      group: 'Post-traitement',
      ask: { target: 'post', field: 'vignette' },
    })
    expect(choice('post.colorSaturationMaster')?.label).toBe('Saturation globale')
  })

  // The reference's Spawned track: an actor the sequence builds itself, never one of the scene.
  it('offers a Spawned track to a spawnable alone', () => {
    const actor = createActor('mesh', { name: 'Crate' })
    const own = (spawnable: boolean) =>
      trackChoices(i18n.t, actor.kind, [], new Set(), spawnable).map(choice => choice.key)
    expect(own(false)).toEqual(['transform', 'visible'])
    expect(own(true)).toEqual(['transform', 'visible', 'spawned'])
  })

  // An effect's spawning is the particles': no new track of it while the project switches them off.
  it('offers no Active track to an effect while the particles are off', () => {
    const own = (modules?: Record<string, boolean>) =>
      trackChoices(i18n.t, 'particleEffect', [], new Set(), false, modules).map(one => one.key)
    expect(own(undefined)).toEqual(['transform', 'visible', 'active'])
    expect(own({ particles: false })).toEqual(['transform', 'visible'])
  })

  // A camera's aperture and focus set its depth of field, the effects': its framing is no module's.
  it('offers no key of a camera’s focus while the effects are off, its framing kept', () => {
    const field = (name: string): KeyableField => ({
      target: 'camera',
      field: name,
      type: 'number',
      channels: ['value'],
    })
    const fields = [field('focalLength'), field('aperture'), field('focusDistance')]
    const keys = (modules?: Record<string, boolean>) =>
      trackChoices(i18n.t, 'camera', fields, new Set(), false, modules).map(one => one.key)
    expect(keys(undefined)).toContain('camera.aperture')
    expect(keys({ effects: false })).toEqual(['transform', 'visible', 'camera.focalLength'])
  })

  // The reference Sequence editor keeps one track per property: the one held stays listed, greyed.
  it('lists a track the binding has as taken, saying so', () => {
    const { choices } = choicesOf('light', ['transform', 'light.intensity'])
    const taken = choices.filter(choice => choice.taken !== undefined).map(choice => choice.key)
    expect(taken).toEqual(['transform', 'light.intensity'])
    expect(choices.find(choice => choice.key === 'light.intensity')?.taken).toMatch(/déjà/)
  })
})
