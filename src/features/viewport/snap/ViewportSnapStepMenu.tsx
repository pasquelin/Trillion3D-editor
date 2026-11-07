import { useTranslation } from 'react-i18next'
import { Separator } from '@/components/Separator'
import { ValueGrid } from '@/components/ValueGrid/ValueGrid'
import { useSnapReading, type SnapStepControl } from './snapControls'

export type ViewportSnapStepMenuProps = {
  control: SnapStepControl
  /** What the step holds. Compared by value, so a step off the list marks nothing. */
  value: number
  onChoose: (step: number) => void
}

/**
 * The values one snap advances by, in columns (AI Desktop Studio's `SceneSnapStepMenu`). The
 * angle keeps its two families — increments, then 360 divided by a power of two — stacked rather
 * than side by side, so both spread over the same width.
 */
export function ViewportSnapStepMenu({ control, value, onChoose }: ViewportSnapStepMenuProps) {
  const { t } = useTranslation()
  const reading = useSnapReading()

  const optionsOf = (steps: readonly number[]) =>
    steps.map(step => ({ value: step, label: reading(control.reads, step) }))

  return (
    <div className="flex flex-col gap-0.5">
      <ValueGrid
        options={optionsOf(control.steps)}
        chosen={value}
        label={t(control.stepsKey)}
        scId={`snapBar.${control.kind}.step`}
        onChoose={onChoose}
      />

      {control.divisions && (
        <>
          <Separator orientation="horizontal" className="mx-auto" />
          <ValueGrid
            options={optionsOf(control.divisions)}
            chosen={value}
            label={t('snapBar.rotateDivisions')}
            scId="snapBar.rotate.division"
            onChoose={onChoose}
          />
        </>
      )}
    </div>
  )
}
