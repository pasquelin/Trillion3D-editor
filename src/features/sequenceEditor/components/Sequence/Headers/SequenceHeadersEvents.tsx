import { mdiFlagPlusOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import type { EventsRow } from '@/engines/timeline/sequenceBandRows'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { DEFAULT_EVENT_NAME } from '@/model/sequence'
import { TimelineRow } from '../../../../timeline/components/Timeline/Row/TimelineRow'
import { SequenceHeaderCell, SequenceHeaderTitle } from './SequenceHeaderCell'

/** The event track: the calls the head makes into the game as it passes them. */
export function SequenceHeadersEvents({ path, row }: { path: string; row: EventsRow }) {
  const { t } = useTranslation()

  return (
    <TimelineRow height={row.height} data-testid="sequence-events">
      <SequenceHeaderTitle>{t('sequenceEditor.events')}</SequenceHeaderTitle>
      <SequenceHeaderCell>
        <ToolButton
          icon={mdiFlagPlusOutline}
          label={t('sequenceEditor.addEvent')}
          description={t('sequenceEditor.addEventHint')}
          tooltip={TIP_RIGHT}
          variant="header"
          onClick={() => act('levelSequence.addEvent', { path, name: DEFAULT_EVENT_NAME })}
        />
      </SequenceHeaderCell>
    </TimelineRow>
  )
}
