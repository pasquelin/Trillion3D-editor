import { mdiUnfoldLessHorizontal, mdiUnfoldMoreHorizontal } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useTreeFolds, type TreeFoldPanel } from '@/stores/treeFolds'
import { ToolButton } from './ToolButton'

type TreeFoldButtonProps = {
  expanded: boolean
  /** Folds everything while something is open, else opens everything. */
  onClick: () => void
  /**
   * Already translated: why the tree holds nothing that folds. The button is then greyed, and its
   * tooltip says what would fold (rule 9), rather than doing nothing under a click.
   */
  refusal?: string
}

/** The same one-button fold gesture as the Inspector, for tree-shaped panels. */
export function TreeFoldButton({ expanded, onClick, refusal }: TreeFoldButtonProps) {
  const { t } = useTranslation()

  return (
    <ToolButton
      icon={expanded ? mdiUnfoldLessHorizontal : mdiUnfoldMoreHorizontal}
      label={t(expanded ? 'inspector.foldAll' : 'inspector.unfoldAll')}
      description={refusal ?? t(expanded ? 'inspector.foldAllHint' : 'inspector.unfoldAllHint')}
      tooltip={TIP_BOTTOM}
      variant="header"
      disabled={refusal !== undefined}
      onClick={onClick}
    />
  )
}

/**
 * The fold button a panel publishes on its title row for the tree it holds: its word follows what
 * the tree draws open, and a click is the tree's order (`useFoldOrder`) — every branch folds, or
 * every one opens.
 */
export function PanelFoldButton({ panel, refusal }: { panel: TreeFoldPanel; refusal?: string }) {
  const expanded = useTreeFolds(state => state[panel].anyExpanded)
  const ask = useTreeFolds(state => state.ask)
  return <TreeFoldButton expanded={expanded} onClick={() => ask(panel)} refusal={refusal} />
}
