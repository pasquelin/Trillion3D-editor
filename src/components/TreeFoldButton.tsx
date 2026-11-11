import { mdiUnfoldLessHorizontal, mdiUnfoldMoreHorizontal } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useTreeFolds, type TreeFoldPanel } from '@/stores/treeFolds'
import { ToolButton } from './ToolButton'

/** What a panel's rows that fold are: what its button's tooltip says folds or opens. */
export type FoldedRows = 'groups' | 'folders' | 'categories' | 'branches'

/** The tooltip of each, folding then opening: the rows named, never the label said again. */
const HINTS: Record<FoldedRows, readonly [string, string]> = {
  groups: ['inspector.foldAllHint', 'inspector.unfoldAllHint'],
  folders: ['inspector.foldFoldersHint', 'inspector.unfoldFoldersHint'],
  categories: ['inspector.foldCategoriesHint', 'inspector.unfoldCategoriesHint'],
  branches: ['inspector.foldBranchesHint', 'inspector.unfoldBranchesHint'],
}

type TreeFoldButtonProps = {
  expanded: boolean
  /** Folds everything while something is open, else opens everything. */
  onClick: () => void
  /** What folds: groups, unless said. */
  folds?: FoldedRows
  /**
   * Already translated: why the tree holds nothing that folds. The button is then greyed, and its
   * tooltip says what would fold (rule 9), rather than doing nothing under a click.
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

type PanelFoldButtonProps = {
  panel: TreeFoldPanel
  folds: FoldedRows
  /**
   * Already translated: why the panel draws no tree now — no scene, a document still opening. The
   * button is then greyed and says so: no tree would hear its order, and a click would be lost.
   */
  absent: string
  /** Already translated: why the tree drawn holds nothing that folds (`TreeFoldButton`). */
  refusal?: string
}

/**
 * The fold button a panel publishes on its title row for the tree it holds: its word follows what
 * the tree draws open, and a click is the tree's order (`useFoldOrder`) — every branch folds, or
 * every one opens —, heard only while a tree is drawn.
 */
export function PanelFoldButton({ panel, folds, absent, refusal }: PanelFoldButtonProps) {
  const expanded = useTreeFolds(state => state[panel].anyExpanded)
  const drawn = useTreeFolds(state => state[panel].trees > 0)
  const ask = useTreeFolds(state => state.ask)
  return (
    <TreeFoldButton
      expanded={expanded}
      folds={folds}
      onClick={() => ask(panel)}
      refusal={drawn ? refusal : absent}
    />
  )
}
