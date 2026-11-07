import { z } from 'zod'

/**
 * Sound in the editor's units (metres, degrees, seconds, hertz): the attenuation settings, the
 * sound classes the engine ships (Master, Music, SFX, Voice) and their concurrency, and the reverb
 * an Audio Volume puts on the listener. A sound itself is the project's audio file, read by every
 * browser (`.wav`, `.ogg`, `.mp3`): its settings (volume, pitch, attenuation) are carried by the
 * actor or the call that plays it, and by the project for the classes — no sound or attenuation
 * asset, no file format of the editor's.
 */

const Vec3 = z.tuple([z.number(), z.number(), z.number()])

/** The Music, SFX and Voice classes, children of Master. A sound with none is Master's. */
export const SoundGroup = z.enum(['music', 'sfx', 'voice'])
export type SoundGroup = z.infer<typeof SoundGroup>

/** Master, which every sound goes through, and its three children. */
export const MixGroup = z.enum(['master', 'music', 'sfx', 'voice'])
export const MIX_GROUPS = MixGroup.options
export type MixGroup = z.infer<typeof MixGroup>

/** The volume a sound is heard in, its falloff measured from its edge. */
export const AttenuationShape = z.enum(['sphere', 'capsule', 'box', 'cone'])
export const ATTENUATION_SHAPES = AttenuationShape.options
export type AttenuationShape = z.infer<typeof AttenuationShape>

/** The attenuation function, a custom curve left out: a curve asset has no format here. */
export const AttenuationCurve = z.enum([
  'linear',
  'logarithmic',
  'inverse',
  'logReverse',
  'naturalSound',
])
export const ATTENUATION_CURVES = AttenuationCurve.options
export type AttenuationCurve = z.infer<typeof AttenuationCurve>

/** What the natural falloff does past its distance: carry on, fall silent, or hold its level. */
export const NaturalFalloff = z.enum(['continues', 'silent', 'hold'])
export const NATURAL_FALLOFFS = NaturalFalloff.options
export type NaturalFalloff = z.infer<typeof NaturalFalloff>

const Hertz = z.number().min(20).max(20000)

/** The attenuation settings, field by field; each absent field takes its default (below). */
export const Attenuation = z.object({
  attenuate: z.boolean().optional().describe('Enable Volume Attenuation: fades with distance'),
  spatialize: z
    .boolean()
    .optional()
    .describe('Enable Spatialization: heard from its side, left or right of the camera; true'),
  shape: AttenuationShape.optional().describe('sphere (default), capsule, box or cone'),
  radius: z
    .number()
    .min(0)
    .optional()
    .describe('Metres at full volume: the sphere, the capsule’s radius, the cone’s length; 4'),
  halfHeight: z
    .number()
    .min(0)
    .optional()
    .describe('Capsule: metres from its centre to each end, along the actor’s up; 4'),
  extent: Vec3.optional().describe('Box: half sizes in metres, at full volume; 4 each'),
  coneAngle: z
    .number()
    .min(0)
    .max(180)
    .optional()
    .describe('Cone: degrees off the actor’s forward (-Z) heard at full volume; 30'),
  coneFalloffAngle: z
    .number()
    .min(0)
    .max(180)
    .optional()
    .describe('Cone: degrees past coneAngle over which it fades; 30'),
  coneOffset: z
    .number()
    .min(0)
    .optional()
    .describe('Cone: metres behind the actor the cone starts; 0'),
  falloffDistance: z
    .number()
    .min(0)
    .optional()
    .describe('Metres past the shape over which the volume falls to silence; 36'),
  curve: AttenuationCurve.optional().describe(
    'Attenuation Function: linear (default), logarithmic, inverse, logReverse, naturalSound',
  ),
  dbAtMax: z
    .number()
    .min(-60)
    .max(0)
    .optional()
    .describe('naturalSound: decibels at the end of the falloff; -60'),
  falloffMode: NaturalFalloff.optional().describe(
    'naturalSound past the falloff: continues (default) fading, silent, or hold its level; a box is always silent there',
  ),
  airAbsorption: z
    .boolean()
    .optional()
    .describe(
      'Enable Air Absorption: a low-pass filter closing with distance; inaudible until lpfFrequencyAtMin or lpfFrequencyAtMax is lowered; false',
    ),
  lpfDistanceMin: z
    .number()
    .min(0)
    .optional()
    .describe('Air absorption: metres past the radius, whatever the shape, where it starts; 30'),
  lpfDistanceMax: z
    .number()
    .min(0)
    .optional()
    .describe('Air absorption: metres past the radius, whatever the shape, where it ends; 60'),
  lpfFrequencyAtMin: Hertz.optional().describe('Air absorption: cutoff in Hz at the start; 20000'),
  lpfFrequencyAtMax: Hertz.optional().describe('Air absorption: cutoff in Hz at the end; 20000'),
  occlusion: z
    .boolean()
    .optional()
    .describe(
      'Enable Occlusion: muffled and lowered while geometry stands between; inaudible until occlusionVolume or occlusionLowPass is lowered; false',
    ),
  occlusionLowPass: Hertz.optional().describe('Occlusion: cutoff in Hz while occluded; 20000'),
  occlusionVolume: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Occlusion: volume multiplier while occluded; 1'),
  occlusionInterpolation: z
    .number()
    .min(0)
    .optional()
    .describe('Occlusion: seconds to go in or out of it; 0.1'),
  reverbSend: z
    .boolean()
    .optional()
    .describe('Enable Reverb Send: heard through the Audio Volume the listener stands in; true'),
})
export type Attenuation = z.infer<typeof Attenuation>
export type AttenuationSettings = Required<Attenuation>

/**
 * The usual attenuation defaults, turned from centimetres into metres. The capsule, box and cone
 * would read the one default shape extent (400, 0, 0) as a radius; given a zero there, a capsule
 * would be a segment and a cone deaf off its axis, so they start from a size of their own.
 */
export const ATTENUATION_DEFAULTS: AttenuationSettings = {
  attenuate: true,
  spatialize: true,
  shape: 'sphere',
  radius: 4,
  halfHeight: 4,
  extent: [4, 4, 4],
  coneAngle: 30,
  coneFalloffAngle: 30,
  coneOffset: 0,
  falloffDistance: 36,
  curve: 'linear',
  dbAtMax: -60,
  falloffMode: 'continues',
  airAbsorption: false,
  lpfDistanceMin: 30,
  lpfDistanceMax: 60,
  lpfFrequencyAtMin: 20000,
  lpfFrequencyAtMax: 20000,
  occlusion: false,
  occlusionLowPass: 20000,
  occlusionVolume: 1,
  occlusionInterpolation: 0.1,
  reverbSend: true,
}

export function attenuationOf(given: Attenuation | undefined): AttenuationSettings {
  const settings = { ...ATTENUATION_DEFAULTS }
  for (const [key, value] of Object.entries(given ?? {}))
    if (value !== undefined) Object.assign(settings, { [key]: value })
  return settings
}

/** Which sound gives way when a group already plays its most, by age, distance or loudness. */
export const ConcurrencyRule = z.enum([
  'preventNew',
  'stopOldest',
  'stopFarthestThenPreventNew',
  'stopFarthestThenOldest',
  'stopQuietest',
])
export const CONCURRENCY_RULES = ConcurrencyRule.options
export type ConcurrencyRule = z.infer<typeof ConcurrencyRule>

/** A sound class's volume and how many of its sounds play at once. */
export const GroupSettings = z.object({
  volume: z.number().min(0).max(1).optional().describe('0 to 1; 1'),
  maxCount: z
    .number()
    .int()
    .min(1)
    .max(256)
    .optional()
    .describe(
      'Sounds of the group playing at once: Master 32 (the whole game), the others no limit',
    ),
  rule: ConcurrencyRule.optional().describe(
    'Which sound gives way past maxCount: stopFarthestThenOldest (the default), preventNew, stopOldest, stopFarthestThenPreventNew, stopQuietest',
  ),
})
export type GroupSettings = z.infer<typeof GroupSettings>

/** Project Settings › Audio: the sound classes, applied in play, in the editor and in the game. */
export const ProjectAudio = z.object({
  groups: z.partialRecord(MixGroup, GroupSettings).optional(),
})
export type ProjectAudio = z.infer<typeof ProjectAudio>

/** How many sounds the whole game plays at most at once. */
export const MASTER_MAX_COUNT = 32
export const DEFAULT_CONCURRENCY_RULE: ConcurrencyRule = 'stopFarthestThenOldest'

/** A group's settings, each absent field its default. */
export function groupSettingsOf(
  audio: ProjectAudio | undefined,
  group: MixGroup,
): { volume: number; maxCount: number | null; rule: ConcurrencyRule } {
  const own = audio?.groups?.[group]
  return {
    volume: own?.volume ?? 1,
    maxCount: own?.maxCount ?? (group === 'master' ? MASTER_MAX_COUNT : null),
    rule: own?.rule ?? DEFAULT_CONCURRENCY_RULE,
  }
}

/** The reverb of a volume: the fields a generated room keeps, and whether and how loud it plays. */
export const Reverb = z.object({
  apply: z.boolean().optional().describe('Apply Reverb: true'),
  volume: z.number().min(0).max(1).optional().describe('How loud the reverb is, 0 to 1; 0.5'),
  fadeTime: z
    .number()
    .min(0)
    .optional()
    .describe('Seconds the reverb takes to come in or go out as the listener crosses; 2'),
  decayTime: z
    .number()
    .min(0.1)
    .max(20)
    .optional()
    .describe('Seconds the tail takes to fall by 60 dB; 1.49'),
  decayHFRatio: z
    .number()
    .min(0.1)
    .max(2)
    .optional()
    .describe('How long the trebles last against the bass: below 1, a soft room; 0.83'),
  density: z.number().min(0).max(1).optional().describe('How thick the tail is, 0 to 1; 1'),
  diffusion: z.number().min(0).max(1).optional().describe('How smooth the tail is, 0 to 1; 1'),
  gain: z.number().min(0).max(1).optional().describe('Level of the room, 0 to 1; 0.32'),
  lateDelay: z
    .number()
    .min(0)
    .max(0.1)
    .optional()
    .describe('Seconds before the tail starts; 0.011'),
})
export type Reverb = z.infer<typeof Reverb>

export const REVERB_DEFAULTS: Required<Reverb> = {
  apply: true,
  volume: 0.5,
  fadeTime: 2,
  decayTime: 1.49,
  decayHFRatio: 0.83,
  density: 1,
  diffusion: 1,
  gain: 0.32,
  lateDelay: 0.011,
}

/** How a volume sounds to who is on the other side of its walls. */
export const AmbientZone = z.object({
  exteriorVolume: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Inside: volume of the sounds outside; 1'),
  exteriorTime: z.number().min(0).optional().describe('Seconds to reach it; 0.5'),
  exteriorLPF: Hertz.optional().describe('Inside: cutoff in Hz on the sounds outside; 20000'),
  exteriorLPFTime: z.number().min(0).optional().describe('Seconds to reach it; 0.5'),
  interiorVolume: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Outside: volume of the sounds inside; 1'),
  interiorTime: z.number().min(0).optional().describe('Seconds to reach it; 0.5'),
  interiorLPF: Hertz.optional().describe('Outside: cutoff in Hz on the sounds inside; 20000'),
  interiorLPFTime: z.number().min(0).optional().describe('Seconds to reach it; 0.5'),
})
export type AmbientZone = z.infer<typeof AmbientZone>

export const AMBIENT_ZONE_DEFAULTS: Required<AmbientZone> = {
  exteriorVolume: 1,
  exteriorTime: 0.5,
  exteriorLPF: 20000,
  exteriorLPFTime: 0.5,
  interiorVolume: 1,
  interiorTime: 0.5,
  interiorLPF: 20000,
  interiorLPFTime: 0.5,
}

/** Bounds a sound's own volume and pitch multipliers are clamped to. */
export const VOLUME_RANGE = { min: 0, max: 4 }
export const PITCH_RANGE = { min: 0.125, max: 4 }
