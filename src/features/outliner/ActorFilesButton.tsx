import { mdiOpenInNew } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { renderMenuRows } from '@/components/menuRows'
import { ROW_CONTROL_GUARDS } from '@/components/rowControlGuards'
import { TREE_PINNED } from '@/components/TreeViewRow'
import { openProjectAsset } from '@/features/content/contentCommands'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { actorFileRows, actorFileWords, type ActorFile } from './actorFileRows'

/**
 * ↗ at the end of an actor's row: opens the file it is made of — its model, its script, the avatar
 * of a Player Start —, or lists them when it has several. A row with none keeps the empty slot, so
 * every name ends where the others do.
 */
export function ActorFilesButton({ files }: { files: readonly ActorFile[] }) {
  const { t } = useTranslation()
  const [only] = files
  if (!only) return <span aria-hidden="true" className={TREE_PINNED} />

  const words = files.length === 1 ? actorFileWords(only, t) : null
  return (
    // Kept from the row (`ROW_CONTROL_GUARDS`): a press on a row of the menu bubbles here too,
    // through React's tree, portal or not.
    <span className={TREE_PINNED} {...ROW_CONTROL_GUARDS}>
      <MenuButton
        icon={mdiOpenInNew}
        label={words ? words.label : t('outliner.openFiles')}
        description={words ? words.hint : t('outliner.openFilesHint')}
        tooltip={TIP_RIGHT}
        variant="row"
        // One file is no menu: the click opens it (`onAct`).
        rowCount={files.length}
        opensOnClick
        // One per row: going down the column must not raise a menu over each next row.
        opensOnHover={false}
        rows={close => renderMenuRows(actorFileRows(files, t), close)}
        onAct={() => void openProjectAsset(only.path, only.compiled)}
      />
    </span>
  )
}
