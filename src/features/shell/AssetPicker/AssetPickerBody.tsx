import { mdiImageSearchOutline } from '@mdi/js'
import { Input } from '@/components/Input'
import { useMemo, useRef } from 'react'
import type { AssetType } from '@shared/domain/asset'
import { Button } from '@/components/Button'
import { EmptyState } from '@/components/EmptyState'
import { useOfMaterialTypes, type MaterialType } from '@/features/material/useMaterialTypes'
import { cn } from '@/helpers/cn'
import { useDismiss } from '@/hooks/useDismiss'
import { useProjectPictures } from '@/hooks/useProjectPictures'
import { AssetPickerTile } from './AssetPickerTile'

type AssetPickerBodyProps = {
  accepts: readonly AssetType[]
  /** Of the `.mtlx` files, the types offered (`AssetPickRequest`). */
  materialTypes?: readonly MaterialType[]
  /** The file left out (`AssetPickRequest`). */
  without?: string
  search: string
  onSearch: (search: string) => void
  titleId: string
  /** `null` calls the choice off. */
  settle: (assetId: string | null) => void
  labels: Record<'title' | 'search' | 'empty' | 'cancel', string>
}

/**
 * The window itself — AI Desktop Studio's `AssetPickerBody`, split from the shell that registers
 * it so the project is listed ONLY while it is up: hooks cannot be called conditionally, and a
 * picker mounted for the session would list the project for as long as the editor runs.
 */
export function AssetPickerBody({
  accepts,
  materialTypes,
  without,
  search,
  onSearch,
  titleId,
  settle,
  labels,
}: AssetPickerBodyProps) {
  // The project's own files: the editor has no catalogue beyond them.
  const { kept: found, reading } = useOfMaterialTypes(useProjectPictures(accepts), materialTypes)
  const surface = useRef<HTMLDivElement>(null)

  // On the DOCUMENT: the press that opens this window leaves the focus on `<body>`, so a handler
  // on the dialog caught no Escape. `onLeave` is a NO-OP and not `undefined`, which a default
  // parameter would read as "unset" and answer the choice on the first ⌘-Tab.
  useDismiss(
    () => settle(null),
    surface,
    null,
    () => {},
  )

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return found.filter(
      asset => asset.id !== without && (needle === '' || asset.name.toLowerCase().includes(needle)),
    )
  }, [found, search, without])

  return (
    <div className="bg-scrim fixed inset-0 z-60 flex items-center justify-center p-8">
      <div
        ref={surface}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'border-border bg-surface flex max-h-full w-full max-w-3xl flex-col gap-3',
          'rounded-(--radius-sc-lg) border p-4 shadow-(--sc-shadow-floating)',
        )}
      >
        <h2 id={titleId} className="text-text m-0 text-sm font-medium">
          {labels.title}
        </h2>

        <Input
          data-sc="field:assetPicker.search"
          type="search"
          autoFocus
          value={search}
          placeholder={labels.search}
          aria-label={labels.search}
          onChange={event => onSearch(event.target.value)}
        />

        {shown.length === 0 ? (
          // Not while a `.mtlx` is read for its type: the window would say « none », then list it.
          !reading && <EmptyState icon={mdiImageSearchOutline} message={labels.empty} />
        ) : (
          <ul className="m-0 grid list-none grid-cols-4 gap-2 overflow-y-auto p-0 pe-2">
            {shown.map(asset => (
              <li key={asset.id}>
                <button
                  type="button"
                  onClick={() => settle(asset.id)}
                  className="w-full cursor-pointer border-none bg-transparent p-0"
                >
                  <AssetPickerTile asset={asset} />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex justify-end">
          <Button onClick={() => settle(null)}>{labels.cancel}</Button>
        </div>
      </div>
    </div>
  )
}
