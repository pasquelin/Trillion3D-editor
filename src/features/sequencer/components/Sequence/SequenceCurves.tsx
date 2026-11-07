import { mdiChartBellCurveCumulative } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { keyRefParts } from '@/engines/timeline/sequenceBandRows'
import type { Sequence } from '@/model/sequence'
import { trackById } from '@/model/sequenceEdits'
import { useSequencerView } from '@/stores/sequencer'
import { SequenceCurvesCanvas } from './Curves/SequenceCurvesCanvas'

/**
 * The Curve Editor in the band's place, on the track of the key picked — or what to pick to
 * see one.
 */
export function SequenceCurves({ path, sequence }: { path: string; sequence: Sequence }) {
  const { t } = useTranslation()
  const trackId = useSequencerView(
    path,
    view => view.selected.flatMap(id => keyRefParts(id) ?? [])[0]?.trackId ?? null,
  )
  const found = trackId ? trackById(sequence, trackId) : null
  if (!found)
    return <EmptyState icon={mdiChartBellCurveCumulative} message={t('sequencer.curvesEmpty')} />
  return <SequenceCurvesCanvas path={path} sequence={sequence} trackId={found.track.id} />
}
