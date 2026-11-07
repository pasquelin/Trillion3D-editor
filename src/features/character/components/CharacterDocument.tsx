import { mdiCropFree, mdiRun } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PANE_TOOLBAR } from '@/components/styles'
import { act } from '@/core/actions/registry'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { usePreviewWorld } from '@/hooks/usePreviewWorld'
import { useLastCompile } from '@/features/compile/compileStore'
import { useDialogStore } from '@/features/shell/dialogStore'
import { writeLog } from '@/stores/editor'
import { editorAssets } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'
import {
  characterViewOf,
  lookAt,
  modelInfoOf,
  patchView,
  registerCharacterPreview,
  useCharacterView,
} from '../characterDocs'
import { animationWaitsOn } from '../characterNeeds'
import { CHARACTER_KEY_SCOPES, characterKeys } from '../characterKeys'
import { createCharacterPreview } from '../characterPreview'
import { markDocumentModified, useFrontPath } from '@/features/shell/documents'
import { useDocumentKeys } from '@/hooks/useDocumentKeys'
import { materialEdits, useMaterialEdits } from '../materialEdits'
import { profileEdits, useProfileEdits } from '../profileEdits'
import { ENGINE_CANVAS } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'

type Status = 'starting' | 'waiting' | 'ready' | 'unsupported' | 'failed'

/** Puts the whole character back in view. */
const FRAME: ToolbarItem = {
  id: 'frame',
  labelKey: 'character.document.frame',
  descriptionKey: 'character.document.frameHint',
  icon: mdiCropFree,
  acts: true,
  tip: TIP_RIGHT,
}

/** The window of its motions. */
const ANIMATION: ToolbarItem = {
  id: 'animation',
  labelKey: 'character.window.open',
  descriptionKey: 'character.window.openHint',
  icon: mdiRun,
  acts: true,
  tip: TIP_RIGHT,
}

/**
 * The last compile its tab shows. Not while its Animation window stands: that window draws on the
 * world, and goes with it. It shows once the window is closed.
 */
function useShownCompile(path: string): number {
  const compiled = useLastCompile(path)
  const windowOpen = useDialogStore(state =>
    state.stack.some(item => item.kind === 'characterAnimation' && item.path === path),
  )
  const shown = useRef(compiled)
  if (!windowOpen) shown.current = compiled
  return shown.current
}

/**
 * ⌘Z, ⇧⌘Z and ⌘S of the tab — its skeleton corrections, its materials and its motion's notifies
 * share one history — while it is in front, and its modified mark (unsaved corrections or materials).
 */
function useCharacterKeys(path: string): void {
  const corrected = useProfileEdits(() => profileEdits.isDirty(path))
  const repainted = useMaterialEdits(() => materialEdits.isDirty(path))
  const dirty = corrected || repainted
  useEffect(() => markDocumentModified('character', path, dirty), [dirty, path])
  const front = useFrontPath('character') === path
  const keys = useMemo(() => characterKeys(path), [path])
  useDocumentKeys(front, path, CHARACTER_KEY_SCOPES, keys)
}

/**
 * One character on its own tab: the compiled model alone on a floor, in a world of its own, and
 * the tool of the window where its motions are chosen and played (`CharacterAnimationWindow`),
 * there only when it has something to play.
 */
export function CharacterDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const compiled = useShownCompile(path)
  const { preview, status: world } = usePreviewWorld(
    canvas,
    (engine, target) => createCharacterPreview(engine, target, path, editorAssets),
    // Recompiled, the model is another: its world opens on what was just written.
    [path, compiled],
  )
  const [model, setModel] = useState<'waiting' | 'ready' | 'failed'>('waiting')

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
        // Whatever panel is showing: changes held from before this world come back on it.
        void modelInfoOf(path).catch(() => undefined)
        void preview.bones().then(bones => {
          if (!gone) patchView(path, { rigged: bones > 0, ownClips: preview.ownClips() })
        })
        // A world opened again after its tab stayed behind shows what it was looking at.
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
  useCharacterKeys(path)
  const status: Status = world === 'ready' ? model : world
  const view = useCharacterView(path)
  const worldFailed = status === 'failed' || status === 'unsupported'
  useEffect(() => patchView(path, { worldFailed }), [path, worldFailed])

  return (
    <div className="bg-monitor relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden">
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvas}
          aria-label={t('character.document.label')}
          className={cn('absolute inset-0 size-full', ENGINE_CANVAS)}
        />
        <Toolbar
          className={PANE_TOOLBAR}
          label={t('character.document.tools')}
          tools={[FRAME, { ...ANIMATION, unavailable: Boolean(animationWaitsOn(view)) }]}
          onTool={id => {
            if (id === ANIMATION.id) act('character.openAnimation', { model: path })
            else preview?.frame()
          }}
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
    </div>
  )
}
