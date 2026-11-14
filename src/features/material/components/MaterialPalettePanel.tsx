import { mdiPaletteOutline } from '@mdi/js'
import { useCallback, useMemo, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CategoryPanel, type CategorySection } from '@/components/CategoryPanel/CategoryPanel'
import { EmptyState } from '@/components/EmptyState'
import { PanelFoldButton } from '@/components/TreeFoldButton'
import { useMaterialNodeTable } from '@/engine/materialNodes'
import { useFrontPath } from '@/features/shell/documents'
import { HINT_LEFT } from '@/helpers/tooltip'
import { categoryOf, paletteKinds, PALETTE_CATEGORIES } from '@/model/materialNodeTable'
import { materialDocuments } from '../materialDocuments'
import { familyLook } from '../materialFamilies'
import { placeInGraph } from '../materialView'
import { BASIC_SECTION, basicKinds, recentKinds, rememberKind } from '../paletteSections'
import { PALETTE_MIME } from './MaterialPalette'

/**
 * The kinds the material in front can hold, read alone: an edit of it redraws nothing here — or
 * why there are none, for the panel and its fold button (rule 9): no material in front, an
 * instance, whose graph is its parent's, or the material or the engine's node table still read.
 */
function usePalette(path: string | null): { kinds: readonly string[] } | { absent: string } {
  const type = materialDocuments.useEntries(state =>
    path ? state.entries[path]?.value.type : undefined,
  )
  const domain = materialDocuments.useEntries(state => {
    const asset = path ? state.entries[path]?.value : undefined
    return asset?.type === 'material' ? asset.domain : 'surface'
  })
  const table = useMaterialNodeTable()
  return useMemo(() => {
    if (!path) return { absent: 'material.paletteNeeds.material' }
    if (type === 'instance') return { absent: 'material.paletteNeeds.instance' }
    if (!table || !type) return { absent: 'material.loading' }
    return { kinds: paletteKinds(table, domain, type === 'function') }
  }, [domain, path, table, type])
}

/** The Palette's title row: its families fold once drawn, and it says why they are not. */
export function MaterialPaletteActions() {
  const { t } = useTranslation()
  const palette = usePalette(useFrontPath('material'))
  return (
    <PanelFoldButton panel="palette" absent={'absent' in palette ? t(palette.absent) : undefined} />
  )
}

/**
 * Palette: every node the graph in front can hold, by family — the right-click menu's list, kept
 * open beside the graph. A row is dragged onto the graph where it goes, or double-clicked (Enter
 * on the lit row) to land in the middle of what the graph shows; either is `material.addNode`.
 */
export function MaterialPalettePanel() {
  const { t } = useTranslation()
  const path = useFrontPath('material')
  const palette = usePalette(path)
  const onAdd = useCallback(
    (kind: string) => {
      if (path) placeInGraph(path, kind)
    },
    [path],
  )
  if ('absent' in palette)
    return <EmptyState icon={mdiPaletteOutline} message={t(palette.absent)} />
  return <PaletteBrowser key={path} kinds={palette.kinds} onAdd={onAdd} />
}

const dragNode = (kind: string, event: DragEvent) => {
  event.dataTransfer.setData(PALETTE_MIME, kind)
  event.dataTransfer.effectAllowed = 'copy'
  rememberKind(kind)
}

const sameKind = (kind: string) => kind

function PaletteBrowser({
  kinds,
  onAdd,
}: {
  kinds: readonly string[]
  onAdd: (kind: string) => void
}) {
  const { t } = useTranslation()
  // Only the families this graph can hold: a choice that empties the list is no choice.
  const sections = useMemo(
    (): readonly CategorySection<string>[] => [
      { id: BASIC_SECTION, title: t('material.categories.basic'), items: basicKinds(kinds) },
      ...PALETTE_CATEGORIES.map(one => ({
        id: one,
        title: t(`material.categories.${one}`),
        items: kinds.filter(kind => categoryOf(kind) === one),
      })),
    ],
    [kinds, t],
  )
  const recents = useMemo(
    () => ({ title: t('material.categories.recent'), read: () => recentKinds(kinds) }),
    [kinds, t],
  )
  const describe = useCallback(
    (kind: string) => {
      const look = familyLook(kind)
      const hint = t(`material.nodeHints.${kind}`)
      return {
        icon: look.icon,
        ink: look.ink,
        tile: look.tile,
        title: t(`material.nodeKinds.${kind}`),
        subtitle: hint,
        tip: HINT_LEFT(t('material.paletteRowHint', { hint })),
      }
    },
    [t],
  )
  return (
    <CategoryPanel
      panel="palette"
      scId="material.palette"
      sections={sections}
      recents={recents}
      keyOf={sameKind}
      describe={describe}
      categoryLabel={t('material.paletteCategory')}
      categoryHint={t('material.paletteCategoryHint')}
      onActivate={kind => {
        rememberKind(kind)
        onAdd(kind)
      }}
      onDragStart={dragNode}
    />
  )
}
