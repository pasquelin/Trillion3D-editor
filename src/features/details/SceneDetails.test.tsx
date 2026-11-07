// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { FIELD_HELP } from '@/components/styles'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import fieldWords from '@/i18n/fr/engineFields.json'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import type { LevelSettings } from '@/model/level'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../../public/engine/schema.json'
import { SceneDetails } from './SceneDetails'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

/** The parts under a picture alone: the physical sky off, the sky light on. */
const PICTURE_ALONE = {
  atmosphere: false,
  sun: false,
  heightFog: false,
  clouds: false,
  skyLight: true,
}

async function draw(settings: Partial<LevelSettings>) {
  const level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', { ...level, settings: { ...level.settings, ...settings } })
  const view = render(<SceneDetails />)
  await settle()
  return view
}

const heading = (title: string) => screen.getByRole('button', { name: new RegExp(title, 'i') })

const unfold = (title: string) => {
  if (heading(title).getAttribute('aria-expanded') === 'false') fireEvent.click(heading(title))
}

/** A part's switch, in its section's title row. */
const switchOf = (part: string) => {
  const found = document.querySelector(`[data-sc="field:world.sky.${part}.on"]`)
  if (!(found instanceof HTMLInputElement)) throw new Error(`no switch ${part}`)
  return found
}

beforeAll(() => {
  registerActions(LEVEL_ACTIONS)
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
  i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)
})

describe('the scene’s backdrop', () => {
  it('offers its colour wherever the air does not cover it, not only with no sky at all', async () => {
    const { container } = await draw({ sky: { atmosphere: false, sun: true } })
    expect(container.textContent).toContain('Couleur du fond')
  })

  it('greys it while the air covers it, saying to turn the air off', async () => {
    await draw({ sky: { atmosphere: true, sun: true } })
    const swatch = document.querySelector('[data-sc$="world.background"]')

    expect(swatch?.getAttribute('aria-disabled')).toBe('true')
    expect(swatch?.getAttribute('data-tooltip-content')).toContain('éteignez-la')
  })

  it('takes it while nothing covers it', async () => {
    await draw({ sky: { atmosphere: false, sun: true } })
    expect(
      document.querySelector('[data-sc$="world.background"]')?.hasAttribute('aria-disabled'),
    ).toBe(false)
  })
})

describe('what hangs behind the scene', () => {
  const kinds = () =>
    [...document.querySelectorAll('select')].find(one =>
      [...one.options].some(option => option.value === 'skybox'),
    )

  it('offers the skybox among the backdrops, and its slot under each, as ADS does', async () => {
    const { container } = await draw({ sky: true })
    expect([...(kinds()?.options ?? [])].map(option => option.value)).toEqual([
      'sky',
      'skybox',
      'color',
    ])
    expect(kinds()?.value).toBe('sky')
    expect(container.textContent).toContain('Ciel')
  })

  it('reads a picture alone as the skybox, and leaves the parts’ sections reachable', async () => {
    const { container } = await draw({ skybox: 'Images/dusk.png', sky: PICTURE_ALONE })
    expect(kinds()?.value).toBe('skybox')
    for (const part of [
      'Atmosphère',
      'Soleil',
      'Lumière du ciel',
      'Brouillard de hauteur',
      'Nuages',
    ])
      expect(container.textContent, part).toContain(part)
  })

  it('greys the colour a picture covers, saying to choose a colour behind the scene', async () => {
    await draw({ skybox: 'Images/dusk.png', sky: { atmosphere: false } })
    const swatch = document.querySelector('[data-sc$="world.background"]')

    expect(swatch?.getAttribute('aria-disabled')).toBe('true')
    expect(swatch?.getAttribute('data-tooltip-content')).toContain('« Couleur »')
  })

  it('is one step to undo, the parts it set going back with it', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    await draw({ sky: true })
    const hung = { skybox: 'Images/dusk.png', sky: { atmosphere: false, skyLight: true } }
    await act(() => runAction('level.updateSettings', hung, 'ui'))
    expect(useLevelStore.getState().level?.settings).toMatchObject(hung)

    await act(() => runAction('level.undo', {}, 'ui'))
    const { settings } = useLevelStore.getState().level ?? {}
    expect(settings?.sky).toBe(true)
    expect(settings && 'skybox' in settings).toBe(false)
  })

  // The action's rule, not the panel's: an agent hanging a picture gets the same parts.
  it('hangs a picture behind the physical sky, every part left, the backdrop the sky', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    await draw({ sky: true })
    await act(() => runAction('level.updateSettings', { skybox: 'Images/dusk.png' }, 'ui'))
    expect(useLevelStore.getState().level?.settings).toMatchObject({ sky: true, skyAside: {} })
    expect(kinds()?.value).toBe('sky')

    await act(() => runAction('level.undo', {}, 'ui'))
    const { settings } = useLevelStore.getState().level ?? {}
    expect(settings && 'skybox' in settings).toBe(false)
  })

  it('stands a picture alone over a level of one colour, the sky light on', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    await draw({ sky: false })
    await act(() => runAction('level.updateSettings', { skybox: 'Images/dusk.png' }, 'ui'))
    expect(useLevelStore.getState().level?.settings.sky).toEqual(PICTURE_ALONE)
    expect(kinds()?.value).toBe('skybox')
  })

  // The action's rule as well: an agent emptying the setting gets the same sky back.
  it('gives the whole sky back as its slot empties, the sky light keeping its fields', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    const hung = {
      atmosphere: false,
      sun: false,
      heightFog: false,
      clouds: false,
      skyLight: { intensity: 2 },
    }
    await draw({ skybox: 'Images/dusk.png', sky: hung })
    fireEvent.click(screen.getByRole('button', { name: 'Retirer le ciel' }))
    await settle()
    expect(useLevelStore.getState().level?.settings).toMatchObject({
      skybox: null,
      sky: {
        atmosphere: true,
        sun: true,
        heightFog: true,
        clouds: true,
        skyLight: { intensity: 2 },
      },
    })

    await act(() => runAction('level.undo', {}, 'ui'))
    expect(useLevelStore.getState().level?.settings).toMatchObject({
      skybox: 'Images/dusk.png',
      sky: hung,
    })
  })

  // An engine part has no « off with its fields »: they wait in the level while a picture hangs.
  it('stands the picture alone as « Skybox » is chosen, one step, the sky given back', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    const sky = { atmosphere: { mieAnisotropy: 0.6 }, clouds: false }
    const settings = () => useLevelStore.getState().level?.settings
    const choose = async (kind: string) => {
      const select = kinds()
      if (!select) throw new Error('no backdrop choice')
      fireEvent.change(select, { target: { value: kind } })
      await settle()
    }
    await draw({ sky })
    await act(() => runAction('level.updateSettings', { skybox: 'Images/dusk.png' }, 'ui'))
    await choose('skybox')
    expect(settings()).toMatchObject({ skybox: 'Images/dusk.png', sky: PICTURE_ALONE })
    expect(settings()?.skyAside).toEqual({
      atmosphere: { mieAnisotropy: 0.6 },
      sun: true,
      heightFog: true,
    })

    await act(() => runAction('level.undo', {}, 'ui'))
    expect(settings()).toMatchObject({ skybox: 'Images/dusk.png', sky, skyAside: {} })

    await act(() => runAction('level.redo', {}, 'ui'))
    await choose('sky')
    expect(settings()?.sky).toEqual({ ...sky, sun: true, heightFog: true, skyLight: true })
    expect(settings()?.skybox).toBeNull()
    expect(settings()?.skyAside).toBeUndefined()
  })

  it('refuses to hang a file that is no sky, picture or video', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    await draw({ sky: true })
    for (const skybox of ['Models/robot.glb', 'Models/Hero.gltf']) {
      const result = await runAction('level.updateSettings', { skybox }, 'ui')
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining(skybox) })
    }
    expect(useLevelStore.getState().level?.settings.sky).toBe(true)
  })

  it('greys the clouds without the air with a picture hanging, as under any backdrop', async () => {
    await draw({ skybox: 'Images/dusk.png', sky: { atmosphere: false } })
    expect(switchOf('clouds').getAttribute('aria-disabled')).toBe('true')
  })
})

describe('the scene’s player', () => {
  it('asks how it walks and jumps, on foot', async () => {
    const level = emptyLevel('Main')
    const { container } = await draw({ player: { ...level.settings.player, mode: 'firstPerson' } })
    expect(container.textContent).toContain('Marche (m/s)')
    expect(container.textContent).toContain('Nombre de sauts')
  })

  it('asks nothing of it at the wheel or the stick, which read none of them', async () => {
    const level = emptyLevel('Main')
    for (const mode of ['vehicle', 'aircraft'] as const) {
      const { container, unmount } = await draw({ player: { ...level.settings.player, mode } })
      expect(container.textContent, mode).not.toContain('Marche (m/s)')
      unmount()
    }
  })
})

describe('a part of the sky', () => {
  it('shows the rows people touch first, its rare ones in folded groups saying what they are for', async () => {
    const { container } = await draw({ sky: { sun: {} } })
    unfold('Soleil')
    await settle()

    expect(container.textContent).toContain('Intensité (lux)')
    expect(container.textContent).toContain('Rayons de lumière')
    expect(container.textContent).not.toContain('Force rayons')
  })

  it('names a list’s numbers instead of asking for raw text', async () => {
    const { container } = await draw({ sky: { sun: {} } })
    unfold('Soleil')
    await settle()

    expect(container.textContent).toContain('Hauteur (°)')
    expect(container.textContent).toContain('Cap (°)')
  })
})

describe('one undo step per switch', () => {
  it('undoes one part’s switch at a time, not the two in a row', async () => {
    await draw({ sky: { atmosphere: false, sun: false } })
    fireEvent.click(switchOf('atmosphere'))
    await settle()
    fireEvent.click(switchOf('sun'))
    await settle()
    undoLevel()
    expect(useLevelStore.getState().level?.settings.sky).toMatchObject({
      atmosphere: {},
      sun: false,
    })
  })

  it('undoes the backdrop’s choice apart from the switch before it', async () => {
    await draw({ sky: { atmosphere: false } })
    fireEvent.click(switchOf('atmosphere'))
    await settle()
    const kind = [...document.querySelectorAll('select')].find(one =>
      [...one.options].some(option => option.value === 'color'),
    )
    if (!kind) throw new Error('no backdrop choice')
    fireEvent.change(kind, { target: { value: 'color' } })
    await settle()
    undoLevel()
    expect(useLevelStore.getState().level?.settings.sky).toMatchObject({ atmosphere: {} })
  })
})

describe('a part’s switch, in its title row', () => {
  it('turns the part on folded, in one undo step, leaving the section folded', async () => {
    await draw({ sky: { atmosphere: false } })
    expect(heading('Atmosphère').getAttribute('aria-expanded')).toBe('false')
    expect(switchOf('atmosphere').checked).toBe(false)

    fireEvent.click(switchOf('atmosphere'))
    await settle()
    expect(useLevelStore.getState().level?.settings.sky).toMatchObject({ atmosphere: {} })
    expect(switchOf('atmosphere').checked).toBe(true)
    expect(heading('Atmosphère').getAttribute('aria-expanded')).toBe('false')

    undoLevel()
    expect(useLevelStore.getState().level?.settings.sky).toMatchObject({ atmosphere: false })
  })

  it('is named by its part, and its tooltip explains it', async () => {
    await draw({ sky: true })
    const sun = screen.getByRole('switch', { name: 'Soleil' })

    expect(sun).toBe(switchOf('sun'))
    expect(sun.getAttribute('data-tooltip-content')).toBe(
      i18n.t('details.settings.skyPartHints.sun'),
    )
  })

  it('shows the part’s rows only while it is on', async () => {
    const { container } = await draw({ sky: { sun: false } })
    unfold('Soleil')
    await settle()
    expect(container.textContent).not.toContain('Intensité (lux)')

    fireEvent.click(switchOf('sun'))
    await settle()
    expect(container.textContent).toContain('Intensité (lux)')
  })

  // An open section with nothing under its title read as broken.
  it('says why it is empty, unfolded while off, in the muted help line', async () => {
    await draw({ sky: { sun: false } })
    unfold('Soleil')
    await settle()
    const said = screen.getByText(i18n.t('inspector.sectionOff'))
    expect(said.className).toContain(FIELD_HELP)

    fireEvent.click(switchOf('sun'))
    await settle()
    expect(screen.queryByText(i18n.t('inspector.sectionOff'))).toBeNull()
  })

  it('says what to turn on first, unfolded while its switch waits on another part', async () => {
    await draw({ sky: { atmosphere: false, clouds: { thicknessKm: 3 } } })
    unfold('Nuages')
    await settle()

    expect(screen.getByText(i18n.t('details.settings.skyPartNeeds.clouds'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('inspector.sectionOff'))).toBeNull()
  })

  it('greys the clouds without the air: no change taken, the reason then the hint', async () => {
    const sky = { atmosphere: false, clouds: { thicknessKm: 3 } }
    await draw({ sky })
    const clouds = switchOf('clouds')

    expect(clouds.getAttribute('aria-disabled')).toBe('true')
    expect(clouds.hasAttribute('disabled')).toBe(false)
    expect(clouds.checked).toBe(false)
    expect(clouds.getAttribute('data-tooltip-content')).toBe(
      `${i18n.t('details.settings.skyPartNeeds.clouds')} ${i18n.t('details.settings.skyPartHints.clouds')}`,
    )

    fireEvent.click(clouds)
    await settle()
    expect(useLevelStore.getState().level?.settings.sky).toEqual(sky)
    expect(heading('Nuages').getAttribute('aria-expanded')).toBe('false')
  })
})
