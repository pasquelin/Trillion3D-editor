// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { ContentMenuRows } from './ContentMenuRows'
import type { ListedEntry } from './fileOps'

const PICTURE: ListedEntry = {
  path: 'Materials/Rust_color.png',
  name: 'Rust_color.png',
  kind: 'file',
  asset: 'texture',
  size: 1,
  modified: 1,
}
const FILM: ListedEntry = { ...PICTURE, path: 'Video/a.mp4', name: 'a.mp4', asset: 'video' }
const SKY: ListedEntry = {
  ...PICTURE,
  path: 'Skyboxes/Dusk.gltf',
  name: 'Dusk.gltf',
  asset: 'skybox',
}
/** A `.gltf` outside the skyboxes folder: a model, whatever it was made as. */
const MODEL: ListedEntry = {
  ...PICTURE,
  path: 'Models/Dusk.gltf',
  name: 'Dusk.gltf',
  asset: 'model',
}

const mesh = createActor('mesh')
const light = createActor('light')
/** A mesh, narrowed: `createActor` answers any kind. */
function meshActor(): ActorOf<'mesh'> {
  const made = createActor('mesh')
  if (made.kind !== 'mesh') throw new Error('createActor made no mesh')
  return made
}
const worn: ActorOf<'mesh'> = { ...meshActor(), materialFile: 'Materials/Rust.mtlx' }

beforeAll(() => registerActions(LEVEL_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({
    project: null,
    fs: memoryFileSystem({}),
    roles: { ...DEFAULT_ROLE_PATHS },
  })
  closeLevel()
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [mesh, light, worn] })
})

/** The rows of « Envoyer vers », opened as the pointer opens them. */
async function sendTo(entry: ListedEntry) {
  render(
    <ContentMenuRows
      target={{ folder: 'Materials', entries: [entry], creates: false }}
      onClose={() => {}}
    />,
  )
  await userEvent.click(screen.getByRole('menuitem', { name: /Envoyer vers/ }))
}

const baseColour = () => screen.getByRole('menuitem', { name: 'Utiliser comme couleur de base' })
const behind = () => screen.getByRole('menuitem', { name: 'Mettre derrière la scène' })
const OPEN_SKY = { name: 'Mettre dans le ciel ouvert' }
const settings = () => useLevelStore.getState().level?.settings

describe('« Mettre derrière la scène »', () => {
  it.each([
    ['a picture', PICTURE],
    ['a 360° video', FILM],
    ['a sky document', SKY],
  ])('hangs %s behind the open scene, in one undo step', async (_case, entry) => {
    await sendTo(entry)

    expect(behind().getAttribute('aria-disabled')).toBeNull()
    await userEvent.click(behind())

    await waitFor(() => expect(settings()?.skybox).toBe(entry.path))
    expect(useLevelStore.getState().history.past).toHaveLength(1)
  })

  // `withSkyParts`: under a physical sky, the picture goes behind its clouds and fog.
  it('leaves the physical sky drawn over the picture', async () => {
    await sendTo(PICTURE)
    await userEvent.click(behind())

    await waitFor(() => expect(settings()?.skybox).toBe(PICTURE.path))
    expect(settings()?.sky).toBe(true)
  })

  it('comes first, before the sky being edited', async () => {
    await sendTo(PICTURE)

    const after = behind().compareDocumentPosition(screen.getByRole('menuitem', OPEN_SKY))
    expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is greyed, saying why, without a scene open', async () => {
    closeLevel()
    await sendTo(PICTURE)

    expect(behind().getAttribute('aria-disabled')).toBe('true')
    expect(behind().getAttribute('data-tooltip-content')).toMatch(/Ouvrez d’abord une scène/)
  })

  it('is greyed, saying why, for a .gltf that cannot hang, and the only row offered', async () => {
    await sendTo(MODEL)

    expect(behind().getAttribute('aria-disabled')).toBe('true')
    expect(behind().getAttribute('data-tooltip-content')).toMatch(
      /Seul un \.gltf rangé dans Skyboxes est un ciel/,
    )
    expect(screen.queryByRole('menuitem', OPEN_SKY)).toBeNull()
  })

  // A sky document is no sky's picture, and a double-click already opens it.
  it('is the one row of a sky document', async () => {
    await sendTo(SKY)

    expect(screen.queryByRole('menuitem', OPEN_SKY)).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Ouvrir comme ciel' })).toBeNull()
  })
})

describe('« Mettre dans le ciel ouvert »', () => {
  it('is greyed without a sky open for editing, pointing at the scene instead', async () => {
    await sendTo(PICTURE)

    const row = screen.getByRole('menuitem', OPEN_SKY)
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.getAttribute('data-tooltip-content')).toMatch(
      /Aucun ciel n’est ouvert en édition.*« Mettre derrière la scène »/,
    )
    expect(screen.queryByRole('menuitem', { name: /Utiliser comme ciel/ })).toBeNull()
  })
})

describe('the submenus of one menu', () => {
  const sky = OPEN_SKY
  const newCollection = { name: /Nouvelle collection/ }

  function menu() {
    render(
      <ContentMenuRows
        target={{ folder: 'Materials', entries: [PICTURE], creates: false }}
        onClose={() => {}}
      />,
    )
  }
  const hover = (name: RegExp) => userEvent.hover(screen.getByRole('menuitem', { name }))

  it('opens one at a time: the next takes the place of the one open', async () => {
    menu()

    await hover(/Envoyer vers/)
    await screen.findByRole('menuitem', sky)
    await hover(/Ajouter à la collection/)

    await screen.findByRole('menuitem', newCollection)
    expect(screen.queryByRole('menuitem', sky)).toBeNull()
  })

  it('closes when the pointer comes onto a plain row', async () => {
    menu()

    await hover(/Envoyer vers/)
    await screen.findByRole('menuitem', sky)
    await hover(/Mettre à la corbeille/)

    await waitFor(() => expect(screen.queryByRole('menuitem', sky)).toBeNull())
  })
})

describe('« Utiliser comme couleur de base »', () => {
  it('lays the picture on the selected mesh’s own material, in one undo step', async () => {
    useLevelStore.setState({ selection: [mesh.id] })
    await sendTo(PICTURE)

    expect(baseColour().getAttribute('aria-disabled')).toBeNull()
    await userEvent.click(baseColour())

    await waitFor(() => {
      const held = useLevelStore.getState().level?.actors.find(actor => actor.id === mesh.id)
      expect(held?.kind === 'mesh' && held.material.map).toBe('Materials/Rust_color.png')
    })
    expect(useLevelStore.getState().history.past).toHaveLength(1)
  })

  it.each([
    ['nothing is selected', [], /Aucun maillage n’est sélectionné/],
    ['the selection holds no mesh', [light.id], /ne contient aucun maillage/],
    ['the mesh wears a material file', [worn.id], /matière de fichier/],
  ])('is greyed, saying why, when %s', async (_case, selection, why) => {
    useLevelStore.setState({ selection })
    await sendTo(PICTURE)

    expect(baseColour().getAttribute('aria-disabled')).toBe('true')
    expect(baseColour().getAttribute('data-tooltip-content')).toMatch(why)
  })

  // ADS's `PICTURES`: a film colours no material.
  it('is not offered for a video', async () => {
    useLevelStore.setState({ selection: [mesh.id] })
    await sendTo(FILM)

    expect(screen.queryByRole('menuitem', { name: 'Utiliser comme couleur de base' })).toBeNull()
  })
})

describe('« Envoyer vers » while the project switches the sky off', () => {
  beforeEach(() => useProjectStore.setState({ project: projectOfModules({ sky: false }) }))

  // A picture still colours a mesh; nothing is hung behind the scene nor put in a sky.
  it('offers a picture nothing of a sky, its base colour kept', async () => {
    await sendTo(PICTURE)

    expect(baseColour()).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Mettre derrière la scène' })).toBeNull()
    expect(screen.queryByRole('menuitem', OPEN_SKY)).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Ouvrir comme ciel' })).toBeNull()
  })

  // A sky document goes nowhere but behind a scene, which the sky alone draws.
  it('is not offered for a sky document', () => {
    render(
      <ContentMenuRows
        target={{ folder: 'Skyboxes', entries: [SKY], creates: false }}
        onClose={() => {}}
      />,
    )

    expect(screen.queryByRole('menuitem', { name: /Envoyer vers/ })).toBeNull()
  })
})
