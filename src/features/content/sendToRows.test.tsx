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
  useProjectStore.setState({ fs: memoryFileSystem({}), roles: { ...DEFAULT_ROLE_PATHS } })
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
