import type { TFunction } from 'i18next'
import { useMemo } from 'react'
import { messageOf } from '@shared/guards'
import { assetNameOf } from '@/components/AssetField/assetChoice'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { act } from '@/core/actions/registry'
import { cachedOn } from '@/engines/core/cachedOn'
import { actorFiles, startPawnOf } from '@/features/content/actorFiles'
import { KIND_ICON } from '@/features/content/kindStyle'
import { OPENABLE } from '@/features/document/documentKinds'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useFilesAnswer } from '@/hooks/useFilesAnswer'
import type { Actor } from '@/model/level'
import { modelImageTitle } from '@/model/modelImage'
import type { AssetKind } from '@/model/project'
import { projectAssetsNow, referenceKindOf, type ProjectAssets } from '@/project/references'
import { writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useOpenGameMode } from '@/stores/project'

/** A file an actor is made of that a tab opens: what its Outliner row offers to open. */
export type ActorFile = {
  /** The asset: a file, or a compiled model's folder. */
  path: string
  kind: AssetKind
  /** A compiled model, which `model.open` opens: `files.open` would only show its folder. */
  compiled: boolean
}

const NO_FILES: readonly ActorFile[] = []

/** Those of an actor's files a tab opens, each with its kind. */
function openableFiles(assets: ProjectAssets, paths: readonly string[]): readonly ActorFile[] {
  const files = paths.flatMap(path => {
    const kind = referenceKindOf(assets, path)
    if (kind === 'project' || !OPENABLE.includes(kind)) return []
    return [{ path, kind, compiled: assets.models.includes(path) }]
  })
  return files.length ? files : NO_FILES
}

/**
 * Each actor's files a tab opens, by the rule ⌘B follows (`actorFiles`), over the project's assets
 * read again once its files settle. Asked by each row drawn, and kept per actor while the assets
 * and the scene's pawn hold: an actor keeps its identity through every edit that does not touch
 * it, so its row is handed the same list and redraws nothing.
 */
export function useActorFiles(): (actor: Actor) => readonly ActorFile[] {
  const assets = useFilesAnswer<ProjectAssets | null>(projectAssetsNow, {
    none: null,
    failed: error => writeLog('error', 'outliner', messageOf(error)),
  })
  const game = useOpenGameMode()
  // The pawn's path alone: a slider dragged in the scene's settings changes them every frame.
  const pawn = useLevelStore(state =>
    state.level ? startPawnOf(game, state.level.settings) : undefined,
  )
  return useMemo(() => {
    if (!assets) return () => NO_FILES
    const kept = new WeakMap<Actor, readonly ActorFile[]>()
    return (actor: Actor) =>
      cachedOn(kept, actor, () => openableFiles(assets, actorFiles(assets, actor, pawn)))
  }, [assets, pawn])
}

/**
 * « Ouvrir Hero », and what that file is and where: the words of its row and of the button. A
 * picture inside a model is named as its tab is, `Hero.glb › 2`.
 */
export function actorFileWords(file: ActorFile, t: TFunction): { label: string; hint: string } {
  const name = modelImageTitle(file.path) ?? assetNameOf(file.path)
  return {
    label: t('inspector.startPawnOpen', { name }),
    hint: t('outliner.openFileHint', { kind: t(`content.kinds.${file.kind}`), path: file.path }),
  }
}

/** Opens one, as a double-click in the Content Browser does; a picture inside a model in its tab. */
export function openActorFile(file: ActorFile): void {
  if (file.compiled) act('model.open', { model: file.path }, 'ui')
  else act('files.open', { path: file.path }, 'ui')
}

/** A row per file, « Ouvrir X »: the context menu's first rows, and the button's menu. */
export function actorFileRows(files: readonly ActorFile[], t: TFunction): MenuRowSpec[] {
  return files.map(file => {
    const { label, hint } = actorFileWords(file, t)
    return closingRow(
      { key: `open:${file.path}`, icon: KIND_ICON[file.kind], label, tip: HINT_RIGHT(hint) },
      () => openActorFile(file),
    )
  })
}
