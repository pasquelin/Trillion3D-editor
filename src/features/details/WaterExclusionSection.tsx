import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { WaterExclusionMode, type Actor, type ActorOf } from '@/model/level'
import { watersIn } from '@/model/water'
import { useLevelStore } from '@/stores/level'
import type { PropertyField } from '@shared/domain/propertySpec'
import { ActorListSection } from './ActorListSection'
import { useCommonFields, useDiffer, usePatch } from './detailsTargets'

type Exclusion = ActorOf<'waterExclusion'>

const isWater = (one: Actor) => one.kind === 'water'

const waterExclusionFields = ({ mode }: Exclusion): PropertyField[] => [
  {
    name: 'mode',
    value: mode,
    spec: {
      control: 'choice',
      options: WaterExclusionMode.options,
      labelPrefix: 'details.waterExclusion.modes.',
    },
    fallback: 'allExceptListed',
  },
]

/** The Water Exclusion in the Details panel: which waters its box keeps dry of. */
export function WaterExclusionSections({ actor }: { actor: Exclusion }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, waterExclusionFields)
  const differ = useDiffer(actor)(one => one.waters ?? [])
  // With one water there is nothing to choose — but a choice made already is never hidden.
  const several = useLevelStore(state => state.level !== null && watersIn(state.level) > 1)
  const chosen = useDiffer(actor)(one => one.mode) || differ
  const choice = several || chosen || actor.mode !== 'allExceptListed' || Boolean(actor.waters)
  return (
    <>
      <DescriptorSection
        title={t('details.waterExclusion.title')}
        description={t('details.waterExclusion.description')}
        scId="waterExclusion"
        fields={choice ? fields : []}
        labelPrefix="details.waterExclusion.fields."
        hintPrefix="details.waterExclusion.fieldHints."
        onChange={(name, value) => patch({ [name]: value })}
        onPatch={patch}
      />
      {choice && (
        <ActorListSection
          ids={actor.waters ?? []}
          differ={differ}
          offered={isWater}
          onChange={ids => patch({ waters: ids.length ? ids : undefined })}
          scId="waterExclusion.waters"
          words={{
            title: t('details.waterExclusion.waters'),
            description: t('details.waterExclusion.watersDescription'),
            differ: t('details.waterExclusion.watersDiffer'),
            gone: t('details.waterExclusion.waterGone'),
            rowHint: t('details.waterExclusion.waterRowHint'),
            remove: name => t('details.waterExclusion.remove', { name }),
            removeHint: t('details.waterExclusion.removeHint'),
            add: t('details.waterExclusion.add'),
            choose: t('details.waterExclusion.choose'),
            addHint: t('details.waterExclusion.addHint'),
          }}
        />
      )}
    </>
  )
}
