import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/SelectField'
import { tipOf } from '@/components/fieldDisabled'
import { choicesOf } from '@/features/shell/unionChoices'
import { FoliageScaling, type FoliagePainting } from '@/model/foliage'
import type { FoliageRange } from './foliageFields'
import { IntervalField } from './IntervalField'

export const SCALE = { min: 0.001, max: 100, step: 0.01 }

type Scales = Pick<FoliagePainting, 'scaling' | 'scaleX' | 'scaleY' | 'scaleZ'>

/**
 * How a foliage type or a grass variety scales its instances: the mode, then one size range while
 * uniform, or its width, depth and height otherwise: Uniform has one size, so the other two are
 * left out rather than greyed. `scId` prefixes each row's own; `blocked` greys every row.
 */
export function ScaleFields({
  value,
  defaults,
  scId,
  blocked,
  onChange,
}: {
  value: Scales
  defaults: Scales
  scId: string
  blocked?: string
  onChange: (patch: Partial<Scales>) => void
}) {
  const { t } = useTranslation()
  const uniform = value.scaling === 'uniform'
  const choices = choicesOf(FoliageScaling.options, 'foliage.scaling_', t)
  const axis = (key: 'scaleX' | 'scaleY' | 'scaleZ', name: FoliageRange = key) => (
    <IntervalField
      name={name}
      value={value[key]}
      {...SCALE}
      defaults={defaults[key]}
      scId={`${scId}.${key}`}
      blocked={blocked}
      onChange={next => onChange({ [key]: next })}
    />
  )
  return (
    <>
      <SelectField
        label={t('foliage.scaling')}
        hint={tipOf(`${t('foliage.scalingHint')} ${choices.hintOf(value.scaling)}`, blocked)}
        disabled={blocked !== undefined}
        value={value.scaling}
        options={choices.options}
        onChange={scaling => onChange({ scaling })}
        scId={`${scId}.scaling`}
      />
      {axis('scaleX', uniform ? 'scale' : 'scaleX')}
      {!uniform && (
        <>
          {axis('scaleY')}
          {axis('scaleZ')}
        </>
      )}
    </>
  )
}
