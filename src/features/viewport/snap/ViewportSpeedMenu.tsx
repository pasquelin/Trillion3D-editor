import { useTranslation } from 'react-i18next'
import { Separator } from '@/components/Separator'
import { Slider } from '@/components/Slider'
import { ValueGrid } from '@/components/ValueGrid/ValueGrid'
import { FLY_SPEED } from '@/stores/bindings'
import { FLY_SPEEDS } from '../snapping'
import { useSpeedReading } from './snapControls'

export type ViewportSpeedMenuProps = {
  speed: number
  onChoose: (speed: number) => void
  /** Closes the menu. Spent by the rungs, never by the slider, which is dragged in place. */
  onClose: () => void
}

/**
 * Rungs and the free run between them (AI Desktop Studio's `SceneSpeedMenu`). It writes the
 * SESSION speed the wheel writes in flight — two speeds that did not talk to each other would be
 * the defect this control exists to avoid.
 */
export function ViewportSpeedMenu({ speed, onChoose, onClose }: ViewportSpeedMenuProps) {
  const { t } = useTranslation()
  const reading = useSpeedReading()

  return (
    <div className="flex flex-col gap-0.5">
      <ValueGrid
        options={FLY_SPEEDS.map(rung => ({ value: rung, label: reading(rung) }))}
        chosen={speed}
        label={t('snapBar.speed')}
        scId="snapBar.speed.rung"
        onChoose={value => {
          onChoose(value)
          onClose()
        }}
      />

      <Separator orientation="horizontal" className="mx-auto" />

      <div className="flex items-center gap-2 px-1">
        <Slider
          value={speed}
          min={FLY_SPEED.min}
          max={FLY_SPEED.max}
          step={FLY_SPEED.step}
          scId="snapBar.speed"
          onChange={onChoose}
          className="flex-1"
        />
        <span className="text-tiny text-muted shrink-0 tabular-nums">{reading(speed)}</span>
      </div>
    </div>
  )
}
