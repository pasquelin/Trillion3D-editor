// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { openLevel, useLevelStore } from '@/stores/level'
import { useLiveQuality } from './useLiveQuality'

// The resolution drawn moves with the frame budget: what reads the benchmark's groups alone keeps
// its answer (`useSettingInForce`, `GateProvider`).
it('keeps the hardware’s groups the same object while they say the same', async () => {
  let scale = 1
  registerActions([
    defineAction({
      name: 'engine.quality',
      title: 'Quality drawn',
      description: 'What a view draws.',
      risk: 'read',
      input: z.object({ levels: z.boolean().optional() }),
      run: () => ({ scale, hardware: { groups: { shadows: 'fine' } } }),
    }),
  ])
  const heard: ReturnType<typeof useLiveQuality>['state'][] = []
  const Reader = () => {
    heard.push(useLiveQuality().state)
    return null
  }
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  render(<Reader />)
  const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 5)))
  await settle()
  const first = heard.at(-1)
  expect(first?.hardware?.groups).toEqual({ shadows: 'fine' })

  scale = 0.5
  act(() => {
    const { level } = useLevelStore.getState()
    if (level) useLevelStore.setState({ level: { ...level, settings: { ...level.settings } } })
  })
  await settle()
  expect(heard.at(-1)).toMatchObject({ scale: 0.5 })
  expect(heard.at(-1)?.hardware).toBe(first?.hardware)
})
