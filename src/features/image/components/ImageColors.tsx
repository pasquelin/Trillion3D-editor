import { mdiArrowTopRightBottomLeft } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { colourOf } from '@shared/domain/color'
import { commandHelpKey, commandTitleKey, type CommandId } from '@shared/domain/command'
import { ColorSwatch } from '@/components/ColorSwatch'
import { Separator } from '@/components/Separator'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import { toolOf, useCanvasViews } from '@/stores/canvasViews'

/**
 * The two squares, a little under two thirds of the column each, laid corner over corner: the
 * background shows as an L around the foreground, which a ring of the bar's own surface cuts out of
 * it — so the pair reads at a glance, whatever the two colours.
 */
const SQUARE = 'absolute size-[calc(var(--sc-control)*0.64)] p-0'

/** The reset and the swap, side by side under the pair: half a control each. */
const UNDER = 'size-[calc(var(--sc-control)*0.5)] p-0'

/** The reset's glyph: the pair it brings back, in miniature — black in front of white. */
function DefaultPair() {
  return (
    <span aria-hidden className="relative size-3">
      <span className="border-border absolute right-0 bottom-0 size-2 rounded-[1px] border bg-white" />
      <span className="ring-surface absolute top-0 left-0 size-2 rounded-[1px] bg-black ring-1" />
    </span>
  )
}

/**
 * The colour pair at the foot of the tool column, as in every image editor: the foreground over
 * the background, then the reset to black on white (D) and the swap (X). A square opens the picker
 * every colour of the editor opens (`ColorSwatch`). Each one is `image.setColors`,
 * `image.swapColors` or `image.resetColors`, the actions an agent calls.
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
      <div className="flex w-(--sc-control) shrink-0 flex-col gap-1 pt-0.5">
        <div className="relative size-(--sc-control)">
          <ColorSwatch
            label={t('imageTools.background')}
            scId="image.background"
            hint={TIP_RIGHT(
              t('imageTools.background'),
              undefined,
              t('imageTools.backgroundHint', { hex: back }),
            )}
            value={back}
            onChange={hex => set('background', hex)}
            className={cn(SQUARE, 'right-0 bottom-0')}
          />
          <ColorSwatch
            label={t('imageTools.foreground')}
            scId="image.foreground"
            hint={TIP_RIGHT(
              t('imageTools.foreground'),
              undefined,
              t('imageTools.foregroundHint', { hex: front }),
            )}
            value={front}
            onChange={hex => set('foreground', hex)}
            className={cn(SQUARE, 'ring-surface top-0 left-0 ring-2')}
          />
        </div>
        <div className="flex justify-between">
          <ToolButton
            {...named('canvas.resetColors')}
            tooltip={TIP_RIGHT}
            acts
            className={UNDER}
            onClick={() => act('image.resetColors', { path }, 'ui')}
          >
            <DefaultPair />
          </ToolButton>
          <ToolButton
            icon={mdiArrowTopRightBottomLeft}
            iconSize={12}
            {...named('canvas.swapColors')}
            tooltip={TIP_RIGHT}
            acts
            className={UNDER}
            onClick={() => act('image.swapColors', { path }, 'ui')}
          />
        </div>
      </div>
    </>
  )
}
