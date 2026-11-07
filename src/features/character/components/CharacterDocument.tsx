import { mdiCropFree } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import { writeLog } from '@/stores/editor'
import { editorAssets } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'
import { characterViewOf, lookAt, registerCharacterPreview } from '../characterDocs'
import { createCharacterPreview } from '../characterPreview'
import { markDocumentModified, useFrontPath } from '@/features/shell/documents'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import type { CommandScope } from '@shared/domain/command'
import { profileEdits, useProfileEdits } from '../profileEdits'
import { CharacterNotifies } from './CharacterNotifies'

type Status = 'starting' | 'waiting' | 'ready' | 'unsupported' | 'failed'

/** The bar's one tool: put the whole character back in view. */
const TOOLS: ToolbarItem[] = [
  {
    id: 'frame',
    labelKey: 'character.document.frame',
    descriptionKey: 'character.document.frameHint',
    icon: mdiCropFree,
    acts: true,
    variant: 'header',
    tip: TIP_BOTTOM,
  },
]

const SCOPES: readonly CommandScope[] = ['global', 'scene']

/**
 * ⌘Z, ⇧⌘Z and ⌘S of the tab — its skeleton corrections and its motion's notifies share one
 * history — while it is in front, and its modified mark (unsaved corrections).
 */
function useCharacterKeys(path: string): void {
  const dirty = useProfileEdits(() => profileEdits.isDirty(path))
  useEffect(() => markDocumentModified('character', path, dirty), [dirty, path])
  const front = useFrontPath('character') === path
  const keys = useMemo(
    (): DocumentKeys => ({
      'scene.undo': { action: 'character.undo', input: { model: path } },
      'scene.redo': { action: 'character.redo', input: { model: path } },
      'level.save': { action: 'character.saveProfile', input: { model: path } },
    }),
    [path],
  )
  useDocumentKeys(front, path, SCOPES, keys)
}

/**
 * One character on its own tab — AI Desktop Studio's character workshop: the
 * compiled model alone on a floor, in a world of its own, playing the motion its Details look at
 * (its own clips, the library's, the project's, another model's), retargeted onto its skeleton,
 * and under it the motion's notifies on their timeline, a flag where each one fires.
 */
export function CharacterDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { preview, status: world } = usePreviewWorld(
    canvas,
    (engine, target) => createCharacterPreview(engine, target, path, editorAssets),
    [path],
  )
  const [model, setModel] = useState<'waiting' | 'ready' | 'failed'>('waiting')
  useCharacterKeys(path)

  useEffect(() => {
    if (!preview) return
    setModel('waiting')
    let gone = false
    let unregister = () => {}
    preview.ready
      .then(() => {
        if (gone) return
        unregister = registerCharacterPreview(preview)
        setModel('ready')
        // A world opened again after its tab stayed behind shows what the Details look at.
        const { source } = characterViewOf(path)
        if (source) void lookAt(path, source).catch(() => undefined)
      })
      .catch(error => {
        writeLog('error', 'engine', `${path}: ${messageOf(error)}`)
        if (!gone) setModel('failed')
      })
    return () => {
      gone = true
      unregister()
    }
  }, [preview, path])
  const status: Status = world === 'ready' ? model : world

  return (
    <div className="bg-monitor relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden">
      <div className="border-border bg-panel flex items-center gap-2 border-b px-1">
        <Toolbar
          orientation="horizontal"
          label={t('character.document.tools')}
          className="border-none bg-transparent p-0 shadow-none"
          tools={TOOLS}
          onTool={() => preview?.frame()}
        />
      </div>
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvas}
          aria-label={t('character.document.label')}
          className="absolute inset-0 size-full"
        />
        {status !== 'ready' && (
          <p
            role="status"
            className="text-muted absolute inset-0 m-0 flex items-center justify-center text-xs"
          >
            {t(`character.document.${status}`)}
          </p>
        )}
      </div>
      {status === 'ready' && <CharacterNotifies path={path} />}
    </div>
  )
}
