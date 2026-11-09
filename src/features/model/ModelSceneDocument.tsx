import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { SceneView } from '@/features/viewport/LevelDocument'
import { markDocumentModified } from '@/features/shell/documents'
import { isDocumentDirty, modelDocumentKey, useLevelStore } from '@/stores/level'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import { ModelDocument } from './ModelDocument'
import { openModelScene, type ModelOpening } from './modelScene'

/**
 * A model's tab: the model open as a scene, in the scene editor's own view; one with a skeleton
 * waits for its compile, then gives way to its character tab (`ModelDocument`).
 */
export function ModelSceneDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [opening, setOpening] = useState<ModelOpening | 'reading' | 'failed'>('reading')
  // Its tab says when the model holds edits its file lacks, as a scene's does.
  const dirty = useLevelStore(state => isDocumentDirty(state, modelDocumentKey(path)))
  useEffect(() => markDocumentModified('model', path, dirty), [path, dirty])

  useEffect(() => {
    let gone = false
    openModelScene(path).then(
      opened => !gone && setOpening(opened),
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
  if (opening === 'skeleton') return <ModelDocument path={path} />
  return (
    <EmptyState
      icon={KIND_ICON.model}
      message={t(opening === 'failed' ? 'documents.model.notOpened' : 'documents.model.reading')}
    />
  )
}
