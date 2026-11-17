import { mdiCameraLockOutline, mdiVideoPlusOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import type { CutsRow } from '@/engines/timeline/sequenceBandRows'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { useSequenceViewOptions } from '@/stores/sequenceView'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { usePickedSpawn } from '../../../pickedSpawn'
import { selectedCamera, useActedScene } from '../../../workingScene'
import { SequenceHeaderCell, SequenceHeaderTitle } from './SequenceHeaderCell'

/**
 * The Camera Cuts track: which camera the game is seen through, and the padlock that makes
 * the sequence's view look through it too. Its « + » puts on air the camera selected in the scene
 * its tab shows — never one on its own stage —, else the camera of the sequence's own picked, or,
 * with none, a new camera of the sequence's own, where the view looks from.
 */
export function SequenceHeadersCuts({ path, row }: { path: string; row: CutsRow }) {
  const { t } = useTranslation()
  const locked = useSequenceViewOptions(options => options.lockCuts)
  // As `levelSequence.addCut` reads it: a camera among those selected in the scene its tab shows,
  // else the sequence's own picked.
  const selected = useActedScene(path, scene => selectedCamera(scene) !== null)
  const picked = usePickedSpawn(path)?.kind === 'camera'
  const camera = selected || picked

  return (
    <TimelineRow height={row.height} data-testid="sequence-cuts">
      <SequenceHeaderTitle>{t('sequenceEditor.cuts')}</SequenceHeaderTitle>
      <SequenceHeaderCell>
        <ToolButton
          icon={mdiVideoPlusOutline}
          label={camera ? t('animation.addShot') : t('animation.addNewShot')}
          description={camera ? t('animation.addShotHint') : t('animation.addNewShotHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          onClick={() => act('levelSequence.addCut', { path })}
        />
        <ToolButton
          icon={mdiCameraLockOutline}
          label={t('sequenceEditor.lockCuts')}
          description={t('sequenceEditor.lockCutsHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          active={locked}
          onClick={() => act('levelSequence.lockCameraCuts', { locked: !locked })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
