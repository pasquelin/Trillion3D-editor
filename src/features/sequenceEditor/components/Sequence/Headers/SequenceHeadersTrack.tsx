import { mdiDeleteOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import type { TrackRow } from '@/engines/timeline/sequenceBandRows'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { trackWords } from '../../../trackWords'
import { SequenceHeaderCell } from './SequenceHeaderCell'
import { SequenceHeadersKey } from './SequenceHeadersKey'

/** One track under its actor — ADS's `AnimationHeadersChannel`, with its own diamond. */
export function SequenceHeadersTrack({ path, row }: { path: string; row: TrackRow }) {
  const { t } = useTranslation()
  const { label: name, hint } = trackWords(t, row.track)

  return (
    <TimelineRow height={row.height} nested level={2} data-testid={`sequence-track-${row.id}`}>
      <SequenceHeaderCell>
        <span className="text-muted text-tiny min-w-0 flex-1 truncate" {...HINT_RIGHT(hint)}>
          {name}
        </span>
        <SequenceHeadersKey path={path} row={row} name={name} />
        <ToolButton
          icon={mdiDeleteOutline}
          label={t('animation.removeTrack', { name })}
          description={t('sequenceEditor.removeTrackHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          onClick={() => act('levelSequence.removeTrack', { path, trackIds: [row.track.id] })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
