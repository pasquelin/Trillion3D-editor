// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { z } from 'zod'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, defineAction, registerActions } from '@/core/actions/registry'
import { createActor, createComponent, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { fireEvent, render, screen, waitFor, within } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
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
      }),
    ),
  })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [hero, crate, lamp, logo] })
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
})
