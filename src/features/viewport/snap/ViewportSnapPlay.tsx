import { mdiAlertCircleOutline, mdiPlay, mdiStop } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { tipFor } from '@/helpers/tooltip'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { useBinding } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { lastAddressable } from './faults'

/** Enough to read the cause and what it caused; the button's label carries the true count. */
const FAULTS_SHOWN = 6

/**
 * The transport that starts a game, on the viewport's own bar (AI Desktop Studio's
 * `SceneSnapPlay`): Play in green, Stop in red, and a warning button once something threw.
 */
export function ViewportSnapPlay() {
  const { t } = useTranslation()
  const playing = useEditorStore(state => state.play === 'playing')
  const paused = useEditorStore(state => state.playPaused)
  const faults = useEditorStore(state => state.faults)
  const chord = useShortcutLabel()
  const playKey = chord(useBinding('scene.play'))
  const addressable = lastAddressable(faults)

  return (
    // One unit, so a bar that wraps on a narrow viewport never parts Play from Stop.
    <div className="flex items-center gap-0.5">
      <ToolButton
        icon={mdiPlay}
        tone="success"
        label={t('game.play.start')}
        description={t('game.play.startHint')}
        shortcut={playKey || undefined}
        tooltip={tipFor('horizontal')}
        // A paused game is resumed by Play, as ADS's `startOrResumePlay` does.
        disabled={playing && !paused}
        onClick={() => act('play.start', {}, 'ui')}
      />

      <ToolButton
        icon={mdiStop}
        tone="danger"
        label={t('game.play.stop')}
        description={t('game.play.stopHint')}
        shortcut={t('play.stopShortcut')}
        tooltip={tipFor('horizontal')}
        disabled={!playing}
        onClick={() => act('play.stop', {}, 'ui')}
      />

      {/* A script that threw is reported and the game carries on, so without a sign here it
          would simply appear to do nothing. Warning rather than danger: the red of this bar is
          Stop, and a second red beside it would read as a second way to end the game. */}
      {faults.length > 0 && (
        <ToolButton
          icon={mdiAlertCircleOutline}
          tone="warning"
          label={t('game.play.faults', { count: faults.length })}
          // The FIRST ones, in order: the cause is reported before what it caused.
          description={faults.slice(0, FAULTS_SHOWN).join('\n')}
          tooltip={tipFor('horizontal')}
          disabled={!addressable}
          onClick={() => {
            if (!addressable) return
            // Paused first: a game still running scrolls its own errors past the reader.
            act('play.pause', {}, 'ui')
            act('code.open', addressable, 'ui')
          }}
        />
      )}
    </div>
  )
}
