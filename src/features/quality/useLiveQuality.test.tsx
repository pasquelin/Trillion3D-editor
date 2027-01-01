// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { openLevel, useLevelStore } from '@/stores/level'
import { useLiveQuality } from './useLiveQuality'

/** What `engine.quality` answers, each test's own. */
let answerOf: () => unknown

beforeAll(() =>
  registerActions([
    defineAction({
      name: 'engine.quality',
      title: 'Quality drawn',
      description: 'What a view draws.',
      risk: 'read',
      input: z.object({ levels: z.boolean().optional() }),
      run: () => answerOf(),
    }),
  ]),
)

/** Draws what the hook says of an `engine.quality` that answers by `run`. */
function reading(run: () => unknown) {
  answerOf = run
  const heard: ReturnType<typeof useLiveQuality>['state'][] = []
  const Reader = () => {
    heard.push(useLiveQuality().state)
    return null
  }
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  return { heard, ...render(<Reader />) }
}

const turn = () => new Promise(resolve => setTimeout(resolve, 5))
const settle = () => act(turn)

/** A new settings object, as an edit of the level's settings leaves one. */
const editSettings = () =>
  act(() => {
    const { level } = useLevelStore.getState()
    if (level) useLevelStore.setState({ level: { ...level, settings: { ...level.settings } } })
  })

afterEach(() => vi.unstubAllGlobals())

// The resolution drawn moves with the frame budget: what reads the benchmark's groups alone keeps
// its answer (`useSettingInForce`, `GateProvider`).
it('keeps the hardware’s groups the same object while they say the same', async () => {
  let scale = 1
  const { heard } = reading(() => ({ scale, hardware: { groups: { shadows: 'fine' } } }))
  await settle()
  const first = heard.at(-1)
  expect(first?.hardware?.groups).toEqual({ shadows: 'fine' })

  scale = 0.5
  editSettings()
  await settle()
  expect(heard.at(-1)).toMatchObject({ scale: 0.5 })
  expect(heard.at(-1)?.hardware).toBe(first?.hardware)
})

it('shows nothing of a read that ends once its level is closed', async () => {
  let answer = (_: unknown) => {}
  const { heard } = reading(() => new Promise(resolve => (answer = resolve)))
  await settle()
  act(() => useLevelStore.setState({ level: null }))
  answer({ scale: 1 })
  await settle()
  expect(heard.at(-1)).toBeNull()
})

// A page that closes, or a test's, takes its window before the read answers: React then throws on
// the write, in no one's hands, which fails a whole run of tests that all pass.
it('writes nothing, and reads nothing more, once what shows it is gone', async () => {
  const refuse: (() => void)[] = []
  const run = vi.fn(
    () => new Promise((_, reject) => refuse.push(() => reject(new Error('No world')))),
  )
  const { unmount } = reading(run)
  await settle()
  editSettings()
  await settle()
  expect(run).toHaveBeenCalledTimes(1)
  editSettings()
  unmount()
  vi.stubGlobal('window', undefined)
  refuse[0]?.()
  await turn()
  expect(run).toHaveBeenCalledTimes(1)
})
