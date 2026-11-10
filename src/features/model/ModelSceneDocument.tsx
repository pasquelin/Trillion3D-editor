import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { SceneView } from '@/features/viewport/LevelDocument'
import { markDocumentModified } from '@/features/shell/documents'
import { isDocumentDirty, modelDocumentKey, useLevelStore } from '@/stores/level'
import { useEditorStore, writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import { AnimationMode } from '@/features/character/components/AnimationMode'
import { showsBones } from '@/features/viewport/documentModes'
import { openModelScene } from './modelScene'
import { useModelSkeleton } from './modelSkeleton'
import { profileEdits, useProfileEdits } from '@/features/character/profileEdits'

/** A model's tab: the model open as a scene, its skeleton's bones among its actors, in the scene
 *  editor's own view. */
export function ModelSceneDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [opening, setOpening] = useState<'scene' | 'reading' | 'failed'>('reading')
  // Its tab says when the model holds edits its file lacks, as a scene's does: its own, or the
  // retarget corrections of its Animation mode, which its save files too.
  const edited = useLevelStore(state => isDocumentDirty(state, modelDocumentKey(path)))
  const profiled = useProfileEdits(() => profileEdits.isDirty(path))
  const dirty = edited || profiled
  const mode = useEditorStore(state => state.mode)
  useModelSkeleton(path, showsBones(mode))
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

  if (opening === 'scene')
    return (
      <div className="relative size-full min-h-0">
        <SceneView document={modelDocumentKey(path)} />
        {/* Its Animation mode's transport, over the view (the motions are its panel, the
            retarget and the notifies its Details). */}
        {mode === 'animation' && <AnimationMode path={path} />}
      </div>
    )
  return (
    <EmptyState
      icon={KIND_ICON.model}
      message={t(opening === 'failed' ? 'documents.model.notOpened' : 'documents.model.reading')}
    />
  )
}
