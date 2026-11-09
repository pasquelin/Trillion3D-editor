import { mdiUnfoldLessHorizontal, mdiUnfoldMoreHorizontal } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { ToolButton } from './ToolButton'

type TreeFoldButtonProps = {
  expanded: boolean
  onFold: () => void
  onUnfold: () => void
  /**
   * Already translated: why the tree holds nothing that folds. The button is then greyed, and its
   * tooltip says what would fold (rule 9), rather than doing nothing under a click.
   */
  refusal?: string
}

/** The same one-button fold gesture as the Inspector, for tree-shaped panels. */
export function TreeFoldButton({ expanded, onFold, onUnfold, refusal }: TreeFoldButtonProps) {
  const { t } = useTranslation()

  return (
    <ToolButton
      icon={expanded ? mdiUnfoldLessHorizontal : mdiUnfoldMoreHorizontal}
      label={t(expanded ? 'inspector.foldAll' : 'inspector.unfoldAll')}
      description={refusal ?? t(expanded ? 'inspector.foldAllHint' : 'inspector.unfoldAllHint')}
      tooltip={TIP_BOTTOM}
      variant="header"
      disabled={refusal !== undefined}
      onClick={expanded ? onFold : onUnfold}
    />
  )
}
