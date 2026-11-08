import { useTranslation } from 'react-i18next'
import { colourOf } from '@shared/domain/color'
import { commandHelpKey, commandTitleKey, type CommandId } from '@shared/domain/command'
import { fieldHandle } from '@/components/scHandle'
import { Separator } from '@/components/Separator'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import { toolOf, useCanvasViews } from '@/stores/canvasViews'

/**
 * The swap's glyph, which the icon set lacks: a quarter turn with a head at each end — the curved
 * double arrow every image editor draws between its two colours. A path for `UiIcon`, on the
 * icon set's 24-unit grid.
 */
const SWAP_GLYPH = 'M6,17A11,11 0 0,1 17,6L17,8A9,9 0 0,0 8,17ZM3,17L11,17L7,22ZM17,3L22,7L17,11Z'

/**
 * One square of the pair: the OS picker, the same input every colour field of the editor opens,
 * the whole square its target. Three quarters of a control, the most two can take overlapping in
 * the column. A light ring outside and a dark one inside, so black and white both read on the
 * column whatever its theme.
 */
const SQUARE = cn(
  'absolute size-[calc(var(--sc-control)*0.75)] cursor-pointer rounded-[3px] p-0',
  'border border-white/90 bg-transparent transition-shadow',
  '[&::-webkit-color-swatch-wrapper]:p-0',
  '[&::-webkit-color-swatch]:rounded-[2px] [&::-webkit-color-swatch]:border [&::-webkit-color-swatch]:border-black/70',
  '[&::-moz-color-swatch]:border [&::-moz-color-swatch]:border-black/70',
  'hover:ring-accent hover:ring-2 focus-visible:ring-accent focus-visible:ring-2 focus-visible:outline-none',
)

/**
 * The swap and the reset: past the corners of the squares rather than over them, each a target of
 * six tenths of a control — the column is too narrow for both beside a pair this size.
 */
const CORNER = 'size-[calc(var(--sc-control)*0.6)] p-0'

/** The reset's glyph: the pair it brings back, in miniature — black in front of white. */
function DefaultPair() {
  return (
    <span aria-hidden className="relative size-3">
      <span className="absolute right-0 bottom-0 size-2 rounded-[1px] border border-black/70 bg-white" />
      <span className="absolute top-0 left-0 size-2 rounded-[1px] border border-white/90 bg-black" />
    </span>
  )
}

/**
 * The colour pair at the foot of the tool column, as in every image editor: the foreground over
 * the background, the swap at its top-right (X), the reset to black on white at its bottom-left
 * (D). A square opens the picker every colour field of the editor opens. Each one is
 * `image.setColors`, `image.swapColors` or `image.resetColors`, the actions an agent calls.
 */
export function ImageColors({ path }: { path: string }) {
  const { t } = useTranslation()
  const keyOf = useCommandKey()
  // The swap and the reset are `canvas.*` commands: named, explained and keyed as their rows are.
  const named = (id: CommandId) => ({
    label: t(commandTitleKey(id)),
    description: t(commandHelpKey(id)),
    shortcut: keyOf(id),
  })
  const { brush, background } = useCanvasViews(state => toolOf(state, path))
  const front = colourOf(brush.color)
  const back = colourOf(background)
  const set = (which: 'foreground' | 'background', hex: string) =>
    act('image.setColors', { path, [which]: hex }, 'ui')

  return (
    <>
      <Separator orientation="horizontal" />
      <div className="flex w-(--sc-control) shrink-0 flex-col">
        <ToolButton
          icon={SWAP_GLYPH}
          iconSize={12}
          {...named('canvas.swapColors')}
          tooltip={TIP_RIGHT}
          acts
          className={cn(CORNER, 'self-end')}
          onClick={() => act('image.swapColors', { path }, 'ui')}
        />
        <div className="relative size-(--sc-control)">
          <input
            type="color"
            data-sc={fieldHandle('image.background')}
            {...TIP_RIGHT(
              t('imageTools.background'),
              undefined,
              t('imageTools.backgroundHint', { hex: back }),
            )}
            value={back}
            onChange={event => set('background', event.target.value)}
            className={cn(SQUARE, 'right-0 bottom-0')}
          />
          <input
            type="color"
            data-sc={fieldHandle('image.foreground')}
            {...TIP_RIGHT(
              t('imageTools.foreground'),
              undefined,
              t('imageTools.foregroundHint', { hex: front }),
            )}
            value={front}
            onChange={event => set('foreground', event.target.value)}
            className={cn(SQUARE, 'top-0 left-0')}
          />
        </div>
        <ToolButton
          {...named('canvas.resetColors')}
          tooltip={TIP_RIGHT}
          acts
          className={cn(CORNER, 'self-start')}
          onClick={() => act('image.resetColors', { path }, 'ui')}
        >
          <DefaultPair />
        </ToolButton>
      </div>
    </>
  )
}
