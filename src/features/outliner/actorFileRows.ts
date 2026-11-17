import type { TFunction } from 'i18next'
import { useMemo, useState } from 'react'
import { sameOrder } from '@shared/collections'
import { isUnder } from '@shared/domain/folder'
import { INDEX_FOLDER } from '@shared/domain/project'
import { messageOf } from '@shared/guards'
import { assetNameOf } from '@/components/AssetField/assetChoice'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { cachedOn } from '@/engines/core/cachedOn'
import { actorFiles, startAvatarOf } from '@/features/content/actorFiles'
import { openProjectAsset } from '@/features/content/contentCommands'
import { KIND_ICON } from '@/features/content/kindStyle'
import { OPENABLE } from '@/features/document/documentKinds'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import type { Actor } from '@/model/level'
import { kindRefusal, modelImageOf, modelImageTitle } from '@/model/modelImage'
import { assetKindOf, type AssetKind } from '@/model/project'
import { projectAssetsNow, referenceKindOf, type ProjectAssets } from '@/project/references'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useOpenGameMode, useProjectStore } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'

/** A file an actor is made of that a tab opens: what its Outliner row offers to open. */
export type ActorFile = {
  /** The asset: a file, or a compiled model's folder. */
  path: string
  kind: AssetKind
  /** A compiled model's folder, which opens in its own tab (`openProjectAsset`). */
  compiled: boolean
}

const NO_FILES: readonly ActorFile[] = []

/** A picture inside a model the image editor refuses by its kind: a KTX2, a DDS (`kindRefusal`). */
function refusedPicture(path: string): boolean {
  const image = modelImageOf(path)
  return image !== null && kindRefusal(image.mime) !== null
}

/**
 * Those of an actor's files a tab opens, each with its kind. `assets` null, not read yet: the one
 * file known is a Player Start's avatar, of its own kind.
 */
function openableFiles(
  assets: ProjectAssets | null,
  paths: readonly string[],
): readonly ActorFile[] {
  const files = paths.flatMap(path => {
    const kind = assets ? referenceKindOf(assets, path) : assetKindOf(path)
    if (kind === 'project' || !OPENABLE.includes(kind) || refusedPicture(path)) return []
    return [{ path, kind, compiled: assets?.models.includes(path) ?? false }]
  })
  return files.length ? files : NO_FILES
}

/**
 * Whether two readings of the project hold the same paths and models, all a row's files depend
 * on: a save, an autosave, a picture drawn then redraw no row.
 */
function samePaths(held: ProjectAssets | null, next: ProjectAssets | null): boolean {
  if (held === next) return true
  if (!held || !next) return false
  const { files } = next
  return (
    sameOrder(held.models, next.models) &&
    held.files.size === files.size &&
    [...held.files.keys()].every(path => files.has(path))
  )
}

/**
 * Each actor's files a tab opens, by the rule ⌘B follows (`actorFiles`), over the project's assets
 * read again once a file is made, moved or thrown away. Asked by each row drawn, and kept per
 * actor while the assets hold — a Player Start's while the scene's avatar holds too: an actor keeps
 * its identity through every edit that does not touch it, so its row is handed the same list and
 * redraws nothing. A Player Start offers its avatar before the files are read.
 */
export function useActorFiles(): (actor: Actor) => readonly ActorFile[] {
  // The project whose files could not be read: its start offers no avatar it cannot vouch for.
  const [unread, setUnread] = useState<FileSystem | null>(null)
  const fs = useProjectStore(state => state.fs)
  const assets: ProjectAssets | null = useFilesAnswer<ProjectAssets | null>(projectAssetsNow, {
    none: null,
    failed: (error, from) => {
      writeLog('error', 'outliner', messageOf(error))
      setUnread(from)
    },
    // A write over a file the answer holds makes no path, nor does any in the index (thumbnails,
    // caches): read again for one made, moved or thrown away alone.
    touches: ({ path, kind }): boolean =>
      !isUnder(path, INDEX_FOLDER) && (kind !== 'write' || !assets?.files.has(path)),
    same: samePaths,
  })
  const game = useOpenGameMode()
  // The avatar's path alone: a slider dragged in the scene's settings changes them every frame.
  const named = useLevelStore(state =>
    state.level ? startAvatarOf(game, state.level.settings) : undefined,
  )
  const avatar = assets === null && unread === fs ? undefined : named
  const kept = useMemo(() => new WeakMap<Actor, readonly ActorFile[]>(), [assets])
  return useMemo(() => {
    // Another avatar changes the starts' files alone: every other row keeps its list.
    const starts = new WeakMap<Actor, readonly ActorFile[]>()
    return (actor: Actor) => {
      const start = actor.kind === 'playerStart'
      return cachedOn(start ? starts : kept, actor, () =>
        openableFiles(assets, actorFiles(assets, actor, start ? avatar : undefined)),
      )
    }
  }, [assets, kept, avatar])
}

/**
 * « Ouvrir Hero », and what that file is and where: the words of its row and of the button. A
 * picture inside a model is named as its tab is, `Hero.glb › 2`.
 */
export function actorFileWords(file: ActorFile, t: TFunction): { label: string; hint: string } {
  const name = modelImageTitle(file.path) ?? assetNameOf(file.path)
  return {
    label: t('inspector.startAvatarOpen', { name }),
    hint: t('outliner.openFileHint', { kind: t(`content.kinds.${file.kind}`), path: file.path }),
  }
}

/**
 * A row per file, « Ouvrir X »: the context menu's first rows, and the button's menu. Each opens
 * its file as a double-click in the Content Browser does (`openProjectAsset`).
 */
export function actorFileRows(files: readonly ActorFile[], t: TFunction): MenuRowSpec[] {
  return files.map(file => {
    const { label, hint } = actorFileWords(file, t)
    return closingRow(
      { key: `open:${file.path}`, icon: KIND_ICON[file.kind], label, tip: HINT_RIGHT(hint) },
      () => void openProjectAsset(file.path, file.compiled),
    )
  })
}
