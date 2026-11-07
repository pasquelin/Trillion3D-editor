import type { PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import { frameStyle, type Frame } from '../materialGraphLayout'
import { NODE_HEAD } from './MaterialGraphNode'

type MaterialCommentBoxProps = {
  frame: Frame
  text: string
  /** Its tint, `#rrggbb`; the accent's when unset. */
  color?: string
  selected: boolean
  onHeaderDown: (event: PointerEvent) => void
  onResizeDown: (event: PointerEvent) => void
}

/**
 * A comment box: a tinted frame under the nodes, its title a handle that carries the nodes
 * inside, its corner a handle that sizes it. The ground inside stays the canvas's: a drag there
 * draws a marquee, as it does anywhere else, which takes the comment only by its title.
 */
export function MaterialCommentBox({
  frame,
  text,
  color,
  selected,
  onHeaderDown,
  onResizeDown,
}: MaterialCommentBoxProps) {
  const { t } = useTranslation()
  const tint = color ?? 'var(--color-accent)'
  return (
    <div
      className={cn(
        'absolute rounded-(--radius-sc-sm) border',
        selected ? 'border-accent' : 'border-transparent',
      )}
      style={{ ...frameStyle(frame), background: `color-mix(in srgb, ${tint} 12%, transparent)` }}
    >
      <div
        className={cn(NODE_HEAD, 'pointer-events-auto truncate py-1 text-sm font-medium')}
        style={{ background: `color-mix(in srgb, ${tint} 35%, transparent)` }}
        onPointerDown={onHeaderDown}
        {...HINT_TOP(t('material.commentHint'))}
      >
        {text || t('material.commentText')}
      </div>
      <span
        role="presentation"
        className="pointer-events-auto absolute end-0 bottom-0 size-3 cursor-nwse-resize"
        onPointerDown={onResizeDown}
        {...HINT_TOP(t('material.commentResizeHint'))}
      />
    </div>
  )
}
