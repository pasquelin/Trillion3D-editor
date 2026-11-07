// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render } from '@/testing/library-fixtures'
import { beforeAll, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel } from '@/model/factory'
import type { PostSettings } from '@/model/level'
import { openLevel, redoLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { PostSettingsSection } from './PostSettingsSection'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const postOf = () => useLevelStore.getState().level?.settings.post

async function draw(post?: PostSettings) {
  useProjectStore.setState({ fs: memoryFileSystem() })
  const level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', { ...level, settings: { ...level.settings, post } })
  render(<PostSettingsSection />)
  await settle()
}

const row = (id: string) => {
  const found = document.querySelector(`[data-sc$="world.post.${id}"]`)
  if (!(found instanceof HTMLInputElement) && !(found instanceof HTMLSelectElement))
    throw new Error(`no row ${id}`)
  return found
}

function type(input: HTMLInputElement, text: string) {
  fireEvent.focus(input)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  fireEvent.blur(input)
}

beforeAll(() => registerActions(LEVEL_ACTIONS))

describe('the scene’s post-process', () => {
  it('writes a number over the automatic exposure, one undo step', async () => {
    await draw()
    expect(row('exposureAuto')).toHaveProperty('checked', true)
    fireEvent.click(row('exposureAuto'))
    await settle()
    expect(postOf()?.exposure).toBe(1)
    undoLevel()
    expect(postOf()?.exposure).toBeUndefined()
    redoLevel()
    expect(postOf()?.exposure).toBe(1)
  })

  it('keeps the other post fields when one changes', async () => {
    await draw({ toneMapping: 'none', bloom: { intensity: 2 } })
    type(row('vignette') as HTMLInputElement, '0.7')
    await settle()
    expect(postOf()).toMatchObject({ toneMapping: 'none', vignette: 0.7, bloom: { intensity: 2 } })
  })

  it('writes a bloom field inside the bloom options and leaves the rest of them', async () => {
    await draw({ bloom: { intensity: 2, method: 'gaussian' } })
    type(row('bloomIntensity') as HTMLInputElement, '0')
    await settle()
    expect(postOf()?.bloom).toEqual({ intensity: 0, method: 'gaussian' })
  })

  it('adds the depth of field pass when turned on and takes it away when turned off', async () => {
    await draw()
    fireEvent.click(row('depthOfField'))
    await settle()
    expect(postOf()?.depthOfField).toMatchObject({ focusDistance: 10 })
    fireEvent.click(row('depthOfField'))
    await settle()
    expect(postOf()?.depthOfField).toBeUndefined()
  })

  it('makes each switch its own undo step, not one with the switch before it', async () => {
    await draw()
    fireEvent.click(row('exposureAuto'))
    await settle()
    fireEvent.click(row('depthOfField'))
    await settle()
    undoLevel()
    expect(postOf()?.depthOfField).toBeUndefined()
    expect(postOf()?.exposure).toBe(1)
  })
})
