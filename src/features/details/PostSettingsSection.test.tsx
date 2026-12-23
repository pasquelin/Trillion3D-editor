// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, scElement } from '@/testing/library-fixtures'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import fieldWords from '@/i18n/fr/engineFields.json'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel } from '@/model/factory'
import type { PostSettings } from '@/model/level'
import { openLevel, redoLevel, undoLevel, useLevelStore } from '@/stores/level'
import { noteKernel } from '@/stores/bloomKernels'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { PictureFieldProps } from './PictureField'
import { PostSettingsSection } from './PostSettingsSection'

/** What the kernel's slot answers with, as it was drawn first: a picture made for it lands late. */
const { slots } = vi.hoisted(() => {
  const slots: ((path: string | null) => void)[] = []
  return { slots }
})
vi.mock('./PictureField', () => ({
  PictureField: ({ onChange }: PictureFieldProps) => {
    slots.push(onChange)
    return null
  },
}))

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const postOf = () => useLevelStore.getState().level?.settings.post

async function draw(post?: PostSettings, values: Record<string, string> = {}, preset?: string) {
  useProjectStore.setState({ fs: memoryFileSystem() })
  const level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', {
    ...level,
    settings: { ...level.settings, post, engine: { values, quality: { preset } } },
  })
  render(<PostSettingsSection />)
  await settle()
}

const row = (id: string) => {
  const found = scElement(`world.post.${id}`)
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

beforeAll(async () => {
  registerActions(LEVEL_ACTIONS)
  await serveEngineSchema()
  // Fetched by the first form drawn: here they are on hand, the area’s two sides having names.
  i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)
})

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

  it('writes a convolution setting beside the others, its kernel by the picture’s path', async () => {
    await draw({
      bloom: { method: 'convolution', convolution: { size: 0.5 } },
      bloomKernel: 'Images/Star.hdr',
    })
    type(row('bloom.convolution.preFilterMin') as HTMLInputElement, '3')
    await settle()
    expect(postOf()?.bloom).toEqual({
      method: 'convolution',
      convolution: { size: 0.5, preFilterMin: 3 },
    })
    // Greyed by what the viewport read, not by the path: a picture it cannot read leaves the
    // Gaussian blurs drawing.
    const greyed = () => row('bloomThreshold').getAttribute('aria-disabled') === 'true'
    act(() => noteKernel('Images/Star.hdr', 'failed'))
    expect(greyed()).toBe(false)
    act(() => noteKernel('Images/Star.hdr', 'read'))
    expect(greyed()).toBe(true)
    // Another project may hold another picture there.
    act(() => useProjectStore.setState({ fs: memoryFileSystem() }))
    expect(greyed()).toBe(false)
  })

  it('lands a picture made for the kernel over what the scene holds by then', async () => {
    slots.length = 0
    await draw({ exposure: 1 })
    const [land] = slots
    type(row('vignette') as HTMLInputElement, '0.7')
    await settle()
    act(() => land?.('Images/Star.hdr'))
    await settle()
    expect(postOf()).toEqual({ exposure: 1, vignette: 0.7, bloomKernel: 'Images/Star.hdr' })
  })

  it('greys the bloom while the quality in force draws none', async () => {
    await draw({ bloom: { intensity: 2 } }, { bloomQuality: 'off' })
    expect(row('bloomIntensity').getAttribute('aria-disabled')).toBe('true')
  })

  it('writes a motion blur field, greyed while its quality is off', async () => {
    await draw({ exposure: 1 })
    fireEvent.click(row('motionBlur.cameraMotion'))
    await settle()
    expect(postOf()).toEqual({ exposure: 1, motionBlur: { cameraMotion: false } })
    await draw({}, { motionBlurQuality: 'off' })
    expect(row('motionBlur.cameraMotion').getAttribute('aria-disabled')).toBe('true')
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

  it('keeps the focus above 0, where the engine draws no blur', async () => {
    await draw({ depthOfField: { focusDistance: 3 } })
    type(row('dofFocus') as HTMLInputElement, '0')
    await settle()
    expect(postOf()?.depthOfField).toEqual({ focusDistance: 0.01 })
  })

  it('writes a lens field beside the focus', async () => {
    await draw({ depthOfField: { focusDistance: 3 } })
    type(row('dof.sensorWidth') as HTMLInputElement, '36')
    await settle()
    expect(postOf()?.depthOfField).toEqual({ focusDistance: 3, sensorWidth: 36 })
  })

  it('writes the two sides of the swirl-free area as one value', async () => {
    await draw({ depthOfField: { focusDistance: 3, petzvalBokeh: 2 } })
    type(row('dof.petzvalExclusionBox.1') as HTMLInputElement, '0.5')
    await settle()
    expect(postOf()?.depthOfField).toMatchObject({ petzvalExclusionBox: [0, 0.5] })
  })

  it('greys the barrel’s radius until the barrel has a length', async () => {
    await draw({ depthOfField: { focusDistance: 3 } })
    expect(row('dof.barrelRadius').getAttribute('aria-disabled')).toBe('true')
  })

  it('greys the whole lens while a quality preset draws none of it', async () => {
    await draw({ depthOfField: { focusDistance: 3 } }, {}, 'smooth')
    for (const id of ['dofFocus', 'dofAperture', 'dof.sensorWidth'])
      expect(row(id).getAttribute('aria-disabled')).toBe('true')
    await draw({ depthOfField: { focusDistance: 3 } })
    expect(row('dofFocus').getAttribute('aria-disabled')).not.toBe('true')
  })

  it('says a film camera on air lays its own lens over the scene’s', async () => {
    await draw({ depthOfField: { focusDistance: 3 } })
    expect(document.body.textContent).toContain(i18n.t('details.post.filmCameraNote'))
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
