import { mdiChevronDown, mdiFolderSearchOutline } from '@mdi/js'
import { useCallback, useContext, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { Asset, AssetType } from '@shared/domain/asset'
import { act } from '@/core/actions/registry'
import { useThumbnail } from '@/features/content/useThumbnail'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useBytes } from '@/hooks/useBytes'
import type { AssetListing } from '@/hooks/useProjectAssets'
import { useContextMenu } from '@/hooks/useContextMenu'
import { assetKindOf } from '@/model/project'
import { DropAimContext } from '../AssetDropTarget'
import { FieldColumns, useWearsGlyph } from '../FieldColumns'
import { greyed } from '../fieldDisabled'
import { GreyedGroup } from '../GreyedGroup'
import { FIELD_TOOLS_GREYED } from '../panelStyles'
import { PropertyLine } from '../PropertyLine'
import { ResetButton } from '../ResetButton'
import { fieldHandle } from '../scHandle'
import { SELECT_BOX } from '../styles'
import { UiIcon } from '../UiIcon'
import {
  assetNameOf,
  defaultLook,
  shownPathOf,
  type AssetChoice,
  type AssetLook,
} from './assetChoice'
import { AssetFieldActions, type AssetAction } from './AssetFieldActions'
import { AssetFieldList } from './AssetFieldList'
import { AssetFieldMenu } from './AssetFieldMenu'
import { AssetFieldPicture } from './AssetFieldPicture'
import { AssetFieldSlot } from './AssetFieldSlot'
import { browseFor } from './assetLanding'
import type { AssetPress } from './assetPress'
import { rememberAsset } from './recentAssets'
import { useAssetBytes, useAssetChoices } from './useAssetChoices'

export type AssetFieldProps = {
  label: string
  /** The project path held — or, for a choice of no file, the host's own value — or null. */
  value: string | null
  /** Absent, the field only shows what it holds and opens it: one picture of a model. */
  onChange?: (path: string | null) => void
  /** The kinds it takes: what it lists, what a drop and the Content Browser's pick may give it. */
  accepts: readonly AssetType[]
  /** Of the files of those kinds, those it offers: a sound read from a film, a PNG alone. */
  only?: AssetListing
  /** The files it offers, where the host lists them itself: of a material type, a sky's. */
  files?: readonly string[]
  /** Choices of no file, listed before the files: a model's own clips, a picture inside it. */
  extras?: readonly AssetChoice[]
  /** Files never offered — the file held excepted, which stays seen. */
  without?: readonly string[]
  /** By picture or by its kind's glyph; chosen by the kinds it takes when unsaid. */
  look?: AssetLook
  /** The picture shown in place of the file held's: the one a sky document hangs. */
  picturePath?: string
  /** What the empty field reads: « None » unless the host says what none means here. */
  emptyLabel?: string
  /**
   * The glyph of that « none », in full ink, where it means a thing of its own: the scene last
   * opened. Without it, the empty field draws the glyph of what it takes (`acceptsIcon`), quiet.
   */
  emptyIcon?: string
  /**
   * The glyph of what the field takes, where its kinds do not say it: a model's clips, taken
   * through the models (`accepts`). Drawn quiet while it holds nothing — unless `emptyIcon` says
   * that « none » — and for a value it cannot find whose own kind is not known (a file gone draws
   * its kind's glyph). Unsaid, it is the glyph of the kinds it takes.
   */
  acceptsIcon?: string
  /** Whether it may be emptied, « None » heading its list. Yes unless said. */
  clearable?: boolean
  /** What it reads while the elements edited together hold different files. */
  unnamedLabel?: string
  /** The tooltip that explains the field, worn by its name. */
  hint?: Record<string, string>
  scId?: string
  /** What the field waits on, already worded (rule 9): greyed, deaf to a pick and a drop. */
  waiting?: string
  /** New files made for the field, at the foot of its list and in its menu. */
  create?: readonly AssetPress[]
  /**
   * What ↗ is where the field's own will not do: what it does where `files.open` does not open
   * what is held — a model's clip opens its model —, its words, and why it cannot, where it
   * cannot. Without `run`, `files.open` opens what is held.
   */
  open?: Omit<AssetAction, 'run'> & { run?: () => void }
  /** What a drop does where it is not to hold the file dropped as it is. */
  onDropAsset?: (asset: Asset) => void
  /** A Reset at the line's end, as every field's; absent at its default, drawn inert. */
  resettable?: boolean
  onReset?: () => void
}

const NO_PRESSES: readonly AssetPress[] = []
const TAKES_NOTHING: readonly AssetType[] = []
const TAKE_NOTHING = (): void => {}

/**
 * What a key on the field opens its list with, as a list does: a character typed searches for it,
 * an arrow opens it as it stands. Space and Enter press the field, which opens it too.
 */
function typed(event: KeyboardEvent): string | null {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') return ''
  const plain = !event.metaKey && !event.ctrlKey && !event.altKey
  return plain && event.key.length === 1 && event.key !== ' ' ? event.key : null
}

/**
 * The one field of the editor that points at a project file: the file's picture or its kind's
 * glyph, its NAME as the Content Browser names it (its path, kind and weight in the tooltip), a
 * list to pick from with a search on top and the picker window at its foot, ← to take what the
 * Content Browser has picked, 🔍 to show it there, ↗ to open it in its tab, and a drop from the
 * Content Browser. A file gone stays named, said missing, never silently replaced.
 *
 * Picking goes through `onChange`, the host's own action; showing and opening through
 * `files.reveal` and `files.open`, what an agent runs.
 */
export function AssetField(props: AssetFieldProps) {
  const { label, value, onChange, accepts, waiting, unnamedLabel } = props
  const { t } = useTranslation()
  const id = useId()
  const box = useRef<HTMLButtonElement>(null)
  const control = useRef<HTMLSpanElement>(null)
  const [searchFrom, setSearchFrom] = useState<string | null>(null)
  // Its picture's box is a glyph's: the lists of its section take its columns. Held while mounted,
  // hidden by the Details search included, on purpose: the lists do not jump as a person types.
  useWearsGlyph(true)
  const menu = useContextMenu()
  const aimAt = useContext(DropAimContext)
  const choosing = onChange !== undefined && waiting === undefined
  const listOpen = searchFrom !== null && choosing
  const { held, offer, offerNow, offers, drops, takenOf } = useAssetChoices(props, listOpen)
  const look = props.look ?? defaultLook(accepts)
  const shown = useThumbnail(look === 'preview' ? (props.picturePath ?? held?.id ?? '') : '')
  const bytes = useAssetBytes(held?.file ? held.id : null)
  const weight = useBytes()
  const clearable = (props.clearable ?? true) && onChange !== undefined
  const emptyLabel = props.emptyLabel ?? t('assets.field.none')
  const unnamed = unnamedLabel !== undefined && value === null
  const missing = value !== null && !held

  const closeList = useCallback(() => {
    setSearchFrom(null)
    box.current?.focus()
  }, [])
  const choose = (next: string | null) => {
    if (!onChange) return
    if (next !== null && offers(next)) rememberAsset(next)
    onChange(next)
  }

  const shownName = unnamed
    ? unnamedLabel
    : value === null
      ? emptyLabel
      : (held?.name ?? t('assets.field.missing', { name: assetNameOf(value) }))
  const facts = held?.file
    ? [shownPathOf(held.id), t(`content.kinds.${assetKindOf(held.id)}`)]
        .concat(bytes > 0 ? [weight(bytes)] : [])
        .join(' · ')
    : held?.hint
  const boxTip = missing ? t('assets.field.missingHint', { path: value }) : facts

  // Why 🔍 and ↗ cannot act on what is held, if they cannot: what is no file is shown nowhere,
  // and opened only where it opens all the same (`opens`).
  const heldRefusal = (opens: boolean) =>
    unnamed
      ? t('assets.field.mixedReason')
      : value === null
        ? t('assets.field.emptyReason')
        : missing
          ? t('assets.field.missingReason')
          : opens
            ? undefined
            : t('assets.field.notFileReason')
  const reveal: AssetAction = {
    label: t('assets.field.reveal'),
    hint: t('assets.field.revealHint'),
    refusal: heldRefusal(held?.file === true),
    run: () => value !== null && act('files.reveal', { path: value }, 'ui'),
  }
  const hostOpen = props.open
  const openFile = () => value !== null && act('files.open', { path: value }, 'ui')
  const open: AssetAction = hostOpen
    ? {
        ...hostOpen,
        run: hostOpen.run ?? openFile,
        refusal: hostOpen.refusal ?? (unnamed ? heldRefusal(false) : undefined),
      }
    : {
        label: t('assets.field.open'),
        hint: t('assets.field.openHint'),
        refusal: heldRefusal(held?.file === true || held?.opens === true),
        run: openFile,
      }
  const browse: AssetPress | undefined = onChange && {
    label: t('assets.field.browse'),
    hint: t('assets.field.browseHint'),
    icon: mdiFolderSearchOutline,
    run: () =>
      browseFor({ accepts, label, paths: offerNow().paths, value }, aimAt, path => choose(path)),
  }
  const clear: AssetPress | undefined =
    clearable && (value !== null || unnamed)
      ? {
          label: t('assets.field.clear'),
          hint: t('assets.field.clearHint'),
          run: () => choose(null),
        }
      : undefined
  const create = onChange ? (props.create ?? NO_PRESSES) : NO_PRESSES
  const openNow = open.refusal === undefined ? open : undefined
  const listPress: AssetPress | undefined = choosing
    ? {
        label: t('assets.field.choose'),
        hint: t('assets.field.chooseHint'),
        run: () => setSearchFrom(''),
      }
    : undefined

  const revealNow = reveal.refusal === undefined ? reveal : undefined
  const hasMenu = Boolean(browse || create.length || openNow || revealNow || clear)
  const reason = waiting ?? null
  const grey = greyed(waiting !== undefined, props.hint)
  return (
    <AssetFieldSlot
      // Still a target while waiting, its answer a refusal: the shell's fallback would take it.
      accepts={onChange ? (waiting ? TAKES_NOTHING : accepts) : undefined}
      onDrop={
        waiting || !onChange
          ? TAKE_NOTHING
          : asset => {
              if (props.onDropAsset) props.onDropAsset(asset)
              else if (drops(asset.id)) choose(asset.id)
            }
      }
      onContextMenu={waiting || !hasMenu ? undefined : menu.open}
      onDoubleClick={event => {
        if (event.target instanceof Element && event.target.closest('button')) return
        openNow?.run()
      }}
    >
      <PropertyLine
        label={label}
        root="div"
        htmlFor={id}
        nameProps={{ as: 'label' }}
        hint={props.hint}
        actions={
          props.resettable ? (
            <ResetButton onReset={waiting ? undefined : props.onReset} />
          ) : undefined
        }
      >
        <FieldColumns
          ref={control}
          glyph={
            <GreyedGroup reason={reason} className="flex shrink-0">
              <AssetFieldPicture
                look={look}
                value={value}
                held={held}
                shown={shown}
                press={listPress}
                open={openNow}
                accepts={accepts}
                acceptsIcon={props.acceptsIcon}
                // A « none » of its own wears its glyph; several files disagreeing are no « none ».
                emptyIcon={unnamed ? undefined : props.emptyIcon}
              />
            </GreyedGroup>
          }
          tools={
            // Greyed together, spaced as when they act: the rows beside keep theirs.
            <GreyedGroup reason={reason} className={FIELD_TOOLS_GREYED}>
              <AssetFieldActions
                take={onChange && { takenOf, value, choose }}
                reveal={reveal}
                open={open}
              />
            </GreyedGroup>
          }
        >
          <span
            className={cn(
              'text-text relative inline-flex min-w-0 flex-1 items-center',
              grey.className,
            )}
          >
            <button
              ref={box}
              id={id}
              type="button"
              role="combobox"
              // Named by its line, as its label says; what it holds is its content.
              aria-label={label}
              aria-haspopup="dialog"
              aria-expanded={listOpen}
              data-sc={props.scId && fieldHandle(props.scId)}
              {...(boxTip ? HINT_LEFT(boxTip) : undefined)}
              {...grey}
              className={cn(SELECT_BOX, 'w-full text-inherit')}
              onClick={() => {
                if (choosing) setSearchFrom(open => (open === null ? '' : null))
              }}
              onKeyDown={event => {
                const key = choosing ? typed(event) : null
                if (key === null) return
                event.preventDefault()
                setSearchFrom(key)
              }}
            >
              <span className="truncate">{shownName}</span>
            </button>
            {onChange && (
              <UiIcon
                path={mdiChevronDown}
                size={12}
                className="text-muted pointer-events-none absolute end-3"
              />
            )}
          </span>
        </FieldColumns>
      </PropertyLine>
      {offer && searchFrom !== null && control.current && (
        <AssetFieldList
          anchor={control.current}
          label={label}
          choices={offer.choices}
          value={value}
          look={look}
          emptyLabel={clearable ? emptyLabel : undefined}
          initialSearch={searchFrom}
          create={create}
          browse={browse}
          onPick={next => {
            closeList()
            choose(next)
          }}
          onClose={closeList}
        />
      )}
      {menu.at && (
        <AssetFieldMenu
          at={menu.at}
          onClose={menu.close}
          browse={browse}
          create={create}
          open={openNow}
          reveal={revealNow}
          clear={clear}
        />
      )}
    </AssetFieldSlot>
  )
}
