import { cn } from '@/helpers/cn'
import { UiIcon } from './UiIcon'

type IconTileProps = {
  icon: string
  /** The glyph's hue, a `text-*` class. */
  ink: string
  /** The tile's ground, the same hue faint: a `bg-*` class. */
  tile: string
}

/**
 * A glyph on a tile of its kind's colour: what a row stands for, before its name — an actor to
 * place, a node to add. Handed to `Row` as its media.
 */
export function IconTile({ icon, ink, tile }: IconTileProps) {
  return (
    <span className={cn('flex size-8 items-center justify-center rounded-(--radius-sc-md)', tile)}>
      <UiIcon path={icon} size={18} className={ink} />
    </span>
  )
}
