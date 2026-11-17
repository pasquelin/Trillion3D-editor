// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { closeLevelDocuments, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ContentMenuRows } from './ContentMenuRows'
import type { ListedEntry } from './fileOps'

const AVATAR = 'Avatars/Runner.avatar.json'

const entry = (path: string, asset: ListedEntry['asset']): ListedEntry => ({
  path,
  name: path,
  kind: 'file',
  asset,
  size: 1,
  modified: 1,
})

/** A mesh of a model open as a scene, its map a picture inside the model's file. */
const mesh = meshActor('box', 'Logo')
const logo: Actor = { ...mesh, material: { ...mesh.material, map: 'Models/Car.glb#images/2.png' } }

beforeEach(() => {
  useProjectStore.setState({
    fs: memoryFileSystem({}),
    roles: { ...DEFAULT_ROLE_PATHS },
    project: null,
  })
  const level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', {
    ...level,
    actors: [createActor('playerStart'), logo],
    settings: { ...level.settings, player: { ...level.settings.player, avatar: AVATAR } },
  })
})

afterEach(() => closeLevelDocuments())

const selectUsing = (path: string, asset: ListedEntry['asset']) => {
  render(
    <ContentMenuRows
      target={{ folder: '', entries: [entry(path, asset)], creates: false }}
      onClose={() => {}}
    />,
  )
  return screen.getByRole('menuitem', { name: /Sélectionner les acteurs qui l’utilisent/ })
}

// The row greys by the rule level.selectUsing selects by: one rule, said before the click.
describe('« Sélectionner les acteurs qui l’utilisent »', () => {
  it('offers a model a mesh wears a picture of', () => {
    expect(selectUsing('Models/Car.glb', 'model').getAttribute('aria-disabled')).toBeNull()
  })

  it('offers the avatar the scene spawns at its Player Start', () => {
    expect(selectUsing(AVATAR, 'avatar').getAttribute('aria-disabled')).toBeNull()
  })

  it('is greyed for a file no actor uses', () => {
    expect(selectUsing('Audio/hit.wav', 'audio').getAttribute('aria-disabled')).toBe('true')
  })
})
