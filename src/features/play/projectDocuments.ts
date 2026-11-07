import { projectPathsWhere } from '@/features/content/fileOps'
import { assetKindOf, type AssetKind } from '@/model/project'
import type { DocumentSource } from '@/runtime/build'
import { isGameDataFile } from '@/runtime/gameData'
import { projectFs, useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'

/**
 * The project's documents of one kind as play mode reads them — its interfaces, control maps,
 * Level Sequences: every file of that kind, each as it is held, unsaved edits included, as the
 * level is.
 */
export const projectDocuments = (kind: AssetKind): DocumentSource => ({
  list: () => projectPathsWhere(projectFs(), path => assetKindOf(path) === kind),
  read: path => editorAssets.read(path),
})

/** The plain JSON files of the `data` role, as play mode reads them: what `game.data.json` finds. */
export const projectDataFiles = (): DocumentSource => ({
  list: () => {
    const { roles } = useProjectStore.getState()
    return projectPathsWhere(projectFs(), path => isGameDataFile(path, roles))
  },
  read: path => editorAssets.read(path),
})
