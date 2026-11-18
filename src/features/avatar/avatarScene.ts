import { z } from 'zod'
import { sceneDocument, studioLevel } from '@/features/document/sceneDocument'
import { AvatarFile, avatarFileOf } from '@/model/avatar'
import { levelDocumentState, avatarDocumentKey } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { readDocument } from '@/model/documentNames'

/**
 * The avatars open in tabs of their own (`sceneDocument`): each read once while it stays open, its
 * actors the level of its document, looked at as a model's tab looks at one — the scenes it is
 * spawned in having their own camera and sky. Refused, saying why, for a file that is no avatar.
 */
export const avatarScenes = sceneDocument({
  kind: 'avatar',
  read: async path => {
    const parsed = AvatarFile.safeParse(await readDocument(projectFs(), path))
    if (!parsed.success) throw new Error(`${path} is no avatar: ${z.prettifyError(parsed.error)}`)
    return studioLevel(parsed.data.name, parsed.data.actors)
  },
})

/** What the avatar `path` holds open, read as its file would be; undefined when it is not open. */
export function heldAvatar(path: string): AvatarFile | undefined {
  const level = levelDocumentState(avatarDocumentKey(path))?.level
  return level ? avatarFileOf(level.name, level.actors) : undefined
}
