import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { markDocumentModified } from '@/features/shell/documents'
import { SceneView } from '@/features/viewport/LevelDocument'
import { documentIn, isDocumentDirty, useLevelStore } from '@/stores/level'
import type { SceneDocument } from './sceneDocument'

/** What the tab says while its file is read, and once it could not be. */
const SAID = {
  model: { reading: 'documents.model.reading', failed: 'documents.model.notOpened' },
  pawn: { reading: 'documents.pawn.reading', failed: 'documents.pawn.notOpened' },
} satisfies Record<SceneDocument['kind'], { reading: string; failed: string }>

/**
 * The tab of a file opened as a level document (`sceneDocument`): its scene in the scene editor's
 * own view while the document is held, why not when it cannot be read — at first, or again once
 * its file changed (`reread`) into what it cannot read. Its tab says when it holds edits its file
 * lacks, as a scene's does: its level's, or `modified` beyond them (a model's retarget
 * corrections, which its save files too). A tab drawing over its view (`overlay`, even nothing at
 * times) stands the view in a frame of its own, so the view does not move as the overlay comes
 * and goes.
 */
export function SceneDocumentTab({
  scene,
  path,
  modified = false,
  overlay,
}: {
  scene: SceneDocument
  path: string
  modified?: boolean
  overlay?: ReactNode
}) {
  const { t } = useTranslation()
  const { kind } = scene
  const key = scene.keyOf(path)
  // The store says whether it is open: a tab coming back to it draws it at once, and its view
  // stays up while a write from outside is read again in place (`reread`).
  const held = useLevelStore(state => documentIn(state, key) !== null)
  const failed = scene.useFailed(path)
  const opening = held ? 'open' : failed ? 'failed' : 'reading'
  const edited = useLevelStore(state => isDocumentDirty(state, key))
  const dirty = edited || modified
  useEffect(() => markDocumentModified(kind, path, dirty), [kind, path, dirty])

  // Asked for while neither held nor failed; the host says a failure in the log.
  useEffect(() => {
    if (!held && !failed) void scene.open(path).catch(() => undefined)
  }, [scene, path, held, failed])

  if (opening === 'open')
    return overlay === undefined ? (
      <SceneView document={key} />
    ) : (
      <div className="relative size-full min-h-0">
        <SceneView document={key} />
        {overlay}
      </div>
    )
  return (
    <EmptyState
      icon={KIND_ICON[kind]}
      message={t(opening === 'failed' ? SAID[kind].failed : SAID[kind].reading)}
    />
  )
}
