import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { KIND_ICON } from '@/features/content/kindStyle'
import { markDocumentModified } from '@/features/shell/documents'
import { SceneView } from '@/features/viewport/LevelDocument'
import { isDocumentDirty, pawnDocumentKey, useLevelStore } from '@/stores/level'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'
import { openPawnScene } from './pawnScene'

/** A pawn's tab: its actors in the scene editor's own view, as a model open as a scene is shown. */
export function PawnDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [opening, setOpening] = useState<'reading' | 'open' | 'failed'>('reading')
  // Its tab says when the pawn holds edits its file lacks, as a scene's does.
  const dirty = useLevelStore(state => isDocumentDirty(state, pawnDocumentKey(path)))
  useEffect(() => markDocumentModified('pawn', path, dirty), [path, dirty])

  useEffect(() => {
    let gone = false
    openPawnScene(path).then(
      () => !gone && setOpening('open'),
      (error: unknown) => {
        writeLog('error', 'pawn', `${path}: ${messageOf(error)}`)
        if (!gone) setOpening('failed')
      },
    )
    return () => {
      gone = true
    }
  }, [path])

  if (opening === 'open') return <SceneView document={pawnDocumentKey(path)} />
  return (
    <EmptyState
      icon={KIND_ICON.pawn}
      message={t(opening === 'failed' ? 'documents.pawn.notOpened' : 'documents.pawn.reading')}
    />
  )
}
