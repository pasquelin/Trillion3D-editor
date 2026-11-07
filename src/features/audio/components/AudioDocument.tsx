import { useEffect } from 'react'
import type { CommandScope } from '@shared/domain/command'
import { documentId, markDocumentModified, useFrontDocument } from '@/features/shell/documents'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import { audioEdits, useAudioEdits } from '../audioEdits'
import { TakeEditor } from './TakeEditor/TakeEditor'

export type AudioDocumentProps = { path: string }

const SCOPES: readonly CommandScope[] = ['global', 'scene']

/** ⌘Z and ⇧⌘Z of the take, the level's history not reached — what `useFileDocument` binds. */
const KEYS: DocumentKeys = {
  'scene.undo': { action: 'audio.undo' },
  'scene.redo': { action: 'audio.redo' },
}

/**
 * A sound file of the project in the centre — AI Desktop Studio's audio document without its
 * montage, which in this editor is the Sequencer: the take editor alone, the take being the file.
 * The inset belongs to the column, as ADS's pair wears it.
 */
export function AudioDocument({ path }: AudioDocumentProps) {
  const front = useFrontDocument(state => state.id) === documentId('audio', path)
  const dirty = useAudioEdits(() => audioEdits.isDirty(path))
  useEffect(() => markDocumentModified('audio', path, dirty), [dirty, path])
  useDocumentKeys(front, path, SCOPES, KEYS)

  return (
    <div className="flex h-full min-h-0 flex-col p-(--sc-gutter)">
      <TakeEditor path={path} />
    </div>
  )
}
