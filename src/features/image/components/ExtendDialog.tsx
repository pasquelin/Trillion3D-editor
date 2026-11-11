import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import { isolate } from '@/helpers/format'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT, HINT_TOP } from '@/helpers/tooltip'
import { Dialog } from '@/features/shell/Dialog'
import { canvasEntryOf } from '@/stores/canvases'
import { grownSize, type Margins } from '../aiEdits'
import { MAX_PICTURE_SIDE } from '../imageFiles'
import { refusalWords, resizeRefusal } from '../layerRules'

/** Each side's words, written out, in the order a margin is read round a box. */
const SIDES: readonly { side: keyof Margins; label: string; hint: string }[] = [
  { side: 'top', label: 'imageAi.marginTop', hint: 'imageAi.marginTopHint' },
  { side: 'right', label: 'imageAi.marginRight', hint: 'imageAi.marginRightHint' },
  { side: 'bottom', label: 'imageAi.marginBottom', hint: 'imageAi.marginBottomHint' },
  { side: 'left', label: 'imageAi.marginLeft', hint: 'imageAi.marginLeftHint' },
]

/** A first margin: a quarter of the shorter side all round, a picture seen from further away. */
const firstMargins = (width: number, height: number): Margins => {
  const quarter = Math.max(1, Math.round(Math.min(width, height) / 4))
  return { top: quarter, right: quarter, bottom: quarter, left: quarter }
}

/**
 * Image › AI › Extend: how far each side of the picture at `path` grows, with the size it comes to,
 * before `image.prepareAiEdit` grows it and prepares the Generator. Escape and Cancel grow nothing.
 */
export function ExtendDialog({
  path,
  onAnswer,
}: {
  path: string
  onAnswer: (margins: Margins | null) => void
}) {
  const { t } = useTranslation()
  const held = canvasEntryOf(path)?.state
  const size = { width: held?.width ?? 1, height: held?.height ?? 1 }
  const [first] = useState(() => firstMargins(size.width, size.height))
  const [margins, setMargins] = useState(first)
  const grown = grownSize(size, margins)
  const refused = resizeRefusal(size, grown)
  const refusal = refused && refusalWords(refused)

  return (
    <Dialog
      title={t('imageAi.extendTitle')}
      onClose={() => onAnswer(null)}
      actions={
        <>
          <WindowButton size="dialog" variant="secondary" onClick={() => onAnswer(null)}>
            {t('common.cancel')}
          </WindowButton>
          <WindowButton
            size="dialog"
            disabled={refusal !== null}
            {...HINT_TOP(refusal ?? t('imageAi.prepareHint'))}
            onClick={() => onAnswer(margins)}
          >
            {t('imageAi.prepare')}
          </WindowButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {SIDES.map(({ side, label, hint }) => {
          const apply = (next: number) =>
            setMargins(held => ({ ...held, [side]: Math.round(next) }))
          return (
            <NumberField
              key={side}
              label={t(label)}
              hint={HINT_LEFT(t(hint))}
              value={margins[side]}
              min={0}
              max={MAX_PICTURE_SIDE}
              step={1}
              scId={`image.extend.${side}`}
              onChange={apply}
              onReset={resetTo(margins[side], first[side], apply)}
            />
          )
        })}
        <p className={WINDOW_CAPTION}>
          {/* Each size isolated, as a status line's readings are (`joinReadings`): in Arabic the
              numbers, the × and the arrow otherwise run into one another. */}
          {t('imageAi.grownSize', {
            from: isolate(t('content.image.pixels', size)),
            to: isolate(t('content.image.pixels', grown)),
          })}
        </p>
      </div>
    </Dialog>
  )
}
