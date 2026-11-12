import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { SelectField } from '@/components/SelectField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { COMPONENT_SIZES } from '@/shared/domain/reliefMetrics'
import { mostComponents } from './landscapeComponents'

type Count = { x: number; z: number }

const SIDES = {
  x: { label: 'world.componentsX', hint: 'world.componentsXHint' },
  z: { label: 'world.componentsZ', hint: 'world.componentsZHint' },
}

/**
 * The component size and how many components a side: the grid New landscape makes and the one
 * Change component size resamples to. Each count resets to `rest`; `scId` names the three rows.
 */
export function ComponentGridFields({
  grain,
  count,
  rest,
  scId,
  onGrain,
  onCount,
}: {
  grain: number
  count: Count
  rest: Count
  scId: { grain: string; x: string; z: string }
  onGrain: (grain: number) => void
  onCount: (count: Count) => void
}) {
  const { t } = useTranslation()
  const most = mostComponents(grain)
  const side = (axis: keyof Count) => (
    <NumberField
      label={t(SIDES[axis].label)}
      hint={HINT_LEFT(t(SIDES[axis].hint, { most }))}
      value={count[axis]}
      min={1}
      max={most}
      step={1}
      onChange={value => onCount({ ...count, [axis]: Math.round(value) })}
      onReset={
        count[axis] === rest[axis] ? undefined : () => onCount({ ...count, [axis]: rest[axis] })
      }
      scId={scId[axis]}
    />
  )
  return (
    <>
      <SelectField<string>
        label={t('world.componentSize')}
        hint={HINT_LEFT(t('world.componentSizeHint'))}
        value={String(grain)}
        options={COMPONENT_SIZES.map(quads => ({
          value: String(quads),
          label: t('world.componentSizeValue', { quads }),
        }))}
        onChange={value => onGrain(Number(value))}
        scId={scId.grain}
      />
      {side('x')}
      {side('z')}
    </>
  )
}
