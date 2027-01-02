// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionNamed, runAction } from '@/core/actions/registry'
import { registerAllActions } from '@/core/actions/catalog'
import { languagePreference, setLanguagePreference } from '@/i18n/i18n'
import type { Project } from '@/model/project'
import { useBindings } from '@/stores/bindings'
import { useSettings } from '@/stores/appearance'
import { useProjectStore } from '@/stores/project'
import { LEGACY_NAVIGATION_PRESETS } from '@shared/domain/legacyNavigationPresets'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SETTING_REGISTRY } from './registry'

/** The project as written: `updateProject` stores what it is handed, as the real one does. */
vi.mock('@/project/projects', async importOriginal => ({
  ...(await importOriginal<typeof import('@/project/projects')>()),
  updateProject: async (patch: Partial<Project>) => {
    const project = { ...useProjectStore.getState().project, ...patch }
    // `as`: the test's project carries only the fields these actions read and write.
    useProjectStore.setState({ project: project as Project })
    return project
  },
}))

/** What a person sets in Settings, an agent sets too: one action for every line. */

const set = (path: string, value: unknown) => runAction('editor.setSetting', { path, value }, 'mcp')

const before = languagePreference()

beforeAll(() => registerAllActions())
afterAll(() => setLanguagePreference(before))

beforeEach(() => {
  // `as`: the actions read the project's editor block alone.
  useProjectStore.setState({ project: { name: 'Test' } as Project, fs: memoryFileSystem({}) })
})

describe('the settings an agent sets through editor.setSetting', () => {
  it('sets the appearance as the window does', async () => {
    expect((await set('appearance.theme', 'light')).ok).toBe(true)
    expect((await set('appearance.density', 'compact')).ok).toBe(true)
    expect((await set('appearance.fontScale', 1.2)).ok).toBe(true)
    expect((await set('appearance.reduceMotion', true)).ok).toBe(true)
    expect(useSettings.getState().settings.appearance).toMatchObject({
      theme: 'light',
      density: 'compact',
      fontScale: 1.2,
      reduceMotion: true,
    })
  })

  it('gives an accent back to the theme’s own with null', async () => {
    await set('appearance.accent', '#ff8800')
    expect(useSettings.getState().settings.appearance.accent).toBe('#ff8800')
    await set('appearance.accent', null)
    expect(useSettings.getState().settings.appearance.accent).toBeUndefined()
  })

  it('takes a navigation preset under its former id, and answers with the one of today', async () => {
    for (const [former, preset] of Object.entries(LEGACY_NAVIGATION_PRESETS)) {
      expect(await set('three.navigationPreset', former)).toMatchObject({
        ok: true,
        data: { value: preset },
      })
      expect(useBindings.getState().preset).toBe(preset)
    }
  })

  it('refuses what the line does not offer, and a line that does not exist', async () => {
    expect((await set('appearance.theme', 'purple')).ok).toBe(false)
    expect((await set('appearance.fontScale', 3)).ok).toBe(false)
    expect((await set('appearance.reduceMotion', 'yes')).ok).toBe(false)
    expect((await set('appearance.nothing', true)).ok).toBe(false)
  })

  it('sets the language', async () => {
    expect((await set('general.language', 'en')).ok).toBe(true)
    expect(languagePreference()).toBe('en')
  })

  it('turns autosave on and off in the project, through project.update', async () => {
    expect((await set('general.autosave', true)).ok).toBe(true)
    expect(useProjectStore.getState().project?.editor?.autosaveSeconds).toBe(30)
    const off = await runAction('project.update', { editor: { autosaveSeconds: 0 } }, 'mcp')
    expect(off.ok).toBe(true)
    expect(useProjectStore.getState().project?.editor?.autosaveSeconds).toBe(0)
  })

  it('reaches every line of the window through an action that exists', () => {
    for (const descriptor of SETTING_REGISTRY) {
      const { target } = descriptor.source
      expect('action' in target && actionNamed(target.action), descriptor.path).toBeTruthy()
    }
  })
})
