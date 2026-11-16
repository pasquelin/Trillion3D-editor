import { COMMAND_REGISTRY, type CommandDescriptor } from '@shared/domain/command'
import { foldForSearch } from '@shared/text'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { BRIDGE_FIELDS } from '@/features/compile/options'
import { ACTION_REGISTRY, SETTING_REGISTRY, type SettingAction } from './registry'
import { fieldSearchText } from './fieldSearch'
import { fieldWords } from './fieldWords'
import { shownFields } from './gates/gateContext'
import { ALL_SECTIONS, familySection, sectionModuleOff, type SettingsSectionId } from './sections'
import { isShown, type SettingDescriptor } from './settingDescriptor'
import type { FieldSource } from './SettingSchemaList'

/**
 * What the search box can find — AI Desktop Studio's `settingsSearch`, over every page the
 * editor's window has: the described settings, the action lines, the commands, the engine's and
 * the compiler's fields, and the quality's lines, which link to their page.
 */
export type SearchHit =
  | { kind: 'setting'; section: SettingsSectionId; descriptor: SettingDescriptor }
  | { kind: 'action'; section: SettingsSectionId; action: SettingAction }
  | { kind: 'command'; section: SettingsSectionId; command: CommandDescriptor }
  /** The fields of one run that matched. */
  | ({ kind: 'fields' } & FieldRun)
  /** A line drawn by its page alone: shown with its words, and a way to that page. */
  | { kind: 'line'; section: SettingsSectionId; titleKey: string; helpKey: string }

/**
 * The hits the window lists: a setting where it is shown (`isShown`), no family of a module the
 * project switched off, and nothing of a page of one (`sectionModuleOff`), as its column lists
 * none of them.
 */
export const shownHits = (
  hits: readonly SearchHit[],
  hasProject: boolean,
  modules: ProjectModules,
  schema: Pick<EngineSchema, 'families'> | null,
): SearchHit[] =>
  hits.filter(
    hit =>
      (hit.kind !== 'setting' || isShown(hit.descriptor, hasProject, modules)) &&
      (hit.kind !== 'fields' || moduleOn(modules, hit.module)) &&
      sectionModuleOff(hit.section, modules, schema) === undefined,
  )

/** One run of schema fields — a family, the world, the physics, the compiler — and its screen. */
export type FieldRun = {
  id: string
  /** Where its fields' words live in the bundle: see `fieldWords`. */
  scope: string
  source: FieldSource
  section: SettingsSectionId
  /** The module through which alone a family acts (the schema's `module`): hidden while off. */
  module?: string
  fields: Record<string, FieldSchema>
}

type Translate = (key: string) => string
type Translator = Parameters<typeof fieldSearchText>[0]

type IndexedRun = { kind: 'fields' } & Omit<FieldRun, 'fields'> & {
    /** Each field with its words folded once: the schema holds some 1 800 of them. */
    folded: [name: string, schema: FieldSchema, text: string][]
  }

const compilerRuns = new WeakMap<EngineSchema, Record<string, FieldSchema>>()

/**
 * The scene's own business: its HLOD and its grids are set in Details of the scene, and a model's
 * in its compile settings. A third place, here, as JSON typed by hand, only lost people.
 */
const SCENE_FIELDS = ['hlod', 'partitionGrid', 'partitionGrids', 'partitionScheme']

/** The compiler's fields the window offers: one object per schema, as `shownFields` keeps them. */
function compilerFields(schema: EngineSchema): Record<string, FieldSchema> {
  return cachedOn(compilerRuns, schema, () =>
    Object.fromEntries(
      Object.entries(schema.compiler.properties).filter(
        ([name]) => !BRIDGE_FIELDS.includes(name) && !SCENE_FIELDS.includes(name),
      ),
    ),
  )
}

/** Every run of fields the window draws, so its screens and its search list the same ones. */
export function schemaRuns(schema: EngineSchema): readonly FieldRun[] {
  return [
    ...schema.families.map((family): FieldRun => ({
      id: family.name,
      scope: `families.${family.name}`,
      source: 'settings',
      section: familySection(family.group),
      ...(family.module !== undefined && { module: family.module }),
      fields: shownFields('settings', family.fields),
    })),
    {
      id: 'world',
      scope: 'world',
      source: 'settings',
      section: 'world',
      fields: shownFields('settings', schema.world),
    },
    {
      id: 'physics',
      scope: 'objects.physicsWorld',
      source: 'physics',
      section: 'physics',
      fields: shownFields('physics', schema.objects.physicsWorld),
    },
    {
      id: 'compiler',
      scope: 'compiler',
      source: 'compiler',
      section: 'compiler',
      fields: shownFields('compiler', compilerFields(schema)),
    },
  ]
}

/** The schema's fields with their words folded once, for a search on every keystroke. */
export function indexFields(schema: EngineSchema | null, t: Translator): readonly IndexedRun[] {
  if (!schema) return []
  return schemaRuns(schema).map(({ fields, ...run }): IndexedRun => {
    const words = fieldWords(run.scope)
    return {
      kind: 'fields',
      ...run,
      folded: Object.entries(fields).map(([name, field]) => [
        name,
        field,
        fieldSearchText(t, name, field, words),
      ]),
    }
  })
}

/**
 * Searched over what is on screen — title and description — rather than over paths and ids,
 * which the reader never sees; accents and case folded away, so « deplacer » finds « Déplacer ».
 */
export function matchSettings(
  query: string,
  translate: Translate,
  fields: readonly IndexedRun[],
  qualityGroups: readonly string[],
): readonly SearchHit[] {
  const needle = foldForSearch(query.trim())
  if (needle === '') return []

  const matches = (...keys: string[]): boolean =>
    foldForSearch(keys.map(translate).join(' ')).includes(needle)

  const quality = [
    { titleKey: 'settings.qualityPreset.title', helpKey: 'settings.qualityPreset.help' },
    ...qualityGroups.map(group => ({
      titleKey: `quality.group_${group}`,
      helpKey: `quality.group_${group}Hint`,
    })),
  ]

  return [
    ...SETTING_REGISTRY.filter(entry => matches(entry.titleKey, entry.helpKey)).map(
      (descriptor): SearchHit => ({ kind: 'setting', section: descriptor.section, descriptor }),
    ),
    ...ACTION_REGISTRY.filter(entry => matches(entry.titleKey, entry.helpKey)).map(
      (action): SearchHit => ({ kind: 'action', section: action.section, action }),
    ),
    ...quality
      .filter(line => matches(line.titleKey, line.helpKey))
      .map((line): SearchHit => ({ kind: 'line', section: 'quality', ...line })),
    ...fields.flatMap(({ folded, ...run }): SearchHit[] => {
      const found = folded.filter(([, , text]) => text.includes(needle))
      return found.length === 0
        ? []
        : [{ ...run, fields: Object.fromEntries(found.map(([name, field]) => [name, field])) }]
    }),
    // Commands all belong to the shortcuts screen, whatever surface they act on: that is where
    // one goes to do anything about them.
    ...COMMAND_REGISTRY.filter(entry => matches(entry.titleKey, entry.helpKey)).map(
      (command): SearchHit => ({ kind: 'command', section: 'shortcuts', command }),
    ),
  ]
}

/** What a hit points at, whichever registry it came from. */
export function hitId(hit: SearchHit): string {
  switch (hit.kind) {
    case 'setting':
      return hit.descriptor.path
    case 'action':
      return hit.action.id
    case 'command':
      return hit.command.id
    case 'fields':
      return `${hit.source}.${hit.id}`
    case 'line':
      return hit.titleKey
  }
}

/** The sections a result set touches, in the order the column lists them. */
export function sectionsOf(hits: readonly SearchHit[]): readonly SettingsSectionId[] {
  const found = new Set(hits.map(hit => hit.section))
  return ALL_SECTIONS.filter(section => found.has(section.id)).map(section => section.id)
}
