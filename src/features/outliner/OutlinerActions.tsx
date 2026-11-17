import { mdiFolderPlusOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ToolButton } from '@/components/ToolButton'
import { PanelFoldButton } from '@/components/TreeFoldButton'
import { runAction } from '@/core/actions/registry'
import { useSceneRefusal } from '@/features/sequenceEditor/workingScene'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useLevelStore } from '@/stores/level'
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
  // A folder is the scene's: greyed, saying why, with none open or on a sequence's own stage,
  // which shows none.
  const refused = useSceneRefusal(t('common.needs.openScene'))
  const hint = t('outliner.newFolderHint')

  return (
    <>
      <ToolButton
        icon={mdiFolderPlusOutline}
        label={t('outliner.newFolder')}
        description={refused ? `${refused} ${hint}` : hint}
        tooltip={TIP_BOTTOM}
        variant="header"
        acts
        disabled={refused !== null}
        onClick={() => void newFolder()}
      />
      {/* No tree drawn — no scene, or one on its way —: greyed, saying why. */}
      <PanelFoldButton panel="scene" />
    </>
  )
}
