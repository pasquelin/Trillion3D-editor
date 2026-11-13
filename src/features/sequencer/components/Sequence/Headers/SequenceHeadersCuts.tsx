import { mdiCameraLockOutline, mdiVideoPlusOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import type { CutsRow } from '@/engines/timeline/sequenceBandRows'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { useLevelStore } from '@/stores/level'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { SequenceHeaderCell, SequenceHeaderTitle } from './SequenceHeaderCell'

/**
 * The Camera Cuts track: which camera the game is seen through, and the padlock that makes
 * the sequence's view look through it too.
 */
export function SequenceHeadersCuts({ path, row }: { path: string; row: CutsRow }) {
  const { t } = useTranslation()
  const locked = useSequenceViewOptions(options => options.lockCuts)
  const camera = useLevelStore(state => {
    const anchor = state.selection.at(-1)
    return (
      state.level?.actors.some(actor => actor.id === anchor && actor.kind === 'camera') ?? false
    )
  })

  return (
    <TimelineRow height={row.height} data-testid="sequence-cuts">
      <SequenceHeaderTitle>{t('sequencer.cuts')}</SequenceHeaderTitle>
      <SequenceHeaderCell>
        <ToolButton
          icon={mdiVideoPlusOutline}
          label={t('animation.addShot')}
          description={camera ? t('animation.addShotHint') : t('animation.addShotNeedsCamera')}
          tooltip={TIP_RIGHT}
          variant="header"
          disabled={!camera}
          onClick={() => act('levelSequence.addCut', { path })}
        />
        <ToolButton
          icon={mdiCameraLockOutline}
          label={t('sequencer.lockCuts')}
          description={t('sequencer.lockCutsHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          active={locked}
          onClick={() => act('levelSequence.lockCameraCuts', { locked: !locked })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
