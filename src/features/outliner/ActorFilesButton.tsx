import { mdiOpenInNew } from '@mdi/js'
import type { SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { renderMenuRows } from '@/components/menuRows'
import { TREE_PINNED } from '@/components/TreeViewRow'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { actorFileRows, actorFileWords, openActorFile, type ActorFile } from './actorFileRows'

const stop = (event: SyntheticEvent): void => event.stopPropagation()

/**
 * ↗ at the end of an actor's row: opens the file it is made of — its model, its script, the pawn
 * of a Player Start —, or lists them when it has several. A row with none keeps the empty slot, so
 * every name ends where the others do.
 */
export function ActorFilesButton({ files }: { files: readonly ActorFile[] }) {
  const { t } = useTranslation()
  const [only] = files
  if (!only) return <span aria-hidden="true" className={TREE_PINNED} />

  const rows = actorFileRows(files, t)
  const words = rows.length === 1 ? actorFileWords(only, t) : null
  return (
    // The eye's guards (`VisibilityToggle`): the tree picks its row on pointer down and frames it
    // on a double-click, the name renames on one. A press on a row of the menu bubbles here too,
    // through React's tree, portal or not.
    <span className={TREE_PINNED} onPointerDown={stop} onDoubleClick={stop} onClick={stop}>
      <MenuButton
        icon={mdiOpenInNew}
        label={words ? words.label : t('outliner.openFiles')}
        description={words ? words.hint : t('outliner.openFilesHint')}
        tooltip={TIP_RIGHT}
        variant="row"
        // One file is no menu: the click opens it (`onAct`).
        rowCount={rows.length}
        opensOnClick
        rows={close => renderMenuRows(rows, close)}
        onAct={() => openActorFile(only)}
      />
    </span>
  )
}
