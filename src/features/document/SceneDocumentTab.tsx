import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { SceneView } from '@/features/viewport/LevelDocument'
import {
  sceneFailed,
  useSceneOpening,
  type SceneDocument,
  type SceneOpening,
} from './sceneDocument'

/** What the tab and the panels beside it say while its file is read, and once it could not be. */
const SCENE_DOCUMENT_SAID = {
  model: { reading: 'documents.model.reading', failed: 'documents.model.notOpened' },
  pawn: { reading: 'documents.pawn.reading', failed: 'documents.pawn.notOpened' },
} satisfies Record<SceneDocument['kind'], { reading: string; failed: string }>

/** What the tab, and the panels beside it, say of a scene not open: read still, or refused. */
export function SceneNotOpen({
  kind,
  opening,
}: {
  kind: SceneDocument['kind']
  opening: Exclude<SceneOpening, 'open'>
}) {
  const { t } = useTranslation()
  return <EmptyState icon={KIND_ICON[kind]} message={t(SCENE_DOCUMENT_SAID[kind][opening])} />
}

/**
 * The tab of a file opened as a level document (`sceneDocument`): its scene in the scene editor's
 * own view while the document is held, why not when it cannot be read — at first, or again once
 * its file changed (`reread`) into what it cannot read. A tab drawing over its view (`overlay`,
 * even nothing at times) stands the view in a frame of its own, so the view does not move as the
 * overlay comes and goes.
 */
export function SceneDocumentTab({
  scene,
  path,
  overlay,
}: {
  scene: SceneDocument
  path: string
  overlay?: ReactNode
}) {
  const key = scene.keyOf(path)
  const opening = useSceneOpening(key)

  // Asked for while neither held nor failed; the host says a failure in the log.
  useEffect(() => {
    if (opening === 'reading') void scene.open(path).catch(() => undefined)
  }, [scene, path, opening])
  // Refused before its tab came (an agent's open): asked once more as the tab comes, its file
  // perhaps fixed since without a word.
  useEffect(() => {
    if (sceneFailed(key)) void scene.open(path).catch(() => undefined)
  }, [scene, path, key])

  if (opening === 'open')
    return overlay === undefined ? (
      <SceneView document={key} />
    ) : (
      <div className="relative size-full min-h-0">
        <SceneView document={key} />
        {overlay}
      </div>
    )
  return <SceneNotOpen kind={scene.kind} opening={opening} />
}
