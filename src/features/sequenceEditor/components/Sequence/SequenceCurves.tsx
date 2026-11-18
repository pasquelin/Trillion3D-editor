import { mdiChartBellCurveCumulative } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import type { Sequence } from '@/model/sequence'
import { useCurveTrack } from '../../bandPicks'
import { SequenceCurvesCanvas } from './Curves/SequenceCurvesCanvas'

/**
 * The Curve Editor in the band's place, on the track of the key picked — or what to pick to
 * see one.
 */
export function SequenceCurves({ path, sequence }: { path: string; sequence: Sequence }) {
  const { t } = useTranslation()
  const track = useCurveTrack(path, sequence)
  if (!track)
    return (
      <EmptyState icon={mdiChartBellCurveCumulative} message={t('sequenceEditor.curvesEmpty')} />
    )
  return <SequenceCurvesCanvas path={path} sequence={sequence} trackId={track.id} />
}
