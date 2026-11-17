import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { PanelId } from './panels'

type PanelComponent = LazyExoticComponent<ComponentType>

/** What a panel draws, as the studio's `ToolDefinition`. */
type PanelDefinition = {
  Content: PanelComponent
  /** What it publishes on its title row. Absent for a panel that publishes nothing there. */
  Actions?: PanelComponent
  /**
   * False for a panel whose title row carries buttons only: in the bottom band they then stand at
   * the end of the row, by the close button, rather than against the title. A bar takes the row.
   */
  fillActions?: false
}

/** One export of a module, loaded on demand: `lazy` only takes a default. */
function loaded<Name extends string>(
  load: () => Promise<Record<Name, ComponentType>>,
  name: Name,
): PanelComponent {
  return lazy(async () => ({ default: (await load())[name] }))
}

// Details, World Settings, Render Quality, the game mode and the generator each fold their own sections with the
// same button, as the studio's inspector does (`SectionFoldScope`).
const FOLD_SECTIONS = loaded(() => import('@/features/details/Details'), 'DetailsActions')

/**
 * Every panel and what its header carries, as the studio's `toolComponents.ts`: held at the
 * module's level, since `lazy()` gives a fresh component every call and a panel handed a new one
 * would remount, losing its scroll, its selection and whatever was being typed in it. `import()`
 * takes a literal, so each module is named here once per half.
 */
const PANELS: Record<PanelId, PanelDefinition> = {
  outliner: {
    Content: loaded(() => import('@/features/gui/GuiPanels'), 'OutlinerPanel'),
    Actions: loaded(() => import('@/features/gui/GuiPanels'), 'OutlinerPanelActions'),
  },
  place: {
    Content: loaded(() => import('@/features/place/PlaceActors'), 'PlaceActors'),
    Actions: loaded(() => import('@/features/place/PlaceActors'), 'PlaceActorsActions'),
  },
  generator: {
    Content: loaded(
      () => import('@/features/generation/components/Generator/Generator'),
      'Generator',
    ),
    Actions: FOLD_SECTIONS,
  },
  landscape: {
    Content: loaded(() => import('@/features/landscape/LandscapePanel'), 'LandscapePanel'),
  },
  foliage: { Content: loaded(() => import('@/features/foliage/FoliagePanel'), 'FoliagePanel') },
  motions: {
    Content: loaded(() => import('@/features/character/components/MotionsPanel'), 'MotionsPanel'),
  },
  details: {
    Content: loaded(() => import('@/features/gui/GuiPanels'), 'DetailsPanel'),
    Actions: FOLD_SECTIONS,
  },
  quality: {
    Content: loaded(() => import('@/features/quality/QualityPanel'), 'QualityPanel'),
    Actions: FOLD_SECTIONS,
  },
  gameMode: {
    Content: loaded(() => import('@/features/gameMode/GameModePanel'), 'GameModePanel'),
    Actions: FOLD_SECTIONS,
  },
  sequenceEditor: {
    Content: loaded(
      () => import('@/features/sequenceEditor/components/SequenceEditorPanel'),
      'SequenceEditorPanel',
    ),
    Actions: loaded(
      () => import('@/features/sequenceEditor/components/SequenceEditorPanel'),
      'SequenceEditorPanelActions',
    ),
  },
  content: {
    Content: loaded(() => import('@/features/content/ContentBrowser'), 'ContentBrowser'),
    Actions: loaded(() => import('@/features/content/ContentBrowser'), 'ContentBrowserActions'),
  },
  library: {
    Content: loaded(() => import('@/features/library/LibraryPanel'), 'LibraryPanel'),
    Actions: loaded(() => import('@/features/library/LibraryPanel'), 'LibraryPanelActions'),
  },
  log: {
    Content: loaded(() => import('@/features/log/OutputLog'), 'OutputLog'),
    Actions: loaded(() => import('@/features/log/OutputLog'), 'OutputLogActions'),
  },
  problems: { Content: loaded(() => import('@/features/code/Problems'), 'Problems') },
  history: {
    Content: loaded(() => import('@/features/history/UndoHistory'), 'UndoHistory'),
    Actions: loaded(() => import('@/features/history/UndoHistory'), 'UndoHistoryActions'),
    fillActions: false,
  },
  preview: {
    Content: loaded(
      () => import('@/features/material/components/MaterialPreviewPanel'),
      'MaterialPreviewPanel',
    ),
  },
  palette: {
    Content: loaded(
      () => import('@/features/material/components/MaterialPalettePanel'),
      'MaterialPalettePanel',
    ),
    Actions: loaded(
      () => import('@/features/material/components/MaterialPalettePanel'),
      'MaterialPaletteActions',
    ),
  },
  layers: {
    Content: loaded(() => import('@/features/image/components/LayersPanel'), 'LayersPanel'),
    Actions: loaded(() => import('@/features/image/components/LayersPanel'), 'LayersPanelActions'),
  },
  text: {
    Content: loaded(() => import('@/features/image/components/TextPanel'), 'TextPanel'),
    Actions: FOLD_SECTIONS,
  },
  stats: {
    Content: loaded(
      () => import('@/features/material/components/MaterialStatsPanel'),
      'MaterialStatsPanel',
    ),
    Actions: loaded(
      () => import('@/features/material/components/MaterialStatsPanel'),
      'MaterialStatsActions',
    ),
  },
}

export function panelDefinition(id: PanelId): PanelDefinition {
  return PANELS[id]
}

/**
 * Whether a panel publishes anything on its title row — answered from the table, so the shell
 * can ask before the panel's chunk has arrived: the header lays itself out on the first paint.
 */
export function hasActions(id: PanelId): boolean {
  return PANELS[id].Actions !== undefined
}
