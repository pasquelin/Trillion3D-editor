import { mdiGamepadVariantOutline } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { VIEWPORT_READOUT } from '@/components/styles'
import { cn } from '@/helpers/cn'
import { useForgettableTimeout } from '@/hooks/useForgettableTimeout'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { useEditorStore } from '@/stores/editor'
import { PlayDebug } from './PlayDebug'
import { usePlayGame } from './usePlayGame'
import { ENGINE_CANVAS } from '@/components/panelStyles'

/** How long the keys stay up. Long enough to read once, short enough not to become furniture. */
const LINGER_MS = 6000

/** The running game, laid over the level viewport while playing: its own canvas and HUD. Stop is
 *  on the viewport's snap bar, which stays drawn above it. */
export function PlayOverlay() {
  const playing = useEditorStore(state => state.play === 'playing')
  return playing ? <PlayView /> : null
}

function PlayView() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const { phase, locked } = usePlayGame(canvas, overlay)
  const { t } = useTranslation()

  return (
    <div className="bg-viewport absolute inset-0 z-30 flex flex-col">
      <div className="relative min-h-0 flex-1">
        {/* `outline-none` is the one sound case of it: `tabIndex={-1}` keeps the canvas out of the
            tab order, so only the start focuses it, and a ring would frame the whole game. */}
        <canvas
          ref={canvas}
          tabIndex={-1}
          className={cn('block h-full w-full outline-none', ENGINE_CANVAS)}
          aria-label={t('play.view')}
        />
        <div ref={overlay} className="pointer-events-none absolute inset-0" />
        {/* Keyed on the lock: taking the mouse and letting it go are each an arming, and each
            opens on the keys again — the moment they are needed. */}
        {phase === 'running' && <PlayHint key={String(locked)} locked={locked} />}
        {phase === 'running' && <PlayDebug />}
        {phase !== 'running' && (
          // The studio's waiting game window (`GameWindow`), and its failure in the same place.
          <div className="pointer-events-none absolute inset-0">
            <EmptyState
              icon={mdiGamepadVariantOutline}
              message={phase === 'failed' ? t('play.failed') : t('play.starting')}
            />
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * How to take the game and leave it, in the studio's navigation legend (`SceneNavigationHint`):
 * each key on the key, then what it does. Stop itself is on the snap bar; its key reads as there.
 */
function PlayHint({ locked }: { locked: boolean }) {
  const { t } = useTranslation()
  const label = useShortcutLabel()
  // Open, and only ever closed by the timer: this component lives exactly as long as one arming.
  const [shown, setShown] = useState(true)
  const timeout = useForgettableTimeout()

  useEffect(() => timeout.after(LINGER_MS, () => setShown(false)), [timeout])

  if (!shown) return null

  return (
    <div
      className={cn(VIEWPORT_READOUT, 'bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-3')}
    >
      {locked ? (
        <span className="flex items-center gap-2">
          <kbd className="text-text">{label('Escape')}</kbd>
          <span>{t('play.hintRelease')}</span>
        </span>
      ) : (
        <span>{t('play.hintClick')}</span>
      )}
      <span className="flex items-center gap-2">
        <kbd className="text-text">{t('play.stopShortcut')}</kbd>
        <span>{t('play.hintStop')}</span>
      </span>
    </div>
  )
}
