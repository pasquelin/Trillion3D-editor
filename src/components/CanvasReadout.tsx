import type { CSSProperties } from 'react'
import { cn } from '@/helpers/cn'
import { joinReadings } from '@/helpers/format'
import { VIEWPORT_READOUT } from './styles'

type CanvasReadoutProps = {
  /** Already translated, joined by a dot; what is falsy is left out, and none draws nothing. */
  facts: readonly (string | false | null | undefined)[]
  /** What no class can say — the picture's rulers, which the readout clears on their side. */
  style?: CSSProperties
}

/**
 * What a canvas says about the picture it shows — its size in pixels, its weight, where it saves —
 * in the start corner, across from the zoom bar: the picture editor's and the viewer's, one
 * readout. Deaf to the pointer, as every readout laid over a view (`VIEWPORT_READOUT`).
 */
export function CanvasReadout({ facts, style }: CanvasReadoutProps) {
  if (!facts.some(Boolean)) return null
  // The zoom bar's box across from it (`Toolbar`: its corner, a border here transparent, and the
  // readout's `py-1`) round a line a control tall: the two corners stand on one line.
  return (
    <div
      className={cn(
        VIEWPORT_READOUT,
        'start-2 bottom-2 flex items-center rounded-(--radius-sc-lg) border border-transparent',
        'tabular-nums',
      )}
      style={style}
    >
      <span className="flex h-(--sc-control) items-center">{joinReadings(facts)}</span>
    </div>
  )
}
