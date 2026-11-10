import { useState } from 'react'
import { fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { TIP_LEFT } from '@/helpers/tooltip'
import { useDeferredPress } from '@/hooks/useDeferredPress'
import { useForgettableTimeout } from '@/hooks/useForgettableTimeout'
import { assetKindOf } from '@/model/project'
import { Flyout } from '../Flyout'
import { FIELD_THUMBNAIL } from '../styles'
import { Thumbnail } from '../Thumbnail'
import { UiIcon } from '../UiIcon'
import type { AssetChoice, AssetLook } from './assetChoice'
import type { AssetPress } from './assetPress'

const PREVIEW_DELAY = 400

type AssetFieldPictureProps = {
  look: AssetLook
  /** What the field holds, when it is one of its choices. */
  held?: AssetChoice
  /** The picture drawn: the file held's, or the one a sky document hangs. */
  shown?: string
  /** What a press on the picture does: the list, as a press on the field does. */
  press?: AssetPress
  /** What a double-click does: the file held opened in its tab. */
  open?: AssetPress
}

/** The glyph of what is held — its kind's for a file, the host's for a choice of no file. */
function glyphOf(held: AssetChoice | undefined) {
  if (!held) return null
  if (!held.file) return held.icon ? { icon: held.icon, ink: undefined } : null
  const kind = assetKindOf(held.id)
  return { icon: KIND_ICON[kind], ink: fileInk(kind) }
}

function face({ look, held, shown }: Pick<AssetFieldPictureProps, 'look' | 'held' | 'shown'>) {
  const glyph = glyphOf(held)
  // A picture when there is one to show; else the kind's glyph in the same box, as the browser
  // draws a file still being drawn, or one of a kind that has none.
  if (look === 'preview' && (shown || !glyph))
    return <Thumbnail url={shown} className={FIELD_THUMBNAIL} />
  return (
    <span
      className={cn(FIELD_THUMBNAIL, 'grid shrink-0 place-items-center rounded-(--radius-sc-sm)')}
    >
      {glyph && <UiIcon path={glyph.icon} size={14} className={glyph.ink} />}
    </span>
  )
}

/**
 * The picture or glyph of what the field holds, in the box every row keeps for one: a press opens
 * the list, a double-click opens the file in its tab, and a pointer resting on a picture shows it
 * large — twenty-eight pixels do not tell a normal map from an albedo.
 */
export function AssetFieldPicture({ look, held, shown, press, open }: AssetFieldPictureProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const resting = useForgettableTimeout()
  const gestures = useDeferredPress(press?.run, open?.run)
  const named = press ?? open
  const picture = face({ look, held, shown })
  return (
    <span className="relative flex shrink-0">
      {named ? (
        <button
          type="button"
          {...gestures}
          {...TIP_LEFT(named.label, false, named.hint)}
          onPointerEnter={event => {
            const nextAnchor = event.currentTarget
            resting.after(PREVIEW_DELAY, () => setAnchor(nextAnchor))
          }}
          onPointerLeave={() => {
            resting.forget()
            setAnchor(null)
          }}
          className="cursor-pointer rounded-(--radius-sc-sm) border-none bg-transparent p-0"
        >
          {picture}
        </button>
      ) : (
        picture
      )}
      {anchor && shown && look === 'preview' && (
        <Flyout anchor={anchor} placement="right">
          <img
            src={shown}
            alt={held?.name ?? named?.label}
            className="max-h-64 max-w-64 object-contain"
          />
        </Flyout>
      )}
    </span>
  )
}
