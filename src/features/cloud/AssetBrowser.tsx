import { mdiDownloadOutline, mdiFolderSearchOutline, mdiImageMultipleOutline } from '@mdi/js'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { activeProvidersOf } from '@shared/domain/account'
import { CLOUD_IDS } from '@shared/domain/aiCloud'
import type { JobFailure } from '@shared/domain/failure'
import {
  CLOUD_ASSET_TYPES,
  type AssetBadge,
  type CloudAsset,
  type CloudAssetType,
  type CloudPage,
} from '@shared/domain/cloudAsset'
import { Collection } from '@/components/Collection/Collection'
import { Button } from '@/components/Button'
import { closingRow } from '@/components/closingRow'
import { ContextMenu } from '@/components/ContextMenu'
import { EmptyState } from '@/components/EmptyState'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { PANEL_FOOT } from '@/components/styles'
import { act } from '@/core/actions/registry'
import { useContentStore } from '@/features/content/contentStore'
import { MissingCredentials, useConfigureKeys } from '@/features/shell/MissingCredentials'
import { cn } from '@/helpers/cn'
import { isFiltered } from '@/helpers/collectionState'
import { applySelection } from '@/helpers/selection'
import { HINT_RIGHT, HINT_TOP } from '@/helpers/tooltip'
import { useAutomaticPulls } from '@/hooks/useAutomaticPulls'
import { SEARCH_DELAY_MS, useDebounced } from '@/hooks/useDebounced'
import { usePages, type Page } from '@/hooks/usePages'
import { usePointerMenu } from '@/hooks/usePointerMenu'
import { failureMessageKey, isKeyFailure } from '@/services/failureMessage'
import { generation } from '@/services/generation'
import { useAccounts } from '@/stores/accounts'
import { AssetCard } from './AssetCard'
import { AssetRow } from './AssetRow'
import { CloudAssetInspector } from './CloudAssetInspector'
import { pickedWith, setPicked, setShown, useCloud } from './cloudStore'
import { libraryTypes } from './facets'
import { askPull, openFetched } from './pull'
import { useHeldAssets } from './useHeldAssets'

/** How much of a listing one page asks for. The scroll asks for the next. */
const LIBRARY_PAGE = 60

/**
 * How many tiles are worth pulling for before the scroll takes over: `image` cannot be asked of the
 * API, so that kind is filtered here and a page of sixty can draw one tile.
 */
const SURFACE_ROWS = 24

const pageOf = (page: CloudPage): Page<CloudAsset> => ({
  items: page.assets,
  cursor: page.cursor,
  ...(page.refused ? { refused: page.refused } : {}),
  ...(page.seen ? { seen: page.seen } : {}),
})

/**
 * What the account already generated, in the Content Browser's file area — ADS's `AssetBrowser`.
 * It lists what the account holds, asked of the API: the index matches a prompt this side never
 * sees. No key is asked first: an empty list would say the account holds nothing.
 */
export function AssetBrowser() {
  const { t } = useTranslation()
  const accounts = useAccounts(state => state.accounts)
  const held = activeProvidersOf(accounts)
  if (!CLOUD_IDS.some(cloud => held.has(cloud))) {
    return <MissingCredentials icon={mdiImageMultipleOutline} message={t('assets.noKey')} />
  }
  return <LibraryList />
}

function LibraryList() {
  const { t } = useTranslation()
  const collection = useContentStore(state => state.library)
  const search = useDebounced(collection.search.trim(), SEARCH_DELAY_MS)
  const types = libraryTypes(collection)
  const library = usePages([types, search], from =>
    generation.library
      .browse({
        pageSize: LIBRARY_PAGE,
        ...(types.length > 0 ? { types } : {}),
        ...(search ? { text: search } : {}),
        ...from,
      })
      .then(pageOf),
  )
  const assets = library.items
  // Bumped by « Lire la suite »: the press is worth as many pages as a new question.
  const [readOn, setReadOn] = useState(0)
  const pullDue = useAutomaticPulls({
    key: `${library.asked} ${readOn}`,
    drawn: assets.length,
    wanted: SURFACE_ROWS,
    fetching: library.fetching,
    answered: library.pagesRead,
    ask: library.exhausted ? null : library.more,
  })
  const reading = library.fetching || pullDue
  const readOnPages = library.exhausted
    ? null
    : () => {
        setReadOn(count => count + 1)
        library.more()
      }
  // Too few tiles to scroll: the pulls above read what they are worth, and each page costs a quota,
  // so the rest is asked for by a press rather than by an end of list always in sight.
  const short = assets.length < SURFACE_ROWS

  const picked = useCloud(state => state.picked)
  const moving = useCloud(state => state.moving)
  const ids = useMemo(() => assets.map(asset => asset.id), [assets])
  const held = useHeldAssets(ids)
  const [expanded, setExpanded] = useState<string | null>(null)
  const menu = usePointerMenu()
  const [menuFor, setMenuFor] = useState<readonly string[]>([])

  // The foot of the browser says what this list holds; a picked range, and the menu raised on it,
  // address this list alone.
  useEffect(() => setShown(assets.length), [assets.length])
  const closeMenu = menu.close
  useEffect(
    () => () => {
      setPicked([])
      closeMenu()
    },
    [library.asked, closeMenu],
  )

  const badgeLabels = useMemo(
    () =>
      new Map<AssetBadge, string>([
        ['remote-only', t('assets.badge.remote-only')],
        ['synced', t('assets.badge.synced')],
        ['fetching', t('assets.badge.fetching')],
      ]),
    [t],
  )
  const typeLabels = useMemo(
    () =>
      new Map<CloudAssetType, string>(
        CLOUD_ASSET_TYPES.map(type => [type, t(`assetTypes.${type}`)]),
      ),
    [t],
  )
  const hints = useMemo(
    () => ({ pull: HINT_TOP(t('assets.fetchHint')), held: HINT_TOP(t('assets.heldHint')) }),
    [t],
  )
  const badgeOf = (asset: CloudAsset): AssetBadge => {
    if (moving.includes(asset.id)) return 'fetching'
    return held.has(asset.id) ? 'synced' : 'remote-only'
  }
  const hintOf = (asset: CloudAsset) => (held.has(asset.id) ? hints.held : hints.pull)

  const raiseMenu = (asset: CloudAsset) => {
    const acted = pickedWith(asset.id)
    if (!picked.includes(asset.id)) setPicked([asset.id])
    setMenuFor(acted)
    menu.open()
  }
  const [only] = menuFor
  const heldAt = menuFor.length === 1 && only !== undefined ? held.get(only) : undefined
  const menuRows: MenuRowSpec[] = [
    closingRow(
      {
        key: 'fetch',
        icon: mdiDownloadOutline,
        label: t('assets.fetchAction', { count: menuFor.length }),
        tip: HINT_RIGHT(t('assets.fetchActionHint')),
      },
      () => void askPull(menuFor),
    ),
    ...(heldAt === undefined
      ? []
      : [
          closingRow(
            {
              key: 'reveal',
              icon: mdiFolderSearchOutline,
              label: t('content.menu.reveal'),
              tip: HINT_RIGHT(t('content.menu.revealHint')),
            },
            () => act('files.reveal', { path: heldAt }),
          ),
        ]),
  ]

  return (
    <div className="min-h-0 flex-1" onContextMenuCapture={menu.capture}>
      <Collection<CloudAsset>
        label={t('assets.sourceName.mine')}
        multiple
        items={assets}
        state={collection}
        rowHeight="media"
        selectedIds={picked}
        onSelect={(_, chosenIds, mode) => setPicked(applySelection(picked, chosenIds, mode))}
        onPressRoot={() => setPicked([])}
        {...(short ? {} : { onReachEnd: library.more })}
        onActivate={asset => void openFetched(asset.id)}
        onContextMenu={raiseMenu}
        renderCard={asset => (
          <AssetCard
            asset={asset}
            badge={badgeOf(asset)}
            badgeLabels={badgeLabels}
            typeLabels={typeLabels}
            hint={hintOf(asset)}
          />
        )}
        renderRow={asset => (
          <AssetRow
            asset={asset}
            typeLabel={typeLabels.get(asset.type) ?? asset.type}
            badge={badgeOf(asset)}
            badgeLabels={badgeLabels}
            hint={hintOf(asset)}
          />
        )}
        expandedId={expanded}
        canOpen={() => true}
        onToggleRow={asset => setExpanded(current => (current === asset.id ? null : asset.id))}
        renderRowDetail={asset => <CloudAssetInspector asset={asset} />}
        empty={
          <LibraryEmpty
            reading={reading}
            refusal={library.refusal}
            narrowed={isFiltered(collection)}
            retry={library.retry}
            readOn={readOnPages}
          />
        }
        footer={
          short && assets.length > 0 && readOnPages && !reading ? (
            <div className={cn(PANEL_FOOT, 'flex justify-center')}>
              <Button {...HINT_TOP(t('assets.readOnHint'))} onClick={readOnPages}>
                {t('assets.readOn')}
              </Button>
            </div>
          ) : undefined
        }
      />
      {menu.at && menuFor.length > 0 && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(menuRows, menu.close)}
        </ContextMenu>
      )}
    </div>
  )
}

/**
 * What an empty list means: a page on its way, refused, more left to read, narrowed, or truly empty
 * — ADS's `emptyAssetMessage`. A refusal says why after ADS's sentence, and what gets past it. The
 * pages read can hold nothing that shows while more remain, `image` being filtered on this side:
 * « nothing matches » would be false, and an empty list has no scroll to ask for the next.
 */
function LibraryEmpty({
  reading,
  refusal,
  narrowed,
  retry,
  readOn,
}: {
  reading: boolean
  refusal: JobFailure | null
  narrowed: boolean
  retry: () => void
  readOn: (() => void) | null
}) {
  const { t } = useTranslation()
  const configure = useConfigureKeys()
  const icon = mdiImageMultipleOutline
  if (reading) return <EmptyState icon={icon} message={t('collection.loading')} />
  if (refusal) {
    return (
      <EmptyState
        icon={icon}
        // ADS's sentence, then why in the editor's own words: a quoted `detail` is for the
        // machine's text, and this one the editor wrote.
        message={`${t('assets.libraryRefused')} ${t(failureMessageKey(refusal))}`}
        action={{
          label: t('actions.retry'),
          hint: t('assets.libraryRefusedHint'),
          onClick: retry,
        }}
        {...(isKeyFailure(refusal) ? { secondary: configure } : {})}
      />
    )
  }
  if (readOn) {
    return (
      <EmptyState
        icon={icon}
        message={t('assets.nothingYet')}
        action={{ label: t('assets.readOn'), hint: t('assets.readOnHint'), onClick: readOn }}
      />
    )
  }
  return (
    <EmptyState icon={icon} message={t(narrowed ? 'collection.noMatch' : 'assets.noneRemote')} />
  )
}
