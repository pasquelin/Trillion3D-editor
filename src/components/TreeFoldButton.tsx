import { mdiUnfoldLessHorizontal, mdiUnfoldMoreHorizontal } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { treesShow, useTreeFolds, type TreeFoldPanel } from '@/stores/treeFolds'
import { ToolButton } from './ToolButton'

/** What a panel's rows that fold are: what its button's tooltip says folds or opens. */
type FoldedRows = 'groups' | 'folders' | 'categories' | 'branches'

/** The tooltip of each, folding then opening: the rows named, never the label said again. */
const HINTS: Record<FoldedRows, readonly [string, string]> = {
  groups: ['inspector.foldAllHint', 'inspector.unfoldAllHint'],
  folders: ['inspector.foldFoldersHint', 'inspector.unfoldFoldersHint'],
  categories: ['inspector.foldCategoriesHint', 'inspector.unfoldCategoriesHint'],
  branches: ['inspector.foldBranchesHint', 'inspector.unfoldBranchesHint'],
}

/**
 * What a panel's fold button (`PanelFoldButton`) says: what its rows are, why it is greyed with no
 * tree drawn (`absent`) — unless the panel says it, a reason that changes —, and with no row of it
 * holding others (`bare`).
 */
type PanelFolds = { folds: FoldedRows; absent: string; bare: string }

/** A list of things by category, whose body is drawn with the panel. */
const CATEGORY_LIST: PanelFolds = {
  folds: 'categories',
  absent: 'common.loading',
  bare: 'inspector.nothingFoldsCategories',
}

const PANEL_FOLDS: Record<TreeFoldPanel, PanelFolds> = {
  explorer: { folds: 'folders', absent: 'common.loading', bare: 'inspector.nothingFoldsFolders' },
  scene: {
    folds: 'branches',
    absent: 'common.needs.openScene',
    bare: 'inspector.nothingFoldsBranches',
  },
  palette: { ...CATEGORY_LIST, absent: 'material.loading' },
  place: { ...CATEGORY_LIST, absent: 'common.needs.openScene' },
  motions: CATEGORY_LIST,
  library: CATEGORY_LIST,
  libraryWindow: CATEGORY_LIST,
  libraryStart: CATEGORY_LIST,
  layers: { folds: 'groups', absent: 'imageMenu.needs.loading', bare: 'layers.nothingToFold' },
}

type TreeFoldButtonProps = {
  expanded: boolean
  /** Folds everything while something is open, else opens everything. */
  onClick: () => void
  /** What folds: groups, unless said. */
  folds?: FoldedRows
  /**
   * Already translated: why there is nothing to fold. The button is then greyed, and its tooltip
   * says why (rule 9), rather than doing nothing under a click.
   */
  refusal?: string
}

/** The same one-button fold gesture as the Inspector, for tree-shaped panels. */
export function TreeFoldButton({
  expanded,
  onClick,
  folds = 'groups',
  refusal,
}: TreeFoldButtonProps) {
  const { t } = useTranslation()
  const [fold, unfold] = HINTS[folds]

  return (
    <ToolButton
      icon={expanded ? mdiUnfoldLessHorizontal : mdiUnfoldMoreHorizontal}
      label={t(expanded ? 'inspector.foldAll' : 'inspector.unfoldAll')}
      description={refusal ?? t(expanded ? fold : unfold)}
      tooltip={TIP_BOTTOM}
      variant="header"
      disabled={refusal !== undefined}
      onClick={onClick}
    />
  )
}

/**
 * The fold button a panel publishes on its title row for the trees it draws: its word follows
 * what they draw open, and a click is their order (`useFoldOrder`) — every branch folds, or every
 * one opens. Greyed, saying why, while no tree is drawn to hear it — `absent`, already translated,
 * when the reason changes with the panel's state — or none has a branch: a click would be lost.
 */
export function PanelFoldButton({ panel, absent }: { panel: TreeFoldPanel; absent?: string }) {
  const { t } = useTranslation()
  const shown = useTreeFolds(state => treesShow(state, panel))
  const ask = useTreeFolds(state => state.ask)
  const said = PANEL_FOLDS[panel]
  const refusal =
    shown === 'absent' ? (absent ?? t(said.absent)) : shown === 'bare' ? t(said.bare) : undefined
  return (
    <TreeFoldButton
      expanded={shown === 'open'}
      folds={said.folds}
      onClick={() => ask(panel)}
      refusal={refusal}
    />
  )
}
