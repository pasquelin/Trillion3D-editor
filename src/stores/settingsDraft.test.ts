import { beforeEach, describe, expect, it, vi } from 'vitest'

const runAction = vi.hoisted(() => vi.fn(async () => ({ ok: true, data: {} })))
vi.mock('@/core/actions/registry', () => ({ runAction }))

const { isSettingsDraftDirty, useSettingsDraft } = await import('./settingsDraft')

describe('the settings draft', () => {
  beforeEach(() => {
    runAction.mockClear()
    useSettingsDraft.getState().cancel()
  })

  // One Apply is one step to undo per action, not one per row the person touched.
  it('applies the values staged for one action and one scope as a single call', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    const engine = (field: string) => ({
      action: 'engine.setSettings',
      input: { scope: 'project' },
      field: ['values', field],
    })
    stage('engine.project.bloomQuality', {
      section: 'rendering.imageEffects',
      value: 'high',
      target: engine('bloomQuality'),
    })
    stage('engine.project.volumetricFog', {
      section: 'rendering.shadows',
      value: true,
      target: engine('volumetricFog'),
    })
    stage('engine.level.volumetricFog', {
      section: 'rendering.shadows',
      value: false,
      target: {
        action: 'engine.setSettings',
        input: { scope: 'level' },
        field: ['values', 'volumetricFog'],
      },
    })

    await apply()

    expect(runAction.mock.calls).toEqual([
      [
        'engine.setSettings',
        { scope: 'project', values: { bloomQuality: 'high', volumetricFog: true } },
      ],
      ['engine.setSettings', { scope: 'level', values: { volumetricFog: false } }],
    ])
    expect(isSettingsDraftDirty(useSettingsDraft.getState())).toBe(false)
  })

  // Apply hands each action what it takes: a switch becomes the period the project keeps.
  it('encodes a value for the action it writes through', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('general.autosave', {
      section: 'general',
      value: true,
      target: {
        action: 'project.update',
        input: {},
        field: ['editor', 'autosaveSeconds'],
        encode: value => (value === true ? 30 : 0),
      },
    })

    await apply()

    expect(runAction.mock.calls).toEqual([['project.update', { editor: { autosaveSeconds: 30 } }]])
  })

  it('writes nothing when cancelled', async () => {
    const { stage, cancel, apply } = useSettingsDraft.getState()
    stage('debug.stats', {
      section: 'debug',
      value: true,
      target: { action: 'engine.debug', input: {}, field: ['stats'] },
    })

    cancel()
    await apply()

    expect(runAction).not.toHaveBeenCalled()
  })
})
