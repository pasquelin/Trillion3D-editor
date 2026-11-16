import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Refusal } from '@/engine/engineSchema'

const { runAction, writeLog } = vi.hoisted(() => ({
  runAction: vi.fn(async (_name: string, _input?: unknown) => ({ ok: true, data: {} })),
  writeLog: vi.fn(),
}))
vi.mock('@/core/actions/registry', () => ({ runAction }))
vi.mock('./editor', () => ({ writeLog }))
vi.mock('@/i18n/i18n', () => ({
  i18n: {
    t: (key: string, values: { name?: string; reason?: string; bound?: number }) =>
      [key, values.name, values.reason, values.bound].filter(one => one !== undefined).join('|'),
  },
}))

const { isSettingsDraftDirty, useSettingsDraft } = await import('./settingsDraft')
const { useProjectStore } = await import('./project')
const { projectOfModules } = await import('@/testing/project-fixtures')

describe('the settings draft', () => {
  beforeEach(() => {
    runAction.mockReset()
    runAction.mockResolvedValue({ ok: true, data: {} })
    writeLog.mockClear()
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

  const engine = (field: string, check?: (value: unknown) => Refusal | null) => ({
    action: 'engine.setSettings',
    input: { scope: 'project' },
    field: ['values', field],
    ...(check && { check }),
  })
  const atMost =
    (limit: number) =>
    (value: unknown): Refusal | null =>
      typeof value === 'number' && value > limit
        ? { code: 'max', bound: limit, text: `must be at most ${limit}` }
        : null

  it('sends the good values in one call, and keeps the one its action would refuse', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a', atMost(10)) })
    stage('engine.project.b', {
      section: 's',
      label: 'Bee',
      value: 99,
      target: engine('b', atMost(10)),
    })
    stage('engine.project.c', { section: 's', value: 3, target: engine('c', atMost(10)) })

    await apply()

    // One call for what is good, nothing sent for the value out of its bounds.
    expect(runAction.mock.calls).toEqual([
      ['engine.setSettings', { scope: 'project', values: { a: 1, c: 3 } }],
    ])
    expect(writeLog).toHaveBeenCalledTimes(1)
    // Said by the row's own name, the reason the check gave.
    expect(writeLog.mock.calls[0]?.[2]).toBe('settings.valueRefused|Bee|settings.refusal.max|10')
    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual(['engine.project.b'])
  })

  it('keeps the values of a call its action refuses staged', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a') })
    stage('engine.project.b', { section: 's', value: 2, target: engine('b') })
    runAction.mockResolvedValue({ ok: false, data: {} })

    await apply()
    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual([
      'engine.project.a',
      'engine.project.b',
    ])
    expect(isSettingsDraftDirty(useSettingsDraft.getState())).toBe(true)
  })

  /** A write that waits for `answer`, the next call to `runAction`. */
  const slowWrite = () => {
    let answer: (ok: boolean) => void = () => undefined
    runAction.mockImplementationOnce(
      () => new Promise(resolve => (answer = ok => resolve({ ok, data: {} }))),
    )
    return (ok: boolean) => answer(ok)
  }

  it('writes one at a time: an Apply during a write does nothing', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a') })
    const answer = slowWrite()

    const first = apply()
    expect(useSettingsDraft.getState().writing).toBe(true)
    expect(await apply()).toBe(false)
    answer(true)

    expect(await first).toBe(true)
    expect(runAction).toHaveBeenCalledTimes(1)
    expect(useSettingsDraft.getState().writing).toBe(false)
  })

  it('keeps staged what was edited while the write ran, and takes out what it wrote', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a') })
    stage('engine.project.b', { section: 's', value: 2, target: engine('b') })
    const answer = slowWrite()

    const writing = apply()
    // `a` is edited again while the write runs; `b` is left as sent.
    stage('engine.project.a', { section: 's', value: 5, target: engine('a') })
    answer(true)
    await writing

    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual(['engine.project.a'])
    expect(useSettingsDraft.getState().staged['engine.project.a']?.value).toBe(5)
  })

  it('tells when a write is over, for a close to wait for it', async () => {
    const { stage, apply, idle } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a') })
    const answer = slowWrite()
    const writing = apply()
    let over = false
    void idle().then(() => (over = true))

    await Promise.resolve()
    expect(over).toBe(false)
    answer(true)
    await writing
    await idle()
    expect(over).toBe(true)
  })

  it('says a call that throws and keeps only that call staged, the written ones not', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a') })
    stage('level.b', {
      section: 's',
      value: 2,
      target: { action: 'project.update', input: {}, field: ['b'] },
    })
    runAction.mockResolvedValueOnce({ ok: true, data: {} })
    runAction.mockRejectedValueOnce(new Error('boom'))

    await apply()
    expect(writeLog).toHaveBeenCalledWith('error', 'project.update', 'boom')
    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual(['level.b'])
  })

  it('sends nothing for a value its action would refuse, and keeps it staged', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 99, target: engine('a', atMost(10)) })

    await apply()
    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual(['engine.project.a'])
    expect(runAction).not.toHaveBeenCalled()
    expect(isSettingsDraftDirty(useSettingsDraft.getState())).toBe(true)
  })

  it('keeps nothing staged once everything is written', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.a', { section: 's', value: 1, target: engine('a') })

    expect(await apply()).toBe(true)
    expect(isSettingsDraftDirty(useSettingsDraft.getState())).toBe(false)
  })
})

describe('the settings draft while the project switches a module off', () => {
  const target = (field: string) => ({
    action: 'engine.setSettings',
    input: { scope: 'project' },
    field: ['values', field],
  })
  beforeEach(() => {
    runAction.mockReset()
    runAction.mockResolvedValue({ ok: true, data: {} })
    writeLog.mockClear()
    useSettingsDraft.getState().cancel()
    useProjectStore.setState({ project: projectOfModules({}, { name: 'P' }) })
  })

  // Its row gone and its action refusing it, a value of the module would sink the whole call.
  it('drops the values of that module, says so once, and applies the others', async () => {
    const { stage, apply } = useSettingsDraft.getState()
    stage('engine.project.cloud', {
      section: 's',
      module: 'sky',
      value: 1,
      target: target('cloud'),
    })
    stage('engine.project.bloom', { section: 's', value: 2, target: target('bloom') })

    useProjectStore.setState({ project: projectOfModules({ sky: false }, { name: 'P' }) })
    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual(['engine.project.bloom'])
    expect(writeLog).toHaveBeenCalledTimes(1)
    expect(writeLog).toHaveBeenCalledWith('warning', 'settings', 'settings.valuesOfModuleOff')

    await apply()
    expect(runAction.mock.calls).toEqual([
      ['engine.setSettings', { scope: 'project', values: { bloom: 2 } }],
    ])
  })

  it('keeps every value while the modules switched off are not theirs', () => {
    const { stage } = useSettingsDraft.getState()
    stage('engine.project.cloud', {
      section: 's',
      module: 'sky',
      value: 1,
      target: target('cloud'),
    })

    useProjectStore.setState({ project: projectOfModules({ physics: false }, { name: 'P' }) })
    expect(Object.keys(useSettingsDraft.getState().staged)).toEqual(['engine.project.cloud'])
    expect(writeLog).not.toHaveBeenCalled()
  })
})
