import { useTranslation } from 'react-i18next'
import { CANVAS_CORNER_BAR } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { cn } from '@/helpers/cn'
import { formatPercent } from '@/helpers/format'
import { TIP_TOP } from '@/helpers/tooltip'
import { CANVAS_MAX_SCALE, CANVAS_MIN_SCALE, type ZoomStep } from '@/engines/canvas/viewport'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import { ZOOM_COMMANDS, ZOOM_ICONS } from './canvasView'

type ZoomBarProps = {
  scale: number
  onZoom: (step: ZoomStep) => void
}

/** Whole percents up to 100%, one decimal below — 3% and 3.7% are different framings. */
function zoomLabel(scale: number, language: string): string {
  return formatPercent(scale, language, scale >= 1 ? 0 : 1)
}

/**
 * Where the zoom is, and the three ways out of it. It floats over the canvas rather than sitting
 * in a status bar: the document has no chrome of its own, and the eye looking for the zoom is
 * already on the image. Each button shows the key of its `canvas.zoom*` command, read off the
 * active keymap: a key remapped in the settings moves on the bar with it.
 */
export function ZoomBar({ scale, onZoom }: ZoomBarProps) {
  const { t, i18n } = useTranslation()
  const keyOf = useCommandKey()
  const keyFor = (step: ZoomStep) => keyOf(ZOOM_COMMANDS[step])

  // Read once: the readout SHOWS it and its accessible name OPENS with it, and the two drifting
  // apart is the whole defect this button had (WCAG SC 2.5.3).
  const reading = zoomLabel(scale, i18n.language)

  return (
    <div className={cn(CANVAS_CORNER_BAR, 'bg-surface border-border right-2 bottom-2')}>
      <ToolButton
        icon={ZOOM_ICONS.out}
        label={t('imageView.zoomOut')}
        shortcut={keyFor('out')}
        tooltip={TIP_TOP}
        variant="header"
        disabled={scale <= CANVAS_MIN_SCALE}
        onClick={() => onZoom('out')}
      />
      {/* The readout is the button: clicking a zoom level to go back to 100% is the gesture
          every editor has taught. `ToolButton` without an icon renders exactly this. */}
      <ToolButton
        label={t('imageView.zoom', { value: reading })}
        description={t('imageView.actualHint')}
        shortcut={keyFor('actual')}
        tooltip={TIP_TOP}
        variant="header"
        className="text-muted w-auto px-1 tabular-nums"
        onClick={() => onZoom('actual')}
      >
        {reading}
      </ToolButton>
      <ToolButton
        icon={ZOOM_ICONS.in}
        label={t('imageView.zoomIn')}
        shortcut={keyFor('in')}
        tooltip={TIP_TOP}
        variant="header"
        disabled={scale >= CANVAS_MAX_SCALE}
        onClick={() => onZoom('in')}
      />
      <ToolButton
        icon={ZOOM_ICONS.fit}
        label={t('imageView.fit')}
        description={t('imageView.fitHint')}
        shortcut={keyFor('fit')}
        tooltip={TIP_TOP}
        variant="header"
        onClick={() => onZoom('fit')}
      />
    </div>
  )
}
