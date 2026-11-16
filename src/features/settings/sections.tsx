import type { FC } from 'react'
import type { EngineSchema } from '@/engine/engineSchema'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { QUALITY_WORDS } from '@/features/quality/qualityWords'
import { AccountSettings } from './AccountSettings/AccountSettings'
import { EngineFamilies } from './Engine/EngineFamilies'
import { QualitySettings } from './Engine/QualitySettings'
import { SchemaRun } from './Engine/SchemaRun'
import { InputSettings } from './InputSettings'
import { McpSettings } from './McpSettings'
import { NavigationGestures } from './NavigationGestures'
import { ShortcutsSettings } from './ShortcutsSettings/ShortcutsSettings'

import type { Scope } from './scope'

export type { Scope }

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  /** The API keys of the generation clouds, kept in this browser. */
  | 'account'
  | 'project'
  | 'quality'
  | 'rendering'
  /** A quality group of the engine's schema, or `sky` for the family it leaves without one. */
  | `rendering.${string}`
  | 'world'
  | 'physics'
  /** Project Settings › Audio: the sound classes and their concurrency. */
  | 'audio'
  | 'debug'
  | 'compiler'
  | 'three'
  | 'input'
  | 'shortcuts'
  | 'mcp'

export type SettingsSection = {
  id: SettingsSectionId
  labelKey: string
  /** Absent on a sub-section, whose parent's description already says what the screen is for. */
  descriptionKey?: string
  /** What no descriptor can express: a schema's fields, a capture of keys, a resolved status. */
  Content?: FC<{ scope: Scope }>
  /** Engine settings, written at the project or the level: the window offers the two. */
  scoped?: true
  /** Kept in the project: nothing to show without one open. */
  needsProject?: true
  /**
   * The engine module it sets (`projectModules.ts`): not listed while the project switches it off,
   * and shown, asked for by name, as a page that says so and opens the Modules window.
   */
  module?: string
  children: readonly SettingsSection[]
}

export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = 'general'

/**
 * The engine's rendering families, one screen per quality group — the groups the quality panel
 * names — and the sky's, which the schema leaves outside them. Two levels, as ADS's column has.
 * A screen whose every family acts through one module is that module's (`sectionModule`).
 */
const RENDERING_GROUPS: readonly SettingsSection[] = [...QUALITY_WORDS.groups, 'sky'].map(
  (group): SettingsSection => ({
    id: `rendering.${group}`,
    labelKey: `settings.groups.${group}`,
    Content: ({ scope }) => <EngineFamilies group={group} scope={scope} />,
    scoped: true,
    needsProject: true,
    children: [],
  }),
)

/**
 * The settings tree — AI Desktop Studio's sections where the editor has them (Général, Apparence,
 * Clés API, Périphériques, Raccourcis, Point d'entrée), in its order, and the editor's own between
 * Appearance and the workspace ones: the project, the engine and its compiler.
 */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: 'general',
    labelKey: 'settings.general',
    descriptionKey: 'settings.generalDescription',
    children: [],
  },
  {
    id: 'appearance',
    labelKey: 'settings.appearance',
    descriptionKey: 'settings.appearanceDescription',
    children: [],
  },
  {
    // At the root, where AI Desktop Studio's « Modèles d'IA » opens: the editor has no screen choosing which
    // AI serves each operation yet, and a parent with nothing behind it is worse than none.
    id: 'account',
    labelKey: 'settings.account',
    descriptionKey: 'settings.accountDescription',
    Content: AccountSettings,
    children: [],
  },
  {
    id: 'project',
    labelKey: 'settings.project',
    descriptionKey: 'settings.projectDescription',
    needsProject: true,
    children: [],
  },
  {
    id: 'quality',
    labelKey: 'settings.quality',
    descriptionKey: 'settings.qualityDescription',
    Content: QualitySettings,
    scoped: true,
    needsProject: true,
    children: [],
  },
  {
    id: 'rendering',
    labelKey: 'settings.rendering',
    descriptionKey: 'settings.renderingDescription',
    needsProject: true,
    children: RENDERING_GROUPS,
  },
  {
    id: 'world',
    labelKey: 'settings.world',
    descriptionKey: 'settings.worldDescription',
    Content: ({ scope }) => <SchemaRun section="world" scope={scope} />,
    scoped: true,
    needsProject: true,
    children: [],
  },
  {
    id: 'physics',
    labelKey: 'settings.physics',
    descriptionKey: 'settings.physicsDescription',
    Content: ({ scope }) => <SchemaRun section="physics" scope={scope} />,
    scoped: true,
    needsProject: true,
    module: 'physics',
    children: [],
  },
  {
    id: 'audio',
    labelKey: 'settings.audio',
    descriptionKey: 'settings.audioDescription',
    needsProject: true,
    module: 'audio',
    children: [],
  },
  {
    id: 'debug',
    labelKey: 'settings.debug',
    descriptionKey: 'settings.debugDescription',
    children: [],
  },
  {
    id: 'compiler',
    labelKey: 'settings.compiler',
    descriptionKey: 'settings.compilerDescription',
    // Kept in the project alone: the level has no say in how models are compiled.
    Content: () => <SchemaRun section="compiler" scope="project" />,
    needsProject: true,
    children: [],
  },
  {
    id: 'three',
    labelKey: 'settings.three',
    descriptionKey: 'settings.threeDescription',
    Content: NavigationGestures,
    children: [],
  },
  {
    id: 'input',
    labelKey: 'settings.input',
    descriptionKey: 'settings.inputDescription',
    Content: InputSettings,
    children: [],
  },
  {
    id: 'shortcuts',
    labelKey: 'settings.shortcuts',
    descriptionKey: 'settings.shortcutsDescription',
    Content: ShortcutsSettings,
    children: [],
  },
  {
    id: 'mcp',
    labelKey: 'settings.mcp',
    descriptionKey: 'help.mcp.intro',
    Content: McpSettings,
    children: [],
  },
]

/** Every section, parents before their children: the column's order, which results follow. */
export const ALL_SECTIONS: readonly SettingsSection[] = SETTINGS_SECTIONS.flatMap(section => [
  section,
  ...section.children,
])

export function findSection(id: string): SettingsSection | null {
  return ALL_SECTIONS.find(section => section.id === id) ?? null
}

/**
 * The module a row of the section `section` sets: its own (`own`: a setting's, a family's), else
 * its page's. Switched off, a value of it staged leaves the draft (`StagedSetting.module`).
 */
export const rowModule = (own: string | undefined, section: string): string | undefined =>
  own ?? findSection(section)?.module

/** What the sections read of the engine's schema: its families, by screen and module. */
type SchemaFamilies = Pick<EngineSchema, 'families'> | null

/**
 * The module the section `id` sets: its own (`module`), else — a rendering screen — the one module
 * every family it shows acts through, as the engine's schema names it (`families[].module`): none
 * while the schema is not read.
 */
function sectionModule(id: string, schema: SchemaFamilies): string | undefined {
  const own = findSection(id)?.module
  if (own !== undefined || !schema) return own
  const owners = new Set(
    schema.families.filter(family => familySection(family.group) === id).map(one => one.module),
  )
  return owners.size === 1 ? [...owners][0] : undefined
}

/**
 * The tree the column lists: the sections, and their sub-sections, of no module the project
 * switched off (`modules`).
 */
export function shownSections(
  modules: ProjectModules,
  schema: SchemaFamilies,
): readonly SettingsSection[] {
  const on = (section: SettingsSection) => moduleOn(modules, sectionModule(section.id, schema))
  return SETTINGS_SECTIONS.flatMap(section =>
    on(section) ? [{ ...section, children: section.children.filter(on) }] : [],
  )
}

/** The module the section `id` sets that the project switched off; undefined while it is on. */
export function sectionModuleOff(
  id: string,
  modules: ProjectModules,
  schema: SchemaFamilies,
): string | undefined {
  const module = sectionModule(id, schema)
  return moduleOn(modules, module) ? undefined : module
}

/** The section a family of the engine's schema is shown in. */
export const familySection = (group: string | null | undefined): SettingsSectionId =>
  RENDERING_GROUPS.find(section => section.id === `rendering.${group}`)?.id ?? 'rendering.sky'
