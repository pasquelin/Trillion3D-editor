import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { CANVAS_MAX_SCALE, CANVAS_MIN_SCALE, type ZoomStep } from '@/engines/canvas/viewport'
import { formatPercent } from '@/helpers/format'
import { tipFor } from '@/helpers/tooltip'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import { Toolbar } from './Toolbar/Toolbar'
import { ToolButton } from './ToolButton'
import { ZOOM_COMMANDS, ZOOM_ICONS } from './zoomSteps'

type ZoomBarProps = {
  scale: number
  onZoom: (step: ZoomStep) => void
  /**
   * What fitting and actual size mean for what the canvas shows, already translated: a picture's
   * pixels where absent, an interface's page in its editor.
   */
  hints?: { fit: string; actual: string }
  /** What no class can say — the picture's rulers, which the bar clears on their side. */
  style?: CSSProperties
}

/** Whole percents up to 100%, one decimal below — 3% and 3.7% are different framings. */
function zoomLabel(scale: number, language: string): string {
  return formatPercent(scale, language, scale >= 1 ? 0 : 1)
}

/**
 * Where the zoom of a canvas is, and the three ways out of it — the shared bar, laid horizontally
 * in the canvas's end corner, across from its readout (`CanvasReadout`). It floats over the canvas
 * rather than sitting in a status bar: a document has no chrome of its own, and the eye looking for
 * the zoom is already on the picture. Every control is a `ToolButton` of `extras`: the readout is a
 * word, which no `ToolbarItem` can carry, and it sits between out and in as every editor has it.
 */
export function ZoomBar({ scale, onZoom, hints, style }: ZoomBarProps) {
  const { t, i18n } = useTranslation()
  const keyOf = useCommandKey()
  const tip = tipFor('horizontal')
  // Each step's key read off the active keymap: a key remapped in the settings moves with it.
  const step = (zoom: ZoomStep) => ({
    shortcut: keyOf(ZOOM_COMMANDS[zoom]),
    tooltip: tip,
    acts: true,
    onClick: () => onZoom(zoom),
  })

  // Read once: the readout SHOWS it and its accessible name OPENS with it, and the two drifting
  // apart is the whole defect this button had (WCAG SC 2.5.3).
  const reading = zoomLabel(scale, i18n.language)

  return (
    <Toolbar
      orientation="horizontal"
      label={t('imageView.zoomBar')}
      className="absolute end-2 bottom-2"
      style={style}
      extras={
        <>
          <ToolButton
            icon={ZOOM_ICONS.out}
            label={t('imageView.zoomOut')}
            description={t('imageView.zoomOutHint')}
            disabled={scale <= CANVAS_MIN_SCALE}
            {...step('out')}
          />
          {/* The readout is the button: clicking a zoom level to go back to 100% is the gesture
              every editor has taught. `ToolButton` without an icon renders exactly this. */}
          <ToolButton
            label={t('imageView.zoom', { value: reading })}
            description={hints?.actual ?? t('imageView.actualHint')}
            className="text-muted text-tiny w-auto px-1 tabular-nums"
            {...step('actual')}
          >
            {reading}
          </ToolButton>
          <ToolButton
            icon={ZOOM_ICONS.in}
            label={t('imageView.zoomIn')}
            description={t('imageView.zoomInHint')}
            disabled={scale >= CANVAS_MAX_SCALE}
            {...step('in')}
          />
          <ToolButton
            icon={ZOOM_ICONS.fit}
            label={t('imageView.fit')}
            description={hints?.fit ?? t('imageView.fitHint')}
            {...step('fit')}
          />
        </>
      }
    />
  )
}
