import type { SettingValue } from '@shared/domain/settingsPath'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import type { DraftTarget } from '@/stores/settingsDraft'
import type { SettingsSectionId } from './sections'

/**
 * AI Desktop Studio's `settingDescriptor.ts`, as the editor needs it. How a setting is edited
 * follows from its kind alone: no screen decides for itself what a number looks like.
 */
type SettingKind = 'boolean' | 'choice' | 'color' | 'number' | 'slider' | 'text'

export type SettingOption = {
  value: SettingValue
  labelKey?: string
  /**
   * A literal label, for an option whose text is the same in every bundle — a language names
   * itself in its own language — or one already translated where the list is built at run time.
   */
  label?: string
}

/** The one place an option's two ways of being named are reconciled. */
export function optionLabel(option: SettingOption, translate: (key: string) => string): string {
  return option.label ?? (option.labelKey ? translate(option.labelKey) : String(option.value))
}

/**
 * Where a setting lives — the part ADS never needs, its settings being one replicated object. The
 * editor keeps them in several stores, so each descriptor says how its value is read in React,
 * what it ships with, and where Apply writes it.
 */
export type SettingSource = {
  /** The stored value, selected down to the leaf. A hook: rows call it on every render. */
  useStored: () => SettingValue | undefined
  /** What ↺ puts back. Unset (`undefined`) is a value of its own, as ADS's unset accent. */
  fallback: SettingValue | undefined
  /** No factory value to go back to — a project's name — so no ↺, and an emptied text stays empty. */
  noDefault?: true
  /** The action Apply runs, and `editor.setSetting` too when an agent names this line. */
  target: DraftTarget
  /**
   * What `editor.setSetting` writes for a line no other action holds (the appearance, the
   * language), `target` then naming `editor.setSetting` itself. Unset is the fallback put back.
   */
  write?: (value: SettingValue | undefined) => unknown
}

export type SettingDescriptor = {
  /** What the buffer and a script name it by: `appearance.theme`, `three.flySpeed`. */
  path: string
  kind: SettingKind
  section: SettingsSectionId
  titleKey: string
  /** Never optional: a setting whose effect cannot be stated in a sentence is one nobody can use. */
  helpKey: string
  min?: number
  max?: number
  step?: number
  options?: readonly SettingOption[]
  /** Options known only at run time — the levels of the project, the engine's views. A hook. */
  useOptions?: () => readonly SettingOption[]
  placeholderKey?: string
  /** Drawn only where it means something: with a project open. */
  shownWhen?: 'project'
  /**
   * The engine module it sets (`projectModules.ts`): not drawn, nor found, while the project
   * switches it off — the statistics overlay's switch is the stats module's.
   */
  module?: string
  source: SettingSource
}

/**
 * Whether a line means something here and now — the one rule `shownWhen` is read through —: with a
 * project open where it asks one, and its module left on.
 */
export function isShown(
  descriptor: SettingDescriptor,
  hasProject: boolean,
  modules: ProjectModules,
): boolean {
  return (descriptor.shownWhen !== 'project' || hasProject) && moduleOn(modules, descriptor.module)
}
