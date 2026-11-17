// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { z } from 'zod'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, defineAction, registerActions } from '@/core/actions/registry'
import { createActor, createComponent, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { useActorFiles } from './actorFileRows'
import { Outliner } from './Outliner'

/** ↗ at the end of an Outliner row: the actor's files, opened by the actions that open them. */

const HERO = 'Models/Hero/native/full/manifest.json'
// Unannotated: the spread of every kind of actor would refuse a model's own `source`.
const hero = { ...createActor('model', { name: 'Hero' }), id: 'hero', source: HERO }
const crate: Actor = {
  ...meshActor('box', 'Crate'),
  id: 'crate',
  components: [
    createComponent('script', { source: 'Scripts/Path.ts' }),
    createComponent('script', { source: 'Scripts/Spin.ts' }),
  ],
}
const lamp: Actor = { ...lightActor('spot', 'Lamp'), id: 'lamp' }
const mesh = meshActor('box', 'Logo')
/** A mesh of a model open as a scene: its map is a picture inside the model's file. */
const logo: Actor = {
  ...mesh,
  id: 'logo',
  material: { ...mesh.material, map: 'Models/Car.glb#images/2.png' },
}
/** A mesh wearing a picture compressed for the graphics card, which the image editor refuses. */
const decal: Actor = {
  ...meshActor('box', 'Decal'),
  id: 'decal',
  material: { ...mesh.material, map: 'Models/Car.glb#images/3.ktx2' },
}
const start: Actor = { ...createActor('playerStart', { name: 'PlayerStart' }), id: 'start' }
const AVATAR = 'Avatars/Runner.avatar.json'

/** What each open action was asked: the editor's own are not the subject here. */
const opened: string[] = []

beforeAll(() => {
  if (actionNamed('files.open')) return
  registerActions([
    defineAction({
      name: 'files.open',
      title: 'actions.files.open',
      description: 'Records the file a row opens.',
      input: z.object({ path: z.string() }),
      risk: 'read',
      run: ({ path }) => void opened.push(`files.open ${path}`),
    }),
    defineAction({
      name: 'model.open',
      title: 'actions.model.open',
      description: 'Records the model a row opens.',
      input: z.object({ model: z.string() }),
      risk: 'read',
      run: ({ model }) => void opened.push(`model.open ${model}`),
    }),
  ])
})

beforeEach(() => {
  useProjectStore.setState({
    fs: watchedFileSystem(
      memoryFileSystem({
        [HERO]: '{}',
        'Models/Car.glb': new Uint8Array(8),
        'Scripts/Path.ts': '',
        'Scripts/Spin.ts': '',
        [AVATAR]: '{}',
      }),
    ),
  })
  const level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', {
    ...level,
    actors: [hero, crate, lamp, logo, decal, start],
    settings: { ...level.settings, player: { ...level.settings.player, avatar: AVATAR } },
  })
})

afterEach(() => {
  opened.length = 0
  closeLevel()
  useProjectStore.setState({ fs: null })
})

const row = (name: string) => {
  const found = screen.getByText(name).closest<HTMLElement>('[role="treeitem"]')
  if (!found) throw new Error(`no row ${name}`)
  return found
}

describe('the button that opens an actor’s file', () => {
  it('opens the one file of an actor, a compiled model in its tab, the row left unpicked', async () => {
    render(<Outliner />)
    const button = await within(row('Hero')).findByRole('button', { name: 'Ouvrir Hero' })
    expect(button.getAttribute('data-tooltip-content')).toContain('Models/Hero')

    fireEvent.pointerDown(button)
    fireEvent.click(button)

    await waitFor(() => expect(opened).toEqual(['model.open Models/Hero']))
    expect(useLevelStore.getState().selection).toEqual([])
  })

  it('lists the files of an actor made of several, each opened from its row', async () => {
    render(<Outliner />)
    const button = await within(row('Crate')).findByRole('button', {
      name: 'Ouvrir un fichier de l’acteur',
    })

    fireEvent.click(button)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Ouvrir Spin/ }))

    await waitFor(() => expect(opened).toEqual(['files.open Scripts/Spin.ts']))
  })

  it('opens a picture inside a model through files.open, named as its tab is', async () => {
    render(<Outliner />)
    const button = await within(row('Logo')).findByRole('button', { name: 'Ouvrir Car.glb › 2' })

    fireEvent.click(button)

    await waitFor(() => expect(opened).toEqual(['files.open Models/Car.glb#images/2.png']))
  })

  it('draws none on an actor made of no file', async () => {
    render(<Outliner />)
    await within(row('Hero')).findByRole('button', { name: 'Ouvrir Hero' })

    expect(within(row('Lamp')).queryByRole('button', { name: /^Ouvrir/ })).toBeNull()
  })

  // Before the project's files are read: the game mode names the avatar a file.
  it('offers a Player Start’s avatar at once, as its menu did', async () => {
    render(<Outliner />)
    const button = within(row('PlayerStart')).getByRole('button', { name: 'Ouvrir Runner' })

    fireEvent.click(button)

    await waitFor(() => expect(opened).toEqual([`files.open ${AVATAR}`]))
  })

  it('offers no picture inside a model the image editor refuses', async () => {
    render(<Outliner />)
    await within(row('Logo')).findByRole('button', { name: 'Ouvrir Car.glb › 2' })

    expect(within(row('Decal')).queryByRole('button', { name: /^Ouvrir/ })).toBeNull()
  })

  // One per row: going down the column raised a menu over each next row.
  it('opens the list of several on a click, never as the pointer crosses it', async () => {
    render(<Outliner />)
    const button = await within(row('Crate')).findByRole('button', {
      name: 'Ouvrir un fichier de l’acteur',
    })

    await userEvent.setup().hover(button)

    expect(screen.queryAllByRole('menuitem', { name: /Ouvrir Spin/ })).toHaveLength(0)
  })
})

describe('the files each row is handed', () => {
  // A save, an autosave or a folder made changes no path: every memoised row stays as it is.
  it('stays the same list while the project’s paths hold', async () => {
    const { result } = renderHook(() => useActorFiles())
    const files = () => result.current?.(crate)
    await waitFor(() => expect(files()).toHaveLength(2))
    const before = files()

    const fs = useProjectStore.getState().fs
    await act(async () => {
      await fs?.write('Scripts/Path.ts', 'export {}')
      await fs?.mkdir('Scripts')
      await new Promise(resolve => setTimeout(resolve, 100))
    })

    expect(files()).toBe(before)
  })

  // Before the files are read the avatar is offered; once they could not be, nothing vouches for it.
  it('offers a Player Start its avatar until the files could not be read, then not', async () => {
    const files = memoryFileSystem({ [AVATAR]: '{}' })
    let broken = false
    useProjectStore.setState({
      fs: watchedFileSystem({
        ...files,
        list: dir => (broken ? Promise.reject(new Error('unreadable')) : files.list(dir)),
      }),
    })
    broken = true
    const { result } = renderHook(() => useActorFiles())
    expect(result.current?.(start).map(file => file.path)).toEqual([AVATAR])

    await waitFor(() => expect(result.current?.(start)).toEqual([]))
  })
})
