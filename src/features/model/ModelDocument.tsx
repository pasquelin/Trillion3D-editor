import { mdiCropFree } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { messageOf } from '@shared/guards'
import { EmptyState } from '@/components/EmptyState'
import { PANE_TOOLBAR } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { compiledModelOf } from '@/features/compile/compiledModelOf'
import { KIND_ICON } from '@/features/content/kindStyle'
import { editorAssets } from '@/vfs/projectUrls'
import { createModelPreview } from '@/engine/modelPreview'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import { writeLog } from '@/stores/editor'

/** The one tool: put the whole model back in view. */
const TOOLS: ToolbarItem[] = [
  {
    id: 'frame',
    labelKey: 'character.document.frame',
    descriptionKey: 'documents.model.frameHint',
    icon: mdiCropFree,
    acts: true,
    tip: TIP_RIGHT,
  },
]

/**
 * A 3D model on its own tab: seen alone on a floor and turned with the pointer. Opened by its
 * source file. The engine draws compiled models only, so the compile its download started is waited
 * for, or one is started; nothing joins the scene.
 */
export function ModelDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [compiled, setCompiled] = useState<{ source: string; manifest: string | null } | null>(null)

  useEffect(() => {
    let gone = false
    void compiledModelOf(path)
      .catch(() => null)
      .then(manifest => {
        if (!gone) setCompiled({ source: path, manifest })
      })
    return () => {
      gone = true
    }
  }, [path])

  if (compiled?.source !== path)
    return <EmptyState icon={KIND_ICON.model} message={t('documents.model.compiling')} />
  if (compiled.manifest === null)
    return <EmptyState icon={KIND_ICON.model} message={t('documents.model.notCompiled')} />
  return <ModelStage manifest={compiled.manifest} />
}

type ModelStatus = 'waiting' | 'ready' | 'failed'

function ModelStage({ manifest }: { manifest: string }) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { preview, status: world } = usePreviewWorld(
    canvas,
    (engine, target) => createModelPreview(engine, target, manifest, editorAssets),
    [manifest],
  )
  const [model, setModel] = useState<ModelStatus>('waiting')

  useEffect(() => {
    if (!preview) return
    setModel('waiting')
    let gone = false
    preview.ready
      .then(() => {
        if (!gone) setModel('ready')
      })
      .catch((error: unknown) => {
        writeLog('error', 'engine', `${manifest}: ${messageOf(error)}`)
        if (!gone) setModel('failed')
      })
    return () => {
      gone = true
    }
  }, [preview, manifest])

  const words = {
    starting: t('character.document.starting'),
    unsupported: t('character.document.unsupported'),
    waiting: t('documents.model.waiting'),
    failed: t('documents.model.failed'),
    ready: '',
  }
  const status = world === 'ready' ? model : world

  return (
    <div className="bg-monitor relative size-full min-h-0 min-w-0 overflow-hidden">
      <canvas
        ref={canvas}
        aria-label={t('documents.model.label')}
        className="absolute inset-0 size-full"
      />
      <Toolbar
        className={PANE_TOOLBAR}
        label={t('documents.model.tools')}
        tools={TOOLS}
        onTool={() => preview?.frame()}
      />
      {status !== 'ready' && (
        <p
          role="status"
          className="text-muted absolute inset-0 m-0 flex items-center justify-center text-xs"
        >
          {words[status]}
        </p>
      )}
    </div>
  )
}
