import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CUSTOM_DOLLIES,
  CUSTOM_LEFT_DRAGS,
  CUSTOM_ORBITS,
  CUSTOM_PANS,
  DEFAULT_CUSTOM,
  FLY_MODES,
  NAVIGATION_PRESETS,
  type CustomNavigation,
} from '@shared/domain/navigationPreset'
import { DENSITIES, FONT_SCALE, GIZMO_SIZE, SURFACE_OFFSET, THEMES } from '@shared/domain/settings'
import { messageOf } from '@shared/guards'
import { defaultAt, partialFor, valueAt, type SettingPath } from '@shared/domain/settingsPath'
import { LANGUAGE_PREFERENCES, LANGUAGES } from '@shared/i18n/languages'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLanguagePreference } from '@/hooks/useLanguagePreference'
import { i18n, setLanguagePreference } from '@/i18n/i18n'
import { setBridgeWanted } from '@/mcp/bridgeClient'
import { useSettings } from '@/stores/appearance'
import {
  BOOST_FACTOR,
  DEFAULT_OPTIONS,
  DEFAULT_PRESET,
  FLY_SPEED,
  useBindings,
  type NavigationOptions,
} from '@/stores/bindings'
import { useEditorStore, writeLog } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { basename } from '@/vfs/types'
import { splitName } from '@/features/content/fileOps'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { CONCURRENCY_RULES, groupSettingsOf, MIX_GROUPS, type MixGroup } from '@/model/sound'
import { mcpCommand, mcpConfig } from './mcpConnection'
import type { SettingDescriptor, SettingOption, SettingSource } from './settingDescriptor'
import type { SettingsSectionId } from './sections'

/**
 * The editor's settings, described once — AI Desktop Studio's `settingsRegistry`, for what the
 * editor has: no screen writes a control by hand, so two settings of the same kind cannot end up
 * behaving differently. What a schema already describes (the engine's families, the compiler) and
 * the quality, whose words belong to the quality panel, are drawn from there instead.
 */

/** A line no other action holds, which `editor.setSetting` writes itself. */
function ownLine(
  path: string,
  write: NonNullable<SettingSource['write']>,
): Pick<SettingSource, 'target' | 'write'> {
  return { target: { action: 'editor.setSetting', input: { path }, field: ['value'] }, write }
}

/** A leaf of `useSettings`, ADS's settings, as a row reads it. */
function storedIn(path: SettingPath): Pick<SettingSource, 'useStored' | 'fallback'> {
  return {
    useStored: () => useSettings(state => valueAt(state.settings, path)),
    fallback: defaultAt(path),
  }
}

/** A leaf of `useSettings` that no other action writes. */
function inSettings(path: SettingPath): SettingSource {
  return {
    ...storedIn(path),
    ...ownLine(path, value => useSettings.getState().write(partialFor(path, value))),
  }
}

/** The viewport navigation, written through the action an agent uses for it. */
function navigation<K extends keyof NavigationOptions>(option: K): SettingSource {
  return {
    useStored: () => useBindings(state => state[option]),
    fallback: DEFAULT_OPTIONS[option],
    target: { action: 'editor.setNavigation', input: {}, field: [option] },
  }
}

function customNavigation<K extends keyof CustomNavigation>(part: K): SettingSource {
  return {
    useStored: () => useBindings(state => state.custom[part]),
    fallback: DEFAULT_CUSTOM[part],
    target: { action: 'editor.setNavigation', input: {}, field: ['custom', part] },
  }
}

const isLanguagePreference = (value: unknown) => LANGUAGE_PREFERENCES.find(one => one === value)

/** The scene files of the open project, by path, named as the Content Browser names them. */
function useProjectLevels(): readonly SettingOption[] {
  const paths = useProjectAssets('level')
  return useMemo(
    () =>
      paths.map(path => ({
        value: path,
        label: splitName(basename(path))[0],
      })),
    [paths],
  )
}

/** The engine's diagnostic views this GPU can draw, in the viewport's own words. */
function useDiagnosticViews(): readonly SettingOption[] {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  return useMemo(
    () =>
      (schema?.diagnostics ?? [])
        .filter(view => view.available)
        .map(view => ({
          value: view.mode,
          label: `${t(`engineViews.groups.${view.group}`, { defaultValue: view.group })} · ${t(
            `engineViews.modes.${view.mode}.label`,
            { defaultValue: view.mode },
          )}`,
        })),
    [schema, t],
  )
}

/** A sound class's count read as a choice: 0 stands for « no limit », a class's default. */
const NO_LIMIT = 0

/** The counts a sound class may be held to; Master, the whole game's channels, always has one. */
const COUNTS = [1, 2, 4, 8, 16, 32, 64, 128]

export const SETTING_REGISTRY: readonly SettingDescriptor[] = [
  {
    path: 'general.language',
    kind: 'choice',
    section: 'general',
    titleKey: 'settings.language.title',
    helpKey: 'settings.language.help',
    // A language names itself in its own language, so those labels are not translated — only
    // `system` is.
    options: [
      { value: 'system', labelKey: 'settings.language.system' },
      ...LANGUAGES.map(language => ({ value: language.code, label: language.name })),
    ],
    source: {
      useStored: useLanguagePreference,
      fallback: 'system',
      ...ownLine('general.language', value => {
        const chosen = isLanguagePreference(value)
        if (chosen) setLanguagePreference(chosen)
      }),
    },
  },
  {
    path: 'general.autosave',
    kind: 'boolean',
    section: 'general',
    titleKey: 'settings.autosave.title',
    helpKey: 'settings.autosave.help',
    // Kept in the project (`.project.json`, `editor.autosaveSeconds`), so only with one open.
    shownWhen: 'project',
    source: {
      useStored: () => useProjectStore(state => (state.project?.editor?.autosaveSeconds ?? 0) > 0),
      fallback: false,
      target: {
        action: 'project.update',
        input: {},
        field: ['editor', 'autosaveSeconds'],
        // ADS's period: thirty seconds.
        encode: value => (value === true ? 30 : 0),
      },
    },
  },
  {
    path: 'appearance.theme',
    kind: 'choice',
    section: 'appearance',
    titleKey: 'settings.theme.title',
    helpKey: 'settings.theme.help',
    options: THEMES.map(theme => ({ value: theme, labelKey: `settings.theme.${theme}` })),
    source: inSettings('appearance.theme'),
  },
  {
    path: 'appearance.density',
    kind: 'choice',
    section: 'appearance',
    titleKey: 'settings.density.title',
    helpKey: 'settings.density.help',
    options: DENSITIES.map(density => ({
      value: density,
      labelKey: `settings.density.${density}`,
    })),
    source: inSettings('appearance.density'),
  },
  {
    path: 'appearance.accent',
    kind: 'color',
    section: 'appearance',
    titleKey: 'settings.accent.title',
    helpKey: 'settings.accent.help',
    source: inSettings('appearance.accent'),
  },
  {
    path: 'appearance.fontScale',
    kind: 'slider',
    section: 'appearance',
    titleKey: 'settings.fontScale.title',
    helpKey: 'settings.fontScale.help',
    ...FONT_SCALE,
    source: inSettings('appearance.fontScale'),
  },
  {
    path: 'appearance.reduceMotion',
    kind: 'boolean',
    section: 'appearance',
    titleKey: 'settings.reduceMotion.title',
    helpKey: 'settings.reduceMotion.help',
    source: inSettings('appearance.reduceMotion'),
  },
  {
    path: 'project.name',
    kind: 'text',
    section: 'project',
    titleKey: 'settings.projectName.title',
    helpKey: 'settings.projectName.help',
    source: {
      useStored: () => useProjectStore(state => state.project?.name),
      fallback: undefined,
      noDefault: true,
      target: { action: 'project.update', input: {}, field: ['name'] },
    },
  },
  {
    path: 'project.description',
    kind: 'text',
    section: 'project',
    titleKey: 'settings.projectSummary.title',
    helpKey: 'settings.projectSummary.help',
    source: {
      useStored: () => useProjectStore(state => state.project?.description),
      fallback: undefined,
      noDefault: true,
      target: { action: 'project.update', input: {}, field: ['description'] },
    },
  },
  {
    path: 'project.startLevel',
    kind: 'choice',
    section: 'project',
    titleKey: 'settings.startLevel.title',
    helpKey: 'settings.startLevel.help',
    useOptions: useProjectLevels,
    source: {
      useStored: () => useProjectStore(state => state.project?.startLevel),
      fallback: undefined,
      noDefault: true,
      target: { action: 'project.update', input: {}, field: ['startLevel'] },
    },
  },
  {
    path: 'debug.stats',
    kind: 'boolean',
    section: 'debug',
    titleKey: 'settings.stats.title',
    helpKey: 'settings.stats.help',
    source: {
      useStored: () => useEditorStore(state => state.engineStats),
      fallback: false,
      target: { action: 'engine.debug', input: {}, field: ['stats'] },
    },
  },
  {
    path: 'debug.profiling',
    kind: 'boolean',
    section: 'debug',
    titleKey: 'settings.profiling.title',
    helpKey: 'settings.profiling.help',
    source: {
      useStored: () => useEditorStore(state => state.engineDebug),
      fallback: false,
      target: { action: 'engine.debug', input: {}, field: ['debug'] },
    },
  },
  {
    path: 'debug.diagnosticView',
    kind: 'choice',
    section: 'debug',
    titleKey: 'settings.diagnosticView.title',
    helpKey: 'settings.diagnosticView.help',
    useOptions: useDiagnosticViews,
    source: {
      useStored: () => useEditorStore(state => state.diagnosticView ?? 'beauty'),
      fallback: 'beauty',
      target: { action: 'engine.debug', input: {}, field: ['view'] },
    },
  },
  {
    path: 'three.navigationPreset',
    kind: 'choice',
    section: 'three',
    titleKey: 'settings.navigationPreset.title',
    helpKey: 'settings.navigationPreset.help',
    options: NAVIGATION_PRESETS.map(value => ({
      value,
      labelKey: `settings.navigationPreset.${value}`,
    })),
    source: {
      useStored: () => useBindings(state => state.preset),
      fallback: DEFAULT_PRESET,
      target: { action: 'editor.setNavigationPreset', input: {}, field: ['preset'] },
    },
  },
  {
    path: 'three.navigationCustomOrbit',
    kind: 'choice',
    section: 'three',
    titleKey: 'settings.navigationCustomOrbit.title',
    helpKey: 'settings.navigationCustomOrbit.help',
    options: CUSTOM_ORBITS.map(value => ({
      value,
      labelKey: `settings.navigationCustomOrbit.${value}`,
    })),
    source: customNavigation('orbit'),
  },
  {
    path: 'three.navigationCustomPan',
    kind: 'choice',
    section: 'three',
    titleKey: 'settings.navigationCustomPan.title',
    helpKey: 'settings.navigationCustomPan.help',
    options: CUSTOM_PANS.map(value => ({
      value,
      labelKey: `settings.navigationCustomPan.${value}`,
    })),
    source: customNavigation('pan'),
  },
  {
    path: 'three.navigationCustomDolly',
    kind: 'choice',
    section: 'three',
    titleKey: 'settings.navigationCustomDolly.title',
    helpKey: 'settings.navigationCustomDolly.help',
    options: CUSTOM_DOLLIES.map(value => ({
      value,
      labelKey: `settings.navigationCustomDolly.${value}`,
    })),
    source: customNavigation('dolly'),
  },
  {
    path: 'three.navigationCustomLeftDrag',
    kind: 'choice',
    section: 'three',
    titleKey: 'settings.navigationCustomLeftDrag.title',
    helpKey: 'settings.navigationCustomLeftDrag.help',
    options: CUSTOM_LEFT_DRAGS.map(value => ({
      value,
      labelKey: `settings.navigationCustomLeftDrag.${value}`,
    })),
    source: customNavigation('leftDrag'),
  },
  {
    path: 'three.navigationCustomFly',
    kind: 'choice',
    section: 'three',
    titleKey: 'settings.navigationCustomFly.title',
    helpKey: 'settings.navigationCustomFly.help',
    options: FLY_MODES.map(value => ({ value, labelKey: `settings.navigationCustomFly.${value}` })),
    source: customNavigation('fly'),
  },
  {
    path: 'three.orbitAroundSelection',
    kind: 'boolean',
    section: 'three',
    titleKey: 'settings.orbitAroundSelection.title',
    helpKey: 'settings.orbitAroundSelection.help',
    source: navigation('orbitAroundSelection'),
  },
  {
    path: 'three.orbitUnderCursor',
    kind: 'boolean',
    section: 'three',
    titleKey: 'settings.orbitUnderCursor.title',
    helpKey: 'settings.orbitUnderCursor.help',
    source: navigation('orbitUnderCursor'),
  },
  {
    path: 'three.flySpeed',
    kind: 'slider',
    section: 'three',
    titleKey: 'settings.flySpeed.title',
    helpKey: 'settings.flySpeed.help',
    min: FLY_SPEED.min,
    max: FLY_SPEED.max,
    step: FLY_SPEED.step,
    source: navigation('flySpeed'),
  },
  {
    path: 'three.boostFactor',
    kind: 'slider',
    section: 'three',
    titleKey: 'settings.boostFactor.title',
    helpKey: 'settings.boostFactor.help',
    min: BOOST_FACTOR.min,
    max: BOOST_FACTOR.max,
    step: BOOST_FACTOR.step,
    source: navigation('boostFactor'),
  },
  {
    path: 'three.gizmoSize',
    kind: 'slider',
    section: 'three',
    titleKey: 'settings.gizmoSize.title',
    helpKey: 'settings.gizmoSize.help',
    ...GIZMO_SIZE,
    // Kept in `useSettings` as ADS keeps it, and written through the action an agent uses.
    source: {
      ...storedIn('three.gizmoSize'),
      target: { action: 'viewport.setHandleSize', input: {}, field: ['size'] },
    },
  },
  // ADS's two surface snap preferences, beside the handles' size, written through the action.
  {
    path: 'three.snapSurfaceAlign',
    kind: 'boolean',
    section: 'three',
    titleKey: 'settings.snapSurfaceAlign.title',
    helpKey: 'settings.snapSurfaceAlign.help',
    source: {
      ...storedIn('three.snapSurfaceAlign'),
      target: { action: 'viewport.setSurfaceSnap', input: {}, field: ['align'] },
    },
  },
  {
    path: 'three.snapSurfaceOffset',
    kind: 'slider',
    section: 'three',
    titleKey: 'settings.snapSurfaceOffset.title',
    helpKey: 'settings.snapSurfaceOffset.help',
    ...SURFACE_OFFSET,
    source: {
      ...storedIn('three.snapSurfaceOffset'),
      target: { action: 'viewport.setSurfaceSnap', input: {}, field: ['offset'] },
    },
  },
  {
    // On the published site, the page looks for the visitor's bridge only once this is on. A
    // local page always looks, so the line is not drawn there.
    path: 'mcp.connect',
    kind: 'boolean',
    section: 'mcp',
    titleKey: 'help.mcp.connect',
    helpKey: 'help.mcp.connectHelp',
    shownWhen: 'published',
    source: {
      useStored: () => useEditorStore(state => state.bridge !== 'disabled'),
      fallback: false,
      ...ownLine('mcp.connect', value => setBridgeWanted(value === true)),
    },
  },
  ...MIX_GROUPS.flatMap(soundClassSettings),
]

/** A sound class of Project Settings › Audio, read from the project and written by its action. */
function soundClass(group: MixGroup, field: 'volume' | 'maxCount' | 'rule'): SettingSource {
  const fallback = groupSettingsOf(undefined, group)[field] ?? NO_LIMIT
  return {
    useStored: () =>
      useProjectStore(state => state.project?.audio?.groups?.[group]?.[field]) ?? fallback,
    fallback,
    target: {
      action: 'sound.setClass',
      input: { group },
      field: [field],
      // `null` puts the field back to its default, which for a count is no limit (Master: 32).
      encode: value => (field === 'maxCount' && value === NO_LIMIT ? null : (value ?? null)),
    },
  }
}

/** The sound classes (Master, Music, SFX, Voice): volume, then concurrency. */
function soundClassSettings(group: MixGroup): SettingDescriptor[] {
  return [
    {
      path: `audio.${group}.volume`,
      kind: 'slider',
      section: 'audio',
      titleKey: `sound.settings.${group}.volume`,
      helpKey: `sound.settings.${group}.volumeHelp`,
      min: 0,
      max: 1,
      step: 0.01,
      source: soundClass(group, 'volume'),
    },
    {
      path: `audio.${group}.maxCount`,
      kind: 'choice',
      section: 'audio',
      titleKey: `sound.settings.${group}.maxCount`,
      helpKey: `sound.settings.${group}.maxCountHelp`,
      options: [
        ...(group === 'master' ? [] : [{ value: NO_LIMIT, labelKey: 'sound.settings.noLimit' }]),
        ...COUNTS.map(count => ({ value: count, label: String(count) })),
      ],
      source: soundClass(group, 'maxCount'),
    },
    {
      path: `audio.${group}.rule`,
      kind: 'choice',
      section: 'audio',
      titleKey: `sound.settings.${group}.rule`,
      helpKey: 'sound.settings.ruleHelp',
      options: CONCURRENCY_RULES.map(rule => ({ value: rule, labelKey: `sound.rules.${rule}` })),
      source: soundClass(group, 'rule'),
    },
  ]
}

export function descriptorAt(path: string | undefined): SettingDescriptor | null {
  return SETTING_REGISTRY.find(descriptor => descriptor.path === path) ?? null
}

export function descriptorsIn(section: SettingsSectionId): readonly SettingDescriptor[] {
  return SETTING_REGISTRY.filter(descriptor => descriptor.section === section)
}

/**
 * A button that acts rather than a setting that holds a value — AI Desktop Studio's
 * `ACTION_REGISTRY`, which is why these never pass through the buffer: there is nothing to apply.
 */
export type SettingAction = {
  id: string
  section: SettingsSectionId
  titleKey: string
  helpKey: string
  buttonKey: string
  run: () => void
}

/** Copies, and says so — or says why not, where the browser refuses the clipboard. */
async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    writeLog('info', 'settings', i18n.t('common.copied'))
  } catch (error) {
    writeLog('warning', 'settings', messageOf(error))
  }
}

export const ACTION_REGISTRY: readonly SettingAction[] = [
  {
    id: 'mcp.copyCommand',
    section: 'mcp',
    titleKey: 'settings.copyMcpCommand.title',
    helpKey: 'settings.copyMcpCommand.help',
    buttonKey: 'settings.copyMcpCommand.button',
    run: () => void copy(mcpCommand()),
  },
  {
    // The same connection in the shape a client that reads a FILE takes it: Cursor, Claude Desktop.
    id: 'mcp.copyConfig',
    section: 'mcp',
    titleKey: 'settings.copyMcpConfig.title',
    helpKey: 'settings.copyMcpConfig.help',
    buttonKey: 'settings.copyMcpConfig.button',
    run: () => void copy(mcpConfig()),
  },
]

export function actionsIn(section: SettingsSectionId): readonly SettingAction[] {
  return ACTION_REGISTRY.filter(action => action.section === section)
}
