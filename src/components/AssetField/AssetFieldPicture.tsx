import { useState } from 'react'
import type { AssetType } from '@shared/domain/asset'
import { fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { TIP_LEFT } from '@/helpers/tooltip'
import { useDeferredPress } from '@/hooks/useDeferredPress'
import { useForgettableTimeout } from '@/hooks/useForgettableTimeout'
import { assetKindOf } from '@/model/project'
import { projectPathOf } from '@/vfs/types'
import { FieldGlyph } from '../FieldColumns'
import { Flyout } from '../Flyout'
import { FIELD_THUMBNAIL } from '../styles'
import { Thumbnail } from '../Thumbnail'
import type { AssetChoice, AssetLook } from './assetChoice'
import type { AssetPress } from './assetPress'

const PREVIEW_DELAY = 400

type AssetFieldPictureProps = {
  look: AssetLook
  /** What the field holds — a project path, a choice of no file — or null. */
  value: string | null
  /** What the field holds, when it is one of its choices. */
  held?: AssetChoice
  /** The picture drawn: the file held's, or the one a sky document hangs. */
  shown?: string
  /** What a press on the picture does: the list, as a press on the field does. */
  press?: AssetPress
  /** What a double-click does: the file held opened in its tab. */
  open?: AssetPress
  /** The kinds it takes, whose glyph it draws while it holds nothing. */
  accepts: readonly AssetType[]
  /** The glyph of what it takes, where its kinds do not say it (`AssetField`'s `acceptsIcon`). */
  acceptsIcon?: string
  /** The glyph of the empty field, where its « none » is a choice of its own. */
  emptyIcon?: string
}

type Glyph = { icon: string; ink?: string; quiet?: boolean }

/**
 * The glyph of what a field takes: the host's where it says it, else its one kind's, the plain
 * file's for several.
 */
function acceptedIcon({ accepts, acceptsIcon }: AssetFieldPictureProps): string {
  const [only, ...more] = accepts
  return acceptsIcon ?? KIND_ICON[only !== undefined && more.length === 0 ? only : 'other']
}

/**
 * The glyph of what is held — the host's where the choice carries one (a clip, be it a name or a
 * project's motion file), else its kind's for a file. Holding
 * nothing, the field draws what it takes, quiet, so no row of a group shows an empty box — unless
 * its « none » is a choice of its own, with a glyph of its own. Holding what it cannot find — a
 * file deleted, the project's files not yet listed —, it draws that file's kind, quiet; a value
 * of no kind (no path, no extension the editor knows), what it takes.
 */
function glyphOf(props: AssetFieldPictureProps): Glyph | null {
  const { value, held, emptyIcon } = props
  if (value === null)
    return emptyIcon ? { icon: emptyIcon } : { icon: acceptedIcon(props), quiet: true }
  if (!held) {
    const kind = projectPathOf(value) === null ? 'other' : assetKindOf(value)
    return { icon: kind === 'other' ? acceptedIcon(props) : KIND_ICON[kind], quiet: true }
  }
  if (held.icon) return { icon: held.icon }
  if (!held.file) return null
  const kind = assetKindOf(held.id)
  return { icon: KIND_ICON[kind], ink: fileInk(kind) }
}

function face(props: AssetFieldPictureProps) {
  const glyph = glyphOf(props)
  // A picture when there is one to show; else the kind's glyph in the same box, as the browser
  // draws a file still being drawn, or one of a kind that has none. Holding nothing, or a value
  // the field cannot find, the glyph, quiet: a picture's own stand-in is for a file whose picture
  // cannot be drawn.
  if (props.look === 'preview' && props.value !== null && (props.shown || !glyph))
    return <Thumbnail url={props.shown} className={FIELD_THUMBNAIL} />
  return <FieldGlyph icon={glyph?.icon} ink={glyph?.ink} quiet={glyph?.quiet} />
}

/**
 * The picture or glyph of what the field holds, in the box every row keeps for one: a press opens
 * the list, a double-click opens the file in its tab, and a pointer resting on a picture shows it
 * large — twenty-eight pixels do not tell a normal map from an albedo.
 */
export function AssetFieldPicture(props: AssetFieldPictureProps) {
  const { look, held, shown, press, open } = props
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const resting = useForgettableTimeout()
  const gestures = useDeferredPress(press?.run, open?.run)
  const named = press ?? open
  const picture = face(props)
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
