import { mdiDeleteOutline, mdiPlus, mdiRunFast } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import type { AnimLaneRow } from '@/engines/timeline/sequenceBandRows'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { useSectionClips } from '@/hooks/useSectionClips'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { SequenceHeaderCell, SequenceHeaderTitle } from './SequenceHeaderCell'
import { SequenceHeadersPicker } from './SequenceHeadersPicker'

/**
 * One lane of a model's Skeletal Animation track — ADS's `AnimationHeadersClip`: the lane's name,
 * « + Animation » laying a clip at the head on it, a lane more under the last one, and
 * the lane taken away — the track itself when it is the only one.
 */
export function SequenceHeadersAnimLane({ path, row }: { path: string; row: AnimLaneRow }) {
  const { t } = useTranslation()
  const clips = useSectionClips(row.actorId)
  const name = t('animation.lane', { index: row.index })
  const track = t('sequenceEditor.property.animation')

  return (
    <TimelineRow height={row.height} nested level={2} data-testid={`sequence-anim-${row.id}`}>
      <SequenceHeaderTitle muted hint={HINT_RIGHT(t('sequenceEditor.propertyHint.animation'))}>
        {name}
      </SequenceHeaderTitle>
      <SequenceHeaderCell>
        <SequenceHeadersPicker
          icon={mdiRunFast}
          label={t('sequenceEditor.addAnimation')}
          description={
            clips.length ? t('sequenceEditor.addAnimationHint') : t('sequenceEditor.noAnimation')
          }
          items={clips.map(choice => ({
            key: choice.clip,
            label: choice.label,
            hint: choice.hint,
          }))}
          onPick={clip =>
            act('levelSequence.addAnimation', { path, actorId: row.actorId, clip, laneId: row.id })
          }
        />
        {row.last && (
          <ToolButton
            icon={mdiPlus}
            label={t('animation.addLane')}
            description={t('animation.addLaneHint')}
            tooltip={TIP_RIGHT}
            variant="header"
            onClick={() => act('levelSequence.addAnimationLane', { path, trackId: row.trackId })}
          />
        )}
        <ToolButton
          icon={mdiDeleteOutline}
          label={
            row.alone
              ? t('animation.removeTrack', { name: track })
              : t('animation.removeLane', { name })
          }
          description={
            row.alone ? t('sequenceEditor.removeAnimTrackHint') : t('sequenceEditor.removeLaneHint')
          }
          tooltip={TIP_RIGHT}
          variant="header"
          onClick={() =>
            row.alone
              ? act('levelSequence.removeTrack', { path, trackIds: [row.trackId] })
              : act('levelSequence.removeAnimationLane', {
                  path,
                  trackId: row.trackId,
                  laneId: row.id,
                })
          }
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
