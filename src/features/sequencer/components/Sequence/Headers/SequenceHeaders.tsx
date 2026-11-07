import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { SequenceRow } from '@/engines/timeline/sequenceBandRows'
import type { Viewport } from '@/engines/timeline/timelineGeometry'
import type { Sequence } from '@/model/sequence'
import { patchSequencerView, sequencerViewOf, useSequencerView } from '@/stores/sequencer'
import { TimelineHeaderColumn } from '../../../../timeline/components/Timeline/TimelineHeaderColumn'
import { SequenceHeadersRow } from './SequenceHeadersRow'

export type SequenceHeadersProps = {
  path: string
  sequence: Sequence
  rows: readonly SequenceRow[]
}

/**
 * The column beside the band: one line per row, aligned with the row it names — ADS's
 * `AnimationHeaders`, on ADS's own `TimelineHeaderColumn`.
 */
export function SequenceHeaders({ path, sequence, rows }: SequenceHeadersProps) {
  const { t } = useTranslation()
  const scrollTop = useSequencerView(path, view => view.viewport.scrollTop)

  // Read at the moment of a gesture rather than subscribed to, as ADS's column does.
  const viewportNow = useCallback(() => sequencerViewOf(path).viewport, [path])
  const setViewport = useCallback(
    (next: Viewport) => patchSequencerView(path, { viewport: next }),
    [path],
  )

  return (
    <TimelineHeaderColumn
      scrollTop={scrollTop}
      label={t('sequencer.rowList')}
      viewportNow={viewportNow}
      setViewport={setViewport}
    >
      {rows.map(row => (
        <SequenceHeadersRow key={row.id} path={path} sequence={sequence} row={row} />
      ))}
    </TimelineHeaderColumn>
  )
}
