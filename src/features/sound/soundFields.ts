import type { ActorOf } from '@/model/level'
import { OPEN_FILTER } from '@/runtime/audio/attenuation'
import {
  AMBIENT_ZONE_DEFAULTS,
  ATTENUATION_CURVES,
  ATTENUATION_DEFAULTS,
  ATTENUATION_SHAPES,
  attenuationOf,
  MIX_GROUPS,
  NATURAL_FALLOFFS,
  PITCH_RANGE,
  REVERB_DEFAULTS,
  VOLUME_RANGE,
  type AttenuationSettings,
} from '@/model/sound'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'

/**
 * The Details of an Ambient Sound and an Audio Volume as descriptors, their categories in this
 * order: the sound and how it plays, its attenuation, its air absorption, its occlusion; a volume's
 * room, the room's fine tuning and its walls. A field shows only where it means something: a cone's
 * angles on a cone, the natural sound's decibels on that curve, a section's rows once its own switch
 * is on. A field that waits on another option the person can set is shown greyed, `blocked` naming
 * the sentence that says what to do first: a sound's settings without a file, a volume's room while
 * the volume is off (`volumeAt` in `soundWorld.ts` skips it).
 *
 * Hertz stay numbers though they have both ends: the slider is linear and hearing is not, so 20 to
 * 20 000 would leave the useful values in its first pixels.
 */

const METRES: PropertySpec = { control: 'number', min: 0, step: 0.1 }
const SECONDS: PropertySpec = { control: 'number', min: 0, step: 0.05 }
const HERTZ: PropertySpec = { control: 'number', min: 20, max: 20000, step: 10 }
const SHARE: PropertySpec = { control: 'slider', min: 0, max: 1, step: 0.01 }
const DEGREES: PropertySpec = { control: 'slider', min: 0, max: 180, step: 1 }

/** The class a sound plays in; `master` stands for none, Master alone. */
export const NO_GROUP = 'master'

/** `row`, greyed on the sentence `need` names, where it waits on something; as it was otherwise. */
const waiting = (row: PropertyField, need: string | undefined): PropertyField =>
  need ? { ...row, blocked: need } : row

/**
 * A sound's rows while no file is chosen: `syncAmbient` never starts it and a script's `play()`
 * finds nothing to load, so every one of them waits on the file.
 */
export const needsFile = (rows: readonly PropertyField[]): PropertyField[] =>
  rows.map(row => waiting(row, 'sound.needs.file'))

export function playbackFields(actor: ActorOf<'ambientSound'>): PropertyField[] {
  return [
    {
      name: 'volume',
      value: actor.volume ?? 1,
      spec: { control: 'slider', ...VOLUME_RANGE, step: 0.05 },
      fallback: 1,
    },
    { name: 'loop', value: actor.loop ?? true, fallback: true },
    { name: 'autoActivate', value: actor.autoActivate ?? true, fallback: true },
    {
      name: 'group',
      value: actor.group ?? NO_GROUP,
      spec: { control: 'choice', options: MIX_GROUPS, labelPrefix: 'sound.groups.' },
      fallback: NO_GROUP,
    },
    {
      name: 'pitch',
      value: actor.pitch ?? 1,
      // A step that lands on both the floor (0.125) and 1: the slider snaps to its multiples.
      spec: { control: 'slider', ...PITCH_RANGE, step: 0.025 },
      fallback: 1,
    },
    { name: 'fadeIn', value: actor.fadeIn ?? 0, spec: SECONDS, fallback: 0 },
    { name: 'startTime', value: actor.startTime ?? 0, spec: SECONDS, fallback: 0 },
  ]
}

const field = (
  settings: AttenuationSettings,
  name: keyof AttenuationSettings,
  spec?: PropertySpec,
): PropertyField => ({
  name,
  value: settings[name],
  ...(spec ? { spec } : {}),
  fallback: ATTENUATION_DEFAULTS[name],
})

/** The shape heard at full volume and how the volume falls past it. */
export function attenuationFields(actor: ActorOf<'ambientSound'>): PropertyField[] {
  const settings = attenuationOf(actor.attenuation)
  const attenuate = field(settings, 'attenuate')
  // `voice.ts` reads these two whether the sound attenuates or not.
  const either = [field(settings, 'spatialize'), field(settings, 'reverbSend')]
  if (!settings.attenuate) return [attenuate, ...either]
  const fields = [
    attenuate,
    field(settings, 'shape', {
      control: 'choice',
      options: ATTENUATION_SHAPES,
      labelPrefix: 'sound.shapes.',
    }),
  ]
  if (settings.shape === 'box')
    fields.push(field(settings, 'extent', { control: 'vector3', step: 0.1 }))
  else fields.push(field(settings, 'radius', METRES))
  if (settings.shape === 'capsule') fields.push(field(settings, 'halfHeight', METRES))
  if (settings.shape === 'cone')
    fields.push(
      field(settings, 'coneAngle', DEGREES),
      // `attenuationGain`: no angle lies past 180, so every curve answers full volume.
      waiting(
        field(settings, 'coneFalloffAngle', DEGREES),
        settings.coneAngle >= 180 ? 'sound.needs.coneAngle' : undefined,
      ),
      field(settings, 'coneOffset', METRES),
    )
  fields.push(
    field(settings, 'falloffDistance', METRES),
    field(settings, 'curve', {
      control: 'choice',
      options: ATTENUATION_CURVES,
      labelPrefix: 'sound.curves.',
    }),
  )
  if (settings.curve === 'naturalSound') {
    fields.push(field(settings, 'dbAtMax', { control: 'slider', min: -60, max: 0, step: 1 }))
    // `attenuationGain` silences a box past its reach before any of these modes is read.
    if (settings.shape !== 'box')
      fields.push(
        field(settings, 'falloffMode', {
          control: 'choice',
          options: NATURAL_FALLOFFS,
          labelPrefix: 'sound.falloffModes.',
        }),
      )
  }
  fields.push(...either)
  return fields
}

/** Air absorption: its switch, its two cutoffs, then the distances that go from one to the other. */
export function airFields(actor: ActorOf<'ambientSound'>): PropertyField[] {
  const settings = attenuationOf(actor.attenuation)
  if (!settings.airAbsorption) return [field(settings, 'airAbsorption')]
  // `airCutoff` runs between the two: equal, no distance changes anything.
  const still =
    settings.lpfFrequencyAtMin === settings.lpfFrequencyAtMax ? 'sound.needs.cutoffs' : undefined
  // It counts past the radius whatever the shape, so the radius stays in reach where the
  // attenuation rows do not offer it.
  const radius =
    !settings.attenuate || settings.shape === 'box' ? [field(settings, 'radius', METRES)] : []
  return [
    field(settings, 'airAbsorption'),
    field(settings, 'lpfFrequencyAtMin', HERTZ),
    field(settings, 'lpfFrequencyAtMax', HERTZ),
    ...[
      ...radius,
      field(settings, 'lpfDistanceMin', METRES),
      field(settings, 'lpfDistanceMax', METRES),
    ].map(row => waiting(row, still)),
  ]
}

/** Occlusion: its switch, then what an occluded sound becomes. */
export function occlusionFields(actor: ActorOf<'ambientSound'>): PropertyField[] {
  const settings = attenuationOf(actor.attenuation)
  if (!settings.occlusion) return [field(settings, 'occlusion')]
  // `voice.ts`, `hear`: hidden, the sound goes to this volume and this cutoff; at 1 and wide open
  // it goes nowhere, and the transition has nothing to ease.
  const unchanged = settings.occlusionVolume === 1 && settings.occlusionLowPass >= OPEN_FILTER
  return [
    field(settings, 'occlusion'),
    field(settings, 'occlusionVolume', SHARE),
    field(settings, 'occlusionLowPass', HERTZ),
    waiting(
      field(settings, 'occlusionInterpolation', SECONDS),
      unchanged ? 'sound.needs.occluded' : undefined,
    ),
  ]
}

/** What a volume's room and walls wait on while it is off: `volumeAt` skips it. */
const volumeOff = (actor: ActorOf<'audioVolume'>) =>
  actor.enabled === false ? 'sound.needs.volumeOn' : undefined

export function volumeFields(actor: ActorOf<'audioVolume'>): PropertyField[] {
  return [
    { name: 'enabled', value: actor.enabled ?? true, fallback: true },
    waiting(
      {
        name: 'priority',
        value: actor.priority ?? 0,
        spec: { control: 'number', step: 1 },
        fallback: 0,
      },
      volumeOff(actor),
    ),
    {
      name: 'extent',
      value: actor.extent,
      spec: { control: 'vector3', step: 0.1 },
      fallback: [5, 3, 5],
    },
  ]
}

/**
 * What a row of the room waits on: the volume on, then its reverb on, then a level above 0. The
 * room plays at volume × gain (`wetLevel`), silent if either is 0, so each of the two waits on the
 * other — and neither does while both are 0, each then being a way out.
 */
function roomWait(actor: ActorOf<'audioVolume'>, name: keyof typeof REVERB_DEFAULTS) {
  const off = volumeOff(actor)
  if (off || name === 'apply') return off
  const { apply, volume, gain } = { ...REVERB_DEFAULTS, ...actor.reverb }
  if (!apply) return 'sound.needs.reverbOn'
  if (name === 'volume') return gain === 0 && volume > 0 ? 'sound.needs.reverbGain' : undefined
  if (name === 'gain') return volume === 0 && gain > 0 ? 'sound.needs.reverbVolume' : undefined
  if (volume === 0) return 'sound.needs.reverbVolume'
  return gain === 0 ? 'sound.needs.reverbGain' : undefined
}

function reverbField(
  actor: ActorOf<'audioVolume'>,
  name: keyof typeof REVERB_DEFAULTS,
  spec?: PropertySpec,
): PropertyField {
  return waiting(
    {
      name,
      value: { ...REVERB_DEFAULTS, ...actor.reverb }[name],
      ...(spec ? { spec } : {}),
      fallback: REVERB_DEFAULTS[name],
    },
    roomWait(actor, name),
  )
}

/** The room: whether it rings, how loud and how long; its rows once its own switch is on. */
export function reverbFields(actor: ActorOf<'audioVolume'>): PropertyField[] {
  const apply = reverbField(actor, 'apply')
  if (apply.value === false) return [apply]
  return [
    apply,
    reverbField(actor, 'volume', SHARE),
    reverbField(actor, 'decayTime', { control: 'slider', min: 0.1, max: 20, step: 0.05 }),
    reverbField(actor, 'fadeTime', SECONDS),
  ]
}

/**
 * The grain of that room, in a section of its own: greyed while the reverb is off. The delay stays
 * a number: on a slider, the two decimals of the readout would show ten values out of its hundred.
 */
export function reverbDetailFields(actor: ActorOf<'audioVolume'>): PropertyField[] {
  return [
    reverbField(actor, 'gain', SHARE),
    reverbField(actor, 'decayHFRatio', { control: 'slider', min: 0.1, max: 2, step: 0.01 }),
    reverbField(actor, 'density', SHARE),
    reverbField(actor, 'diffusion', SHARE),
    reverbField(actor, 'lateDelay', { control: 'number', min: 0, max: 0.1, step: 0.001 }),
  ]
}

/** The ambient zone: what the walls do to the sounds on their other side, while the volume is on. */
export function zoneFields(actor: ActorOf<'audioVolume'>): PropertyField[] {
  const zone = { ...AMBIENT_ZONE_DEFAULTS, ...actor.ambientZone }
  const of = (name: keyof typeof zone, spec: PropertySpec): PropertyField =>
    waiting(
      { name, value: zone[name], spec, fallback: AMBIENT_ZONE_DEFAULTS[name] },
      volumeOff(actor),
    )
  return [
    of('exteriorVolume', SHARE),
    of('exteriorLPF', HERTZ),
    of('exteriorTime', SECONDS),
    of('exteriorLPFTime', SECONDS),
    of('interiorVolume', SHARE),
    of('interiorLPF', HERTZ),
    of('interiorTime', SECONDS),
    of('interiorLPFTime', SECONDS),
  ]
}
