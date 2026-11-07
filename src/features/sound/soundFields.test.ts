import { describe, expect, it } from 'vitest'
import { TRANSLATIONS } from '@/i18n'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import {
  ATTENUATION_CURVES,
  ATTENUATION_SHAPES,
  MIX_GROUPS,
  NATURAL_FALLOFFS,
  type AttenuationShape,
} from '@/model/sound'
import type { PropertyField } from '@shared/domain/propertySpec'
import { isRecord } from '@shared/guards'
import { bound } from '@shared/numeric'
import {
  airFields,
  attenuationFields,
  needsFile,
  occlusionFields,
  playbackFields,
  reverbDetailFields,
  reverbFields,
  volumeFields,
  zoneFields,
} from './soundFields'

function sound(fields: Partial<ActorOf<'ambientSound'>> = {}): ActorOf<'ambientSound'> {
  const actor = createActor('ambientSound')
  if (actor.kind !== 'ambientSound') throw new Error('not a sound')
  return { ...actor, ...fields }
}

function room(fields: Partial<ActorOf<'audioVolume'>> = {}): ActorOf<'audioVolume'> {
  const actor = createActor('audioVolume')
  if (actor.kind !== 'audioVolume') throw new Error('not a volume')
  return { ...actor, ...fields }
}

const names = (fields: { name: string }[]) => fields.map(field => field.name)

/** The rows that wait, by name, with the key of the sentence each says. */
const blockedOf = (fields: PropertyField[]) =>
  Object.fromEntries(fields.flatMap(field => (field.blocked ? [[field.name, field.blocked]] : [])))

describe('the Details of an Ambient Sound', () => {
  it('starts from the defaults, Master alone', () => {
    const fields = playbackFields(sound())
    expect(fields.find(field => field.name === 'group')?.value).toBe('master')
    expect(fields.find(field => field.name === 'autoActivate')?.value).toBe(true)
  })

  it('shows the fields of its shape only', () => {
    expect(names(attenuationFields(sound()))).toContain('radius')
    expect(names(attenuationFields(sound()))).not.toContain('coneAngle')
    const cone = names(attenuationFields(sound({ attenuation: { shape: 'cone' } })))
    expect(cone).toEqual(expect.arrayContaining(['coneAngle', 'coneFalloffAngle', 'coneOffset']))
    expect(names(attenuationFields(sound({ attenuation: { shape: 'box' } })))).toContain('extent')
  })

  it('shows the natural sound’s decibels on that curve alone', () => {
    expect(names(attenuationFields(sound()))).not.toContain('dbAtMax')
    expect(names(attenuationFields(sound({ attenuation: { curve: 'naturalSound' } })))).toContain(
      'dbAtMax',
    )
  })

  it('hides what does not act: the shape when it does not attenuate, the filter while off', () => {
    expect(names(airFields(sound()))).toEqual(['airAbsorption'])
    // The side it comes from and its reverb send are read whether it attenuates or not.
    expect(names(attenuationFields(sound({ attenuation: { attenuate: false } })))).toEqual([
      'attenuate',
      'spatialize',
      'reverbSend',
    ])
  })

  it('says what follows the reach only where something can: a box is silent past it', () => {
    const past = (shape: AttenuationShape) =>
      names(attenuationFields(sound({ attenuation: { curve: 'naturalSound', shape } })))
    expect(past('sphere')).toContain('falloffMode')
    expect(past('capsule')).toContain('falloffMode')
    expect(past('cone')).toContain('falloffMode')
    expect(past('box')).toContain('dbAtMax')
    expect(past('box')).not.toContain('falloffMode')
  })

  it('greys the air’s distances until its two cutoffs differ', () => {
    const on = { airAbsorption: true }
    const same = airFields(sound({ attenuation: on }))
    expect(names(same)).toEqual([
      'airAbsorption',
      'lpfFrequencyAtMin',
      'lpfFrequencyAtMax',
      'lpfDistanceMin',
      'lpfDistanceMax',
    ])
    expect(blockedOf(same)).toEqual({
      lpfDistanceMin: 'sound.needs.cutoffs',
      lpfDistanceMax: 'sound.needs.cutoffs',
    })
    expect(
      blockedOf(airFields(sound({ attenuation: { ...on, lpfFrequencyAtMax: 2000 } }))),
    ).toEqual({})
  })

  it('offers the radius the air counts from where the attenuation rows do not', () => {
    const air = { airAbsorption: true, lpfFrequencyAtMax: 2000 }
    const inAir = (attenuation: Parameters<typeof sound>[0]) => names(airFields(sound(attenuation)))
    expect(inAir({ attenuation: { ...air, shape: 'box' } })).toContain('radius')
    expect(inAir({ attenuation: { ...air, attenuate: false } })).toContain('radius')
    expect(inAir({ attenuation: { ...air, shape: 'sphere' } })).not.toContain('radius')
    // Equal cutoffs: no distance changes anything, so neither does the radius.
    const box = airFields(sound({ attenuation: { airAbsorption: true, shape: 'box' } }))
    expect(blockedOf(box).radius).toBe('sound.needs.cutoffs')
  })

  it('greys the fade angle of a cone that already covers all around', () => {
    const cone = (coneAngle: number) =>
      blockedOf(attenuationFields(sound({ attenuation: { shape: 'cone', coneAngle } })))
    expect(cone(180)).toEqual({ coneFalloffAngle: 'sound.needs.coneAngle' })
    expect(cone(179)).toEqual({})
  })

  it('greys the transition until being hidden changes the sound', () => {
    const on = { occlusion: true }
    expect(blockedOf(occlusionFields(sound({ attenuation: on })))).toEqual({
      occlusionInterpolation: 'sound.needs.occluded',
    })
    expect(
      blockedOf(occlusionFields(sound({ attenuation: { ...on, occlusionVolume: 0.5 } }))),
    ).toEqual({})
    expect(
      blockedOf(occlusionFields(sound({ attenuation: { ...on, occlusionLowPass: 800 } }))),
    ).toEqual({})
  })

  it('greys every setting while it has no file, the rows it shows unchanged', () => {
    const silent = sound()
    for (const rows of [
      playbackFields(silent),
      attenuationFields(silent),
      airFields(silent),
      occlusionFields(silent),
    ]) {
      const waiting = needsFile(rows)
      expect(names(waiting)).toEqual(names(rows))
      expect(waiting.every(row => row.blocked === 'sound.needs.file')).toBe(true)
    }
  })

  it('draws what has both ends as a slider, within what the model validates', () => {
    const cone = attenuationFields(sound({ attenuation: { shape: 'cone', curve: 'naturalSound' } }))
    const specOf = (fields: typeof cone, name: string) =>
      fields.find(field => field.name === name)?.spec
    const playback = playbackFields(sound())
    expect(specOf(playback, 'volume')).toEqual({ control: 'slider', min: 0, max: 4, step: 0.05 })
    expect(specOf(playback, 'pitch')).toMatchObject({ control: 'slider', min: 0.125, max: 4 })
    expect(specOf(cone, 'coneAngle')).toMatchObject({ control: 'slider', min: 0, max: 180 })
    expect(specOf(cone, 'coneFalloffAngle')).toMatchObject({ control: 'slider', min: 0, max: 180 })
    expect(specOf(cone, 'dbAtMax')).toMatchObject({ control: 'slider', min: -60, max: 0 })
  })

  it('lets the pitch slider stand on both of its ends and on 1', () => {
    const pitch = playbackFields(sound()).find(field => field.name === 'pitch')?.spec
    if (pitch?.control !== 'slider') throw new Error('not a slider')
    expect(bound(0.125, pitch)).toBe(0.125)
    expect(bound(1, pitch)).toBe(1)
    expect(bound(4, pitch)).toBe(4)
  })
})

describe('the Details of an Audio Volume', () => {
  it('shows the room’s fields only while its reverb applies', () => {
    expect(names(reverbFields(room()))).toEqual(['apply', 'volume', 'decayTime', 'fadeTime'])
    expect(names(reverbDetailFields(room()))).toEqual([
      'gain',
      'decayHFRatio',
      'density',
      'diffusion',
      'lateDelay',
    ])
    const off = room({ reverb: { apply: false } })
    expect(names(reverbFields(off))).toEqual(['apply'])
    expect(blockedOf(reverbFields(off))).toEqual({})
    // Its fine tuning is a section of its own: greyed, not hidden.
    const detail = reverbDetailFields(off)
    expect(names(detail)).toEqual(['gain', 'decayHFRatio', 'density', 'diffusion', 'lateDelay'])
    expect(new Set(Object.values(blockedOf(detail)))).toEqual(new Set(['sound.needs.reverbOn']))
    expect(Object.keys(blockedOf(detail))).toHaveLength(5)
    // The walls do not go through the reverb.
    expect(blockedOf(zoneFields(off))).toEqual({})
  })

  it('greys all but its switch and its box while it is off', () => {
    const off = room({ enabled: false })
    const rows = [
      ...volumeFields(off),
      ...reverbFields(off),
      ...reverbDetailFields(off),
      ...zoneFields(off),
    ]
    expect(names(volumeFields(off))).toEqual(['enabled', 'priority', 'extent'])
    expect(rows.filter(row => !row.blocked).map(row => row.name)).toEqual(['enabled', 'extent'])
    expect(rows.every(row => !row.blocked || row.blocked === 'sound.needs.volumeOn')).toBe(true)
    expect(rows.length).toBeGreaterThan(15)
    expect(blockedOf(volumeFields(room()))).toEqual({})
  })

  it('greys the room’s shape while it is heard at no level, never both of its levels', () => {
    const shape = ['decayTime', 'fadeTime', 'decayHFRatio', 'density', 'diffusion', 'lateDelay']
    const all = (actor: ActorOf<'audioVolume'>) =>
      blockedOf([...reverbFields(actor), ...reverbDetailFields(actor)])
    const silent = all(room({ reverb: { volume: 0 } }))
    expect(Object.keys(silent).sort()).toEqual([...shape, 'gain'].sort())
    expect(new Set(Object.values(silent))).toEqual(new Set(['sound.needs.reverbVolume']))
    const flat = all(room({ reverb: { gain: 0 } }))
    expect(Object.keys(flat).sort()).toEqual([...shape, 'volume'].sort())
    expect(new Set(Object.values(flat))).toEqual(new Set(['sound.needs.reverbGain']))
    // Both at 0: each is a way out, so neither waits on the other.
    expect(Object.keys(all(room({ reverb: { volume: 0, gain: 0 } }))).sort()).toEqual(
      [...shape].sort(),
    )
    expect(all(room())).toEqual({})
  })
})

describe('the words of these rows', () => {
  const air = { airAbsorption: true, lpfFrequencyAtMax: 2000 }
  const attenuated = ATTENUATION_SHAPES.flatMap(shape =>
    attenuationFields(sound({ attenuation: { shape, curve: 'naturalSound' } })),
  )
  const references: ('fr' | 'en')[] = ['fr', 'en']
  const families: [label: string, hint: string, rows: { name: string }[]][] = [
    ['playback', 'playbackHints', playbackFields(sound())],
    [
      'attenuation',
      'attenuationHints',
      [
        ...attenuated,
        ...airFields(sound({ attenuation: { ...air, shape: 'box' } })),
        ...occlusionFields(sound({ attenuation: { occlusion: true } })),
      ],
    ],
    ['volume', 'volumeHints', volumeFields(room())],
    ['reverb', 'reverbHints', [...reverbFields(room()), ...reverbDetailFields(room())]],
    ['zone', 'zoneHints', zoneFields(room())],
  ]
  const said = (language: 'fr' | 'en', key: string): unknown => {
    // Widened, not cast: the bundle's inferred type has no index signature.
    const bundle: unknown = TRANSLATIONS[language]
    return `sound.${key}`
      .split('.')
      .reduce<unknown>((at, part) => (isRecord(at) ? at[part] : undefined), bundle)
  }

  it.each(references)('name and explain each of them in %s, never by its label', code => {
    for (const [label, hint, rows] of families)
      for (const { name } of rows) {
        const word = said(code, `${label}.${name}`)
        const sentence = said(code, `${hint}.${name}`)
        expect(typeof word, `${label}.${name}`).toBe('string')
        expect(typeof sentence, `${hint}.${name}`).toBe('string')
        expect(sentence).not.toBe(word)
      }
  })

  it.each(references)('say in %s what a row that waits needs first', code => {
    const waiting = [
      ...needsFile(playbackFields(sound())),
      ...airFields(sound({ attenuation: { airAbsorption: true } })),
      ...occlusionFields(sound({ attenuation: { occlusion: true } })),
      ...volumeFields(room({ enabled: false })),
      ...reverbDetailFields(room({ reverb: { apply: false } })),
      ...reverbFields(room({ reverb: { volume: 0 } })),
      ...reverbFields(room({ reverb: { gain: 0 } })),
      ...attenuationFields(sound({ attenuation: { shape: 'cone', coneAngle: 180 } })),
    ].flatMap(row => (row.blocked ? [row.blocked] : []))
    expect(new Set(waiting).size).toBe(8)
    for (const key of waiting)
      expect(typeof said(code, key.replace(/^sound\./, '')), key).toBe('string')
  })

  it.each(references)('offer a word for each choice of a menu in %s', code => {
    const choices: [string, readonly string[]][] = [
      ['groups', MIX_GROUPS],
      ['shapes', ATTENUATION_SHAPES],
      ['curves', ATTENUATION_CURVES],
      ['falloffModes', NATURAL_FALLOFFS],
    ]
    for (const [family, values] of choices)
      for (const value of values) expect(typeof said(code, `${family}.${value}`)).toBe('string')
  })
})
