import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { GameMode } from '@/model/gameMode'
import type { Level } from '@/model/level'
import { avatarFileOf, avatarText, spawnedAvatarOf } from '@/model/avatar'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { editorAssets } from '@/vfs/projectUrls'
import type { FileSystem } from '@/vfs/types'
import { previewedLevel } from './avatarPreview'

const HERO = 'Avatars/Hero.avatar.json'
const OTHER = 'Avatars/Other.avatar.json'
const GAME: GameMode = { player: { mode: 'thirdPerson', avatar: HERO } }

const avatarNamed = (name: string) =>
  avatarText(avatarFileOf(name, [createActor('group', { name })]))
const HERO_TEXT = avatarNamed('Hero')
const scene: Level = { ...emptyLevel('Main'), actors: [{ ...createActor('playerStart'), id: 's' }] }
const rootName = (level: Level) => spawnedAvatarOf(level, 's')?.name

let fs: FileSystem

beforeEach(() => {
  // Watched, as the editor's is: the preview hears what is written.
  fs = watchedFileSystem(memoryFileSystem({ [HERO]: HERO_TEXT, [OTHER]: avatarNamed('Other') }))
  useProjectStore.setState({ fs })
})

/** The scene as its view shows it, once the avatar's reading has landed. */
const shownOnceRead = async (game: GameMode = GAME): Promise<Level> => {
  previewedLevel(scene, game)
  // The first reading loads the documents' kinds (`editorAssets.read`): given time.
  await vi.waitFor(() => expect(previewedLevel(scene, game)).not.toBe(scene), { timeout: 10_000 })
  return previewedLevel(scene, game)
}

describe('the avatar a scene’s view shows at its start', () => {
  it('is read once, and kept the same object while neither the scene nor its file changes', async () => {
    const shown = await shownOnceRead()
    expect(rootName(shown)).toBe('Hero')
    expect(previewedLevel(scene, GAME)).toBe(shown)
    // Written again as it was: read again, and nothing new to draw.
    const reads = vi.spyOn(editorAssets, 'read')
    try {
      await fs.write(HERO, HERO_TEXT)
      await reads.mock.results[0]?.value
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(reads).toHaveBeenCalledOnce()
      expect(previewedLevel(scene, GAME)).toBe(shown)
    } finally {
      reads.mockRestore()
    }
  })

  it('reads again only the avatar written, the old one shown until the new one lands', async () => {
    await shownOnceRead()
    await shownOnceRead({ player: { mode: 'thirdPerson', avatar: OTHER } })
    const reads = vi.spyOn(editorAssets, 'read')
    try {
      await fs.write(HERO, avatarNamed('Renamed'))
      // Still the avatar last read while the write is read.
      expect(rootName(previewedLevel(scene, GAME))).toBe('Hero')
      await vi.waitFor(() => expect(rootName(previewedLevel(scene, GAME))).toBe('Renamed'))
      expect(reads.mock.calls.map(([path]) => path)).toEqual([HERO])
    } finally {
      reads.mockRestore()
    }
  })
})
