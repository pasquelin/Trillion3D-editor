import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { compiledManifestIn, modelHolding } from '@/model/compiledModel'
import {
  collectionNamed,
  favoriteFolders,
  renamedCollection,
  sameCollectionName,
  withCollection,
  withFavorite,
  withoutCollection,
  withoutPaths,
  withPaths,
  type CollectionsFile,
} from '@/project/collections'
import { noProject, projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { editCollections, useCollections } from './collectionsStore'
import { browseCollection, useContentStore } from './contentStore'
import { isInTrash, isPrivatePath } from './fileOps'

/**
 * The Collections and Favorites, for agents and for the browser's left column alike. They
 * change `.collections.json` alone, never a file they name, and no ⌘Z reaches them: a collection
 * is a file of the project, as a moved file is.
 */

const Name = z.string().min(1).describe('The collection, by its name (case-blind)')
const Paths = z
  .array(z.string().min(1))
  .min(1)
  .describe('Project paths of files; a compiled model by its folder or its manifest')

/** What the file holds, with the paths that no longer lead anywhere: a file deleted since. */
async function described(file: CollectionsFile) {
  const fs = projectFs()
  return {
    favorites: favoriteFolders(file),
    collections: await Promise.all(
      file.collections.map(async ({ name, paths }) => {
        const found = await Promise.all(paths.map(path => fs.stat(path)))
        return { name, paths, missing: paths.filter((_, at) => !found[at]) }
      }),
    ),
  }
}

/**
 * The path a collection stores for what was named: a file as it is, a compiled model by its
 * manifest — the path a scene stores, and the one the browser's drag carries.
 */
async function storedPathOf(path: string): Promise<string> {
  const fs = projectFs()
  const clean = normalizePath(path)
  if (isPrivatePath(clean) || isInTrash(clean))
    throw new Error(`${clean} is the editor's own or in the trash: no collection holds it`)
  const model = await modelHolding(fs, clean)
  if (model) {
    const manifest = await compiledManifestIn(fs, model)
    if (manifest) return manifest.path
  }
  const entry = await fs.stat(clean)
  if (!entry) throw new Error(`Nothing at ${clean}. files.list shows what exists.`)
  if (entry.kind === 'folder')
    throw new Error(
      `${clean} is a folder: a collection holds files. A folder can be a favourite (content.setFavorite).`,
    )
  return clean
}

/** The browser follows the collection it shows: renamed, it shows the new name; gone, its folder. */
function followBrowsed(from: string, to: string | null): void {
  const browsed = useContentStore.getState().browsedCollection
  if (browsed && sameCollectionName(browsed, from)) browseCollection(to)
}

export const CONTENT_COLLECTION_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'content.collections',
    title: 'content.collections.actions.list',
    description:
      "Lists the project's collections (named sets of files, kept in .collections.json and followed when a file moves) with their paths and the paths that lead nowhere any more, and the favourite folders shown under the Favorites row of the Content Browser's folder list. Changes nothing.",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => described(useCollections.getState().file),
  }),
  defineAction({
    name: 'content.createCollection',
    title: 'content.collections.actions.create',
    description:
      'Makes a collection: a named set of project files, shown in the Content Browser under the Collections row of its folder list. paths may fill it at once. Refused when the name is taken. Writes .collections.json; not undone by ⌘Z (content.deleteCollection takes it away). Returns the collection.',
    input: z.object({ name: Name, paths: Paths.optional() }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, paths }) => {
      const stored = await Promise.all((paths ?? []).map(storedPathOf))
      const file = await editCollections(held => withCollection(held, name, stored))
      return collectionNamed(file, name)
    },
  }),
  defineAction({
    name: 'content.renameCollection',
    title: 'content.collections.actions.rename',
    description:
      'Renames a collection; the files it holds are untouched. Refused when the new name is taken. Writes .collections.json; not undone by ⌘Z. Returns the collection.',
    input: z.object({ name: Name, to: z.string().min(1).describe('The new name') }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, to }) => {
      const file = await editCollections(held => renamedCollection(held, name, to))
      followBrowsed(name, to.trim())
      return collectionNamed(file, to.trim())
    },
  }),
  defineAction({
    name: 'content.deleteCollection',
    title: 'content.collections.actions.delete',
    description:
      'Deletes a collection. The files it held stay where they are: only the set goes, for good (⌘Z does not bring it back, and it does not go to the trash). Writes .collections.json.',
    input: z.object({ name: Name }),
    risk: 'destructive',
    unavailable: noProject,
    run: async ({ name }) => {
      await editCollections(held => withoutCollection(held, name))
      followBrowsed(name, null)
      return { deleted: name }
    },
  }),
  defineAction({
    name: 'content.addToCollection',
    title: 'content.collections.actions.add',
    description:
      'Adds files to a collection, each once; a compiled model is kept by its manifest. Folders are refused: a collection holds files. Writes .collections.json; not undone by ⌘Z (content.removeFromCollection takes them out). Returns the collection.',
    input: z.object({ name: Name, paths: Paths }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, paths }) => {
      const stored = await Promise.all(paths.map(storedPathOf))
      const file = await editCollections(held => withPaths(held, name, stored))
      return collectionNamed(file, name)
    },
  }),
  defineAction({
    name: 'content.removeFromCollection',
    title: 'content.collections.actions.remove',
    description:
      'Takes paths out of a collection; the files themselves stay. A folder given takes out everything the collection holds under it (a compiled model by its folder). Writes .collections.json; not undone by ⌘Z. Returns the collection.',
    input: z.object({ name: Name, paths: Paths }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, paths }) => {
      const file = await editCollections(held => withoutPaths(held, name, paths))
      return collectionNamed(file, name)
    },
  }),
  defineAction({
    name: 'content.setFavorite',
    title: 'content.favorites.action',
    description:
      "Marks a folder as a favourite, or no longer: favourites are listed under the Favorites row of the Content Browser's folder list, one click away; a favourite renamed or moved follows. Writes .collections.json; not undone by ⌘Z. Returns the favourite folders.",
    input: z.object({
      path: z.string().min(1).describe('A project folder, e.g. "Images/Trees"'),
      favorite: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, favorite }) => {
      const clean = normalizePath(path)
      if (favorite) {
        const fs = projectFs()
        if ((await fs.stat(clean))?.kind !== 'folder')
          throw new Error(`No folder at ${clean}. files.list shows what exists.`)
        if (isPrivatePath(clean) || isInTrash(clean))
          throw new Error(`${clean} is the editor's own or in the trash: it cannot be a favourite`)
        if (await modelHolding(fs, clean))
          throw new Error(`${clean} is a compiled model, one asset: add it to a collection instead`)
      }
      const file = await editCollections(held => withFavorite(held, clean, favorite))
      return { favorites: favoriteFolders(file) }
    },
  }),
]
