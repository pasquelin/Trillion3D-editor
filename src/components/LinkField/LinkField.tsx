import { createElement, useMemo, type MouseEvent, type ReactNode } from 'react'
import type { Asset, AssetType } from '@shared/domain/asset'
import { GreyedGroup } from '@/components/GreyedGroup'
import { useContextMenu } from '@/hooks/useContextMenu'
import { fileChoice } from '@/features/content/FilePicture'
import { useThumbnail } from '@/features/content/useThumbnail'
import { SelectField, type SelectOption } from '../SelectField'
import { LinkFieldMenu } from './LinkFieldMenu'
import type { LinkOption } from './linkOption'
import type { LinkPress } from './linkPress'
import { LinkFieldActions } from './LinkFieldActions'
import { LinkFieldThumbnail } from './LinkFieldThumbnail'
import { LinkFieldSlot } from './LinkFieldSlot'
export type LinkFieldProps = {
  label: string
  value: string | null
  options: readonly LinkOption[]
  /**
   * The file whose picture the thumbnail shows, where it is not the one held: a sky document hangs
   * a picture, and has none of its own. Absent, the file held.
   */
  picturePath?: string
  onChange: (id: string | null) => void
  emptyLabel?: string
  missingLabel: string
  /**
   * What the row reads while it names none of its choices — several actors edited together, each
   * holding its own file (`SelectField`'s own). Given, an empty value reads it, not the empty entry.
   */
  unnamedLabel?: string
  clearLabel: string
  clearHint: string
  clearWhenEmpty?: boolean
  accepts?: readonly AssetType[]
  badge?: ReactNode
  onDropAsset?: (asset: Asset) => void
  open?: LinkPress
  press?: LinkPress
  browse?: LinkPress
  /** A new file made for the slot, put in it and opened: a picture to paint. */
  create?: LinkPress
  busy?: boolean
  busyLabel?: string
  scId?: string
  /** The tooltip that explains the field, from the host's own factory (`HINT_LEFT`). */
  hint?: Record<string, string>
  /**
   * What the slot waits on, already worded (`GreyedGroup`): greyed, deaf to a choice, a drop, its
   * menu and its buttons.
   */
  waiting?: string
  menuExtra?: (close: () => void) => ReactNode
  /** The choices are files of the project: the list shows each beside its picture (`fileChoice`). */
  files?: boolean
}
type LinkFieldViewProps = LinkFieldProps & {
  choices: SelectOption<string>[]
  chosen?: LinkOption
  clearing?: () => void
  menu: ReturnType<typeof useContextMenu>
  shown?: string
}

function rowOpening(chosen: LinkOption | undefined, open: LinkPress | undefined) {
  if (!chosen || !open) return undefined
  return (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.closest('button')) return
    open.run()
  }
}

const dropping =
  ({ onDropAsset, onChange }: LinkFieldProps) =>
  (asset: Asset): void =>
    onDropAsset ? onDropAsset(asset) : onChange(asset.id)

const TAKES_NOTHING: readonly AssetType[] = []
const TAKE_NOTHING = (): void => {}

const hasLinkMenu = (props: LinkFieldViewProps): boolean =>
  Boolean(
    props.browse ||
    props.create ||
    (props.chosen && props.open) ||
    props.clearing ||
    props.menuExtra,
  )

function linkFieldView(props: LinkFieldViewProps) {
  const {
    label,
    value,
    onChange,
    emptyLabel,
    unnamedLabel,
    clearLabel,
    clearWhenEmpty,
    accepts,
    badge,
    open,
    press,
    browse,
    busy,
    busyLabel,
    scId,
    choices,
    chosen,
    menu,
    shown,
    waiting,
  } = props
  const reason = waiting ?? null
  return (
    <LinkFieldSlot
      // Still a target, its answer a refusal: the shell's fallback behind would take the drop.
      accepts={waiting && accepts ? TAKES_NOTHING : accepts}
      onDrop={waiting ? TAKE_NOTHING : dropping(props)}
      onContextMenu={!waiting && hasLinkMenu(props) ? menu.open : undefined}
      onDoubleClick={waiting ? undefined : rowOpening(chosen, open)}
    >
      <SelectField
        label={label}
        scId={scId}
        hint={props.hint}
        disabled={waiting !== undefined}
        options={choices}
        value={value ?? (unnamedLabel === undefined ? '' : null)}
        unnamedLabel={unnamedLabel}
        compactActions={!browse}
        onChange={id => onChange(id === '' ? null : id)}
        leading={
          <GreyedGroup reason={reason} className="flex shrink-0">
            <LinkFieldThumbnail
              {...{ badge, busy, busyLabel, chosen, label, open, press, shown }}
            />
          </GreyedGroup>
        }
        actions={
          <GreyedGroup reason={reason}>
            <LinkFieldActions
              {...{ browse, clearLabel, clearWhenEmpty, emptyLabel, value }}
              onClear={() => onChange(null)}
            />
          </GreyedGroup>
        }
      />
      {linkMenu(props)}
    </LinkFieldSlot>
  )
}

function linkMenu(props: LinkFieldViewProps) {
  const { browse, chosen, clearHint, clearLabel, clearing, create, menu, menuExtra, open } = props
  if (!menu.at) return null
  return (
    <LinkFieldMenu
      at={menu.at}
      onClose={menu.close}
      browse={browse}
      create={create}
      open={chosen && open}
      clear={clearing && { label: clearLabel, hint: clearHint, run: clearing }}
      extra={menuExtra?.(menu.close)}
    />
  )
}

export function LinkField(props: LinkFieldProps) {
  const { value, options, picturePath, emptyLabel, missingLabel, onChange, clearWhenEmpty, files } =
    props
  const chosen = useMemo(() => options.find(option => option.id === value), [options, value])
  const choices = useMemo(
    () => [
      ...(emptyLabel === undefined ? [] : [{ value: '', label: emptyLabel }]),
      ...(value !== null && !chosen ? [{ value, label: missingLabel, disabled: true }] : []),
      ...options.map(option =>
        files ? fileChoice(option.id, option.name) : { value: option.id, label: option.name },
      ),
    ],
    [options, value, chosen, emptyLabel, missingLabel, files],
  )
  const menu = useContextMenu()
  const clearing =
    emptyLabel === undefined || (value === null && !clearWhenEmpty)
      ? undefined
      : () => onChange(null)
  // The file held, or the one it hangs, read here rather than off the list: `useThumbnail` follows
  // its writes and its redraws, and a picture landing redraws this slot alone.
  const shown = useThumbnail(picturePath ?? chosen?.id ?? '')
  return createElement(linkFieldView, { ...props, choices, chosen, clearing, menu, shown })
}
