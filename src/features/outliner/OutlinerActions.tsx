import { mdiFolderPlusOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { TreeFoldButton } from '@/components/TreeFoldButton'
import { runAction } from '@/core/actions/registry'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useLevelStore } from '@/stores/level'
import { useTreeFolds } from '@/stores/treeFolds'
import { openRename } from './outlinerRename'

/**
 * « New folder », on the level's actors: a group around the selection when there is
 * one (⌘G's own action), an empty one at the root otherwise — then its name, open for typing.
 */
async function newFolder(): Promise<void> {
  const grouping = useLevelStore.getState().selection.length > 0
  const made = grouping
    ? await runAction('level.group')
    : await runAction('level.addActor', { kind: 'group', parentId: null })
  // Both select what they made, so the selection names it.
  const group = useLevelStore.getState().selection.at(-1)
  if (made.ok && group) openRename(group)
}

/** What the Outliner publishes on its title row: a new folder, and the studio's fold-all
 *  (`SceneActions`). */
export function OutlinerActions() {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  const expanded = useTreeFolds(state => state.scene.anyExpanded)
  const ask = useTreeFolds(state => state.ask)

  return (
    <>
      <ToolButton
        icon={mdiFolderPlusOutline}
        label={t('outliner.newFolder')}
        description={t('outliner.newFolderHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        disabled={!open}
        onClick={() => void newFolder()}
      />
      <TreeFoldButton
        expanded={expanded}
        onFold={() => ask('scene')}
        onUnfold={() => ask('scene')}
      />
    </>
  )
}
