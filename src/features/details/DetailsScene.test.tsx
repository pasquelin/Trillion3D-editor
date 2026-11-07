// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Sky } from '@/model/level'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { Details } from './Details'

const GRAVITY = 'Gravité (m/s²)'

const crate = { ...meshActor('box', 'Crate'), id: 'crate' }
const lamp = { ...lightActor('spot', 'Lamp'), id: 'lamp' }

beforeAll(async () => {
  registerActions(LEVEL_ACTIONS)
  await serveEngineSchema()
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate, lamp] })
})

describe('the Details panel with nothing selected', () => {
  it('shows the scene: what it is, then its settings', () => {
    render(<Details />)

    expect(screen.getByText('Scène')).toBeTruthy()
    expect(screen.getByText('Scenes/Main.scene.json')).toBeTruthy()
    expect(screen.getByText('Monde')).toBeTruthy()
    expect(screen.getByText('Joueur')).toBeTruthy()
    expect(screen.getByText(GRAVITY)).toBeTruthy()
  })

  it('counts the actors and the lights it holds', () => {
    const { container } = render(<Details />)

    expect(container.textContent).toContain('Acteurs2')
    expect(container.textContent).toContain('Lumières1')
  })

  it('offers the search bar over the scene, without the favourites an actor has', () => {
    render(<Details />)

    expect(document.querySelector('input[placeholder^="Rechercher"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: /favori/i })).toBeNull()
  })

  it('gives way to the actor once one is picked, and comes back without it', () => {
    const { container } = render(<Details />)

    act(() => selectActors(['crate']))
    expect(screen.queryByText(GRAVITY)).toBeNull()
    expect(container.textContent).toContain('Transformation')

    act(() => selectActors([]))
    expect(screen.getByText(GRAVITY)).toBeTruthy()
  })

  it('writes a setting changed there into the scene', async () => {
    render(<Details />)

    await act(() => runAction('level.updateSettings', { gravity: 3 }, 'ui'))

    expect(useLevelStore.getState().level?.settings.gravity).toBe(3)
    expect(screen.getByText(GRAVITY)).toBeTruthy()
  })

  it('asks for a scene when none is open, with no bar to search nothing', () => {
    useLevelStore.setState({ level: null, path: null, selection: [] })
    const { container } = render(<Details />)

    expect(container.textContent).toContain('Ouvrez une scène pour voir ses réglages.')
    expect(document.querySelector('input[placeholder^="Rechercher"]')).toBeNull()
  })
})

describe('what the clouds need', () => {
  const drawSky = async (sky: Sky) => {
    const level = emptyLevel('Main')
    openLevel('Scenes/Main.scene.json', { ...level, settings: { ...level.settings, sky } })
    const view = render(<Details />)
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    const heading = screen.getByRole('button', { name: /^Nuages/i })
    if (heading.getAttribute('aria-expanded') === 'false') fireEvent.click(heading)
    return view
  }
  const toggle = () => {
    const box = document.querySelector('[data-sc="field:world.sky.clouds.on"]')
    if (!(box instanceof HTMLInputElement)) throw new Error('no clouds toggle')
    return box
  }
  const OFF_AIR: Sky = { atmosphere: false, skyLight: true, clouds: { thicknessKm: 3 } }

  it('greys the clouds while the atmosphere is off, and says what to turn on', async () => {
    await drawSky(OFF_AIR)

    expect(toggle().getAttribute('aria-disabled')).toBe('true')
    expect(toggle().checked).toBe(false)
    expect(toggle().getAttribute('data-tooltip-content')).toContain('atmosphère')
  })

  it('takes no click while greyed, and keeps what the scene holds', async () => {
    await drawSky(OFF_AIR)

    fireEvent.click(toggle())
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))

    expect(useLevelStore.getState().level?.settings.sky).toEqual(OFF_AIR)
  })

  it('keeps their fields out while they draw nothing', async () => {
    const { container } = await drawSky(OFF_AIR)

    expect(container.textContent).not.toContain('Altitude de la base')
  })

  it('gives them back, settings and all, once the atmosphere is on', async () => {
    await drawSky(OFF_AIR)

    await act(() =>
      runAction('level.updateSettings', { sky: { ...OFF_AIR, atmosphere: {} } }, 'ui'),
    )

    expect(toggle().getAttribute('aria-disabled')).toBeNull()
    expect(toggle().checked).toBe(true)
  })
})
