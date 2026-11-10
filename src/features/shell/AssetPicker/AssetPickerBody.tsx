import { mdiImageSearchOutline } from '@mdi/js'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { foldForSearch } from '@shared/text'
import { assetNameOf, shownPathOf } from '@/components/AssetField/assetChoice'
import { Collection } from '@/components/Collection/Collection'
import { CollectionBar } from '@/components/CollectionBar/CollectionBar'
import { EmptyState } from '@/components/EmptyState'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { Row } from '@/components/Row'
import { WindowButton } from '@/components/WindowButton'
import { WindowNav } from '@/components/WindowNav/WindowNav'
import { WindowNavItem } from '@/components/WindowNav/WindowNavItem'
import { FilePicture } from '@/features/content/FilePicture'
import { useProjectFolderName } from '@/features/content/useProjectFolderName'
import {
  DEFAULT_COLLECTION_STATE,
  selectedValues,
  type CollectionState,
} from '@/helpers/collectionState'
import { HINT_TOP } from '@/helpers/tooltip'
import { ofKinds } from '@/hooks/useProjectAssets'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import { useOfMaterialTypes } from '@/features/material/useMaterialTypes'
import { assetKindOf, type AssetKind } from '@/model/project'
import { basename, dirname } from '@/vfs/types'
import type { AssetPickRequest } from '../assetPicker'
import { AssetPickerTile } from './AssetPickerTile'

const SIZE: WindowSize = { width: 880, height: 620, minWidth: 520, minHeight: 360 }

/** The facet narrowing the window to one kind of file. */
const TYPE = 'type'

/** One file of the window, with what its search, its kind and its folder read. */
type PickerItem = { id: string; name: string; kind: AssetKind; folder: string; text: string }

/** How the window last showed its files — tiles or list, their size — kept while the editor runs. */
let lastView: CollectionState = DEFAULT_COLLECTION_STATE

/**
 * The folder an asset sits in, as the Content Browser shows it: a compiled model is one asset, in
 * the folder holding it — never its own folder, nor the compiler's inside it (`native`, `full`).
 */
const folderOf = (path: string): string => dirname(shownPathOf(path))

/** Every folder holding a file offered, with the folders above it: the column's tree. */
function foldersOf(items: readonly PickerItem[]): string[] {
  const folders = new Set<string>()
  for (const { folder } of items) {
    const parts = folder.split('/').filter(Boolean)
    for (let at = 1; at <= parts.length; at++) folders.add(parts.slice(0, at).join('/'))
  }
  return [...folders].sort((one, other) => one.localeCompare(other))
}

/** The files the search, the kind and the folder chosen leave. */
function shownOf(items: readonly PickerItem[], state: CollectionState, folder: string | null) {
  const words = foldForSearch(state.search).split(/\s+/).filter(Boolean)
  const kind = selectedValues(state, TYPE)[0]
  return items.filter(
    item =>
      (folder === null || item.folder === folder || item.folder.startsWith(`${folder}/`)) &&
      (kind === undefined || item.kind === kind) &&
      words.every(word => item.text.includes(word)),
  )
}

type AssetPickerBodyProps = {
  request: AssetPickRequest
  /** `null` calls the choice off. */
  settle: (assetId: string | null) => void
}

/**
 * The window itself — AI Desktop Studio's `AssetPickerBody`, grown into the editor's window: the
 * folders in its column, a search, the kinds, tiles or a list and their size, every file of the
 * field drawn only once on screen. A click picks, a double-click or Enter chooses. Split from the
 * shell that registers it so the project is listed ONLY while it is up.
 */
export function AssetPickerBody({ request, settle }: AssetPickerBodyProps) {
  const { t } = useTranslation()
  const root = useProjectFolderName()
  const listing = ofKinds(request.accepts)
  const indexed = useProjectPaths(listing.keep, listing.key)
  const asked = useMemo(() => (request.paths ?? indexed).map(id => ({ id })), [request, indexed])
  // Of the `.mtlx` files, those holding what the field takes, each read once: the window says
  // nothing of « none » while one is on its way.
  const { kept, reading } = useOfMaterialTypes(asked, request.materialTypes)
  const paths = useMemo(
    () => kept.flatMap(one => (one.id === request.without ? [] : [one.id])),
    [kept, request.without],
  )
  const [state, setState] = useState(() => ({ ...lastView, search: '', selections: {} }))
  const [folder, setFolder] = useState<string | null>(null)
  const [picked, setPicked] = useState(request.value ?? null)
  const items = useMemo(
    () =>
      paths.map(path => {
        const name = assetNameOf(path)
        return {
          id: path,
          name,
          kind: assetKindOf(path),
          folder: folderOf(path),
          text: foldForSearch(`${name} ${shownPathOf(path)}`),
        }
      }),
    [paths],
  )
  const folders = useMemo(() => foldersOf(items), [items])
  const kinds = useMemo(() => [...new Set(items.map(item => item.kind))], [items])
  const shown = useMemo(() => shownOf(items, state, folder), [items, state, folder])
  const view = (next: CollectionState) => {
    lastView = next
    setState(next)
  }
  const choose = picked !== null && items.some(item => item.id === picked) ? picked : null
  // What is picked, named by its kind: « Choose a 3D model », never the field's own words.
  const [only] = request.accepts
  const title =
    request.accepts.length === 1 && only
      ? t(`assets.picker.titles.${only}`)
      : t('assets.picker.anyFile')

  return (
    <ModalWindow
      title={title}
      size={SIZE}
      onClose={() => settle(null)}
      navLabel={t('assets.picker.folders')}
      nav={
        <WindowNav>
          <WindowNavItem
            active={folder === null}
            hint={t('assets.picker.allFoldersHint')}
            className="gap-2 px-2"
            onSelect={() => setFolder(null)}
          >
            {root}
          </WindowNavItem>
          {folders.map(one => (
            <WindowNavItem
              key={one}
              active={folder === one}
              depth={one.split('/').length}
              hint={t('assets.picker.folderHint', { folder: one })}
              className="gap-2 px-2"
              onSelect={() => setFolder(one)}
            >
              <span className="truncate">{basename(one)}</span>
            </WindowNavItem>
          ))}
        </WindowNav>
      }
      footer={
        <footer className="border-base-300 flex shrink-0 items-center justify-end gap-2 border-t px-4 py-2">
          <WindowButton
            variant="secondary"
            {...HINT_TOP(t('assets.picker.cancelHint'))}
            onClick={() => settle(null)}
          >
            {t('assets.pickCancel')}
          </WindowButton>
          <WindowButton
            {...HINT_TOP(choose ? t('assets.picker.chooseHint') : t('assets.picker.pickFirst'))}
            disabled={choose === null}
            onClick={() => choose !== null && settle(choose)}
          >
            {t('assets.picker.choose')}
          </WindowButton>
        </footer>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <CollectionBar
          scId="assetPicker"
          layout="inline"
          growSearch
          state={state}
          onChange={view}
          facets={
            kinds.length > 1
              ? [
                  {
                    key: TYPE,
                    label: t('assets.type'),
                    hint: t('assets.picker.typeHint'),
                    options: kinds.map(kind => ({
                      value: kind,
                      label: t(`content.kinds.${kind}`),
                    })),
                  },
                ]
              : undefined
          }
          className="px-2 pt-2"
        />
        <div className="min-h-0 flex-1">
          <Collection
            label={request.label}
            items={shown}
            state={state}
            selectedIds={choose === null ? [] : [choose]}
            onSelect={item => setPicked(item.id)}
            onActivate={item => settle(item.id)}
            renderCard={item => <AssetPickerTile path={item.id} name={item.name} />}
            renderRow={item => (
              <Row
                media={<FilePicture path={item.id} />}
                title={item.name}
                subtitle={item.folder || root}
                hint={shownPathOf(item.id)}
              />
            )}
            empty={
              !reading && (
                <EmptyState
                  icon={mdiImageSearchOutline}
                  message={
                    items.length === 0 ? t('assets.pickEmpty') : t('assets.picker.nothingFound')
                  }
                />
              )
            }
          />
        </div>
      </div>
    </ModalWindow>
  )
}
