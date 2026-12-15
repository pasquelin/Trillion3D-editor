import type { TFunction } from 'i18next'
import type { EngineSchema } from '@/engine/engineSchema'
import { fieldChannel, fieldChoice, fieldLabel, fieldWords } from '@/features/settings/fieldWords'
import { formatList } from '@/helpers/format'
import { i18n } from '@/i18n/i18n'
import { SKY_PARTS, type SkyPartName } from '@/model/level'

/**
 * What a greyed row of Details waits on, as the rule tables state it: the row depends on something
 * the person can turn on, so it stays in sight, takes no change, and its tooltip says what to do
 * first. A row that means nothing for this thing at all is not greyed but left out, by the table.
 */

/** An option a row waits on, by where its name is read. */
export type NeededName =
  /** A row of an engine form; `index`: one number of its list; `part`: another part of the sky's. */
  | { field: string; scope: string; index?: number; part?: SkyPartName }
  /** An engine setting, named with where the Settings window keeps it. */
  | { setting: string }
  /** A row the studio draws itself: the key of its label. */
  | { key: string }

/** What only a sentence of its own can say, under `details.needs.say`. */
const SAID = [
  // `materialBlending.ts`, `surface.ts`: what the engine draws in its transparent pass.
  'seeThrough',
  'opaqueSurface',
  // `pageWgsl.ts:184`: an alpha of 1 is never cut.
  'colorImage',
  // `placement/hidden.ts`: only for what is hidden, by itself or by a parent.
  'hiddenActor',
  // `undersideObjects.ts`: an object clears the blades of grass under it, and nothing else.
  'bladesGrass',
  // `bladesFrame.ts`, `sowVariety`: an object's Auto is read by the blades that clear under objects.
  'bladesClearUnder',
  'lightPattern',
  // `light.d.ts`: a profile's brightness reads an IES file, which the lamp wears or does not.
  'iesProfile',
  // `shadeWgsl.ts`: black gives off nothing at any intensity.
  'emissiveColor',
  'subsurfaceColor',
  // Rows of the studio's own material section, named by key (`propertyFields.ts`).
  'transmissionFirst',
  'clearcoatFirst',
  'sheenFirst',
  'noVarnishNorGlass',
  // A material file's: `materialSurfaceFields.ts`, `MaterialDetails.tsx`.
  'blendMode',
  'maskedBlend',
  // A joint's: `propertyFields.ts`, `constraintFields`.
  'springFirst',
  // The scene's background colour: `SceneDetails.tsx`.
  'airCoversColor',
  'pictureCoversColor',
  // A material node's: `materialNodeProps.ts`.
  'wired',
  'wirePosition',
] as const

type SaidNeed = (typeof SAID)[number]

export type Need =
  /** Parts of the sky, any one of which would do. */
  | { parts: readonly SkyPartName[] }
  /** Any one of `names` turned on, off, changed, or brought back to 0. */
  | { turn: 'on' | 'off' | 'change' | 'zero'; names: readonly NeededName[] }
  /** Any one of `names` taken past a number. */
  | { turn: 'raise' | 'lower'; names: readonly NeededName[]; past: number }
  /** One option put on a given choice. */
  | { turn: 'set'; names: readonly [NeededName]; to: unknown }
  /** One option taken away from the choice it holds. */
  | { turn: 'away'; names: readonly [NeededName]; from: unknown }
  | { say: SaidNeed }
  /** A sentence only a face can say: the full key of its own, which no call spells whole. */
  | { own: string }

/** The option to turn on first, named by the key of its label. */
export const needOn = (key: string): Need => ({ turn: 'on', names: [{ key }] })

/** The option to turn off first, named by the key of its label. */
export const needOff = (key: string): Need => ({ turn: 'off', names: [{ key }] })

/** The option to give a value first, named by the key of its label. */
export const needChange = (key: string): Need => ({ turn: 'change', names: [{ key }] })

/** The schema, where a need may name an engine setting: the rows of a material node never do. */
type Schema = EngineSchema | null

const familyOf = (schema: Schema, setting: string) =>
  schema?.families.find(one => setting in one.fields)

const engineWords = (schema: Schema, setting: string) => {
  const family = familyOf(schema, setting)
  return fieldWords(family ? `families.${family.name}` : 'world')
}

function nameOf(t: TFunction, schema: Schema, name: NeededName): string {
  if ('key' in name) return t('details.needs.named', { name: t(name.key) })
  if ('setting' in name) {
    const family = familyOf(schema, name.setting)
    return t('details.needs.namedSetting', {
      name: fieldLabel(t, name.setting, engineWords(schema, name.setting)),
      place: family
        ? t(`settings.families.${family.name}`, { defaultValue: family.name })
        : t('settings.world'),
    })
  }
  const words = fieldWords(name.scope)
  const channel = name.index === undefined ? '' : fieldChannel(t, name.field, name.index, words)
  const label = channel || fieldLabel(t, name.field, words)
  return name.part
    ? t('details.needs.namedPart', {
        name: label,
        place: t(`details.settings.skyParts.${name.part}`),
      })
    : t('details.needs.named', { name: label })
}

const choiceOf = (t: TFunction, schema: Schema, name: NeededName, value: unknown) => {
  // The choice of a row the studio draws itself is the key of its wording.
  if ('key' in name) return t(String(value))
  if ('setting' in name)
    return fieldChoice(t, name.setting, value, engineWords(schema, name.setting))
  return fieldChoice(t, name.field, value, fieldWords(name.scope))
}

/**
 * The sentence for the tooltip of a row that waits. `inScene`: the row is on the page that switches
 * the sky's parts, where saying so is enough.
 */
export function needSentence(t: TFunction, need: Need, schema: Schema, inScene = false): string {
  if ('own' in need) return t(need.own)
  if ('say' in need) return t(`details.needs.say.${need.say}`)
  if ('parts' in need) {
    const parts = need.parts.map(part => t(`details.needs.partNames.${part}`))
    return t(inScene ? 'details.needs.partsHere' : 'details.needs.parts', {
      parts: formatList(parts, i18n.language, 'disjunction'),
    })
  }
  const named = need.names.map(name => nameOf(t, schema, name))
  const names = formatList(named, i18n.language, 'disjunction')
  const [first] = need.names
  if (need.turn === 'set' && first)
    return t('details.needs.set', { names, to: choiceOf(t, schema, first, need.to) })
  if (need.turn === 'away' && first)
    return t('details.needs.away', { names, from: choiceOf(t, schema, first, need.from) })
  if (need.turn === 'raise' || need.turn === 'lower')
    return t(`details.needs.${need.turn}`, { names, past: need.past })
  return t(`details.needs.${need.turn}`, { names })
}

/** The keys these sentences are read under, which no call spells whole. */
export const NEED_KEYS: readonly string[] = [
  ...['on', 'off', 'change', 'zero', 'raise', 'lower'].map(turn => `details.needs.${turn}`),
  ...SAID.map(said => `details.needs.say.${said}`),
  ...SKY_PARTS.map(part => `details.needs.partNames.${part}`),
]
