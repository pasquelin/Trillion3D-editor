import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { SceneView } from '@/features/viewport/LevelDocument'
import { markDocumentModified } from '@/features/shell/documents'
import { isDocumentDirty, modelDocumentKey, useLevelStore } from '@/stores/level'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import { openModelScene } from './modelScene'

/** A model's tab: the model open as a scene, its skeleton's bones among its actors, in the scene
 *  editor's own view. */
export function ModelSceneDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [opening, setOpening] = useState<'scene' | 'reading' | 'failed'>('reading')
  // Its tab says when the model holds edits its file lacks, as a scene's does.
  const dirty = useLevelStore(state => isDocumentDirty(state, modelDocumentKey(path)))
  useEffect(() => markDocumentModified('model', path, dirty), [path, dirty])

  useEffect(() => {
    let gone = false
    openModelScene(path).then(
      () => !gone && setOpening('scene'),
      (error: unknown) => {
        writeLog('error', 'model', `${path}: ${messageOf(error)}`)
        if (!gone) setOpening('failed')
      },
    )
    return () => {
      gone = true
    }
  }, [path])

  if (opening === 'scene') return <SceneView document={modelDocumentKey(path)} />
  return (
    <EmptyState
      icon={KIND_ICON.model}
      message={t(opening === 'failed' ? 'documents.model.notOpened' : 'documents.model.reading')}
    />
  )
}
