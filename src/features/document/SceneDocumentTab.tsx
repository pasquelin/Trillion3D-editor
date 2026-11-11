import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { SceneView } from '@/features/viewport/LevelDocument'
import {
  sceneFailure,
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

/** The failure each file's tab has read its file again for, or seen its own reading end in, by
 *  level document: one more reading per failure. */
const answered = new Map<string, number>()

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

  // Asked for while neither held nor failed; the host says a failure in the log. A failure of its
  // own reading is one the tab has answered.
  useEffect(() => {
    if (opening !== 'reading') return
    void scene.open(path).catch(() => {
      const failure = sceneFailure(key)
      if (failure !== undefined) answered.set(key, failure)
    })
  }, [scene, path, key, opening])
  // Refused before its tab came (an agent's open): read once more as the tab comes, its file
  // perhaps fixed since without a word — once per failure, not at each return to the tab.
  useEffect(() => {
    const failure = sceneFailure(key)
    if (failure === undefined || answered.get(key) === failure) return
    answered.set(key, failure)
    void scene.open(path).catch(() => undefined)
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
