import { z } from 'zod'
import { CLOUD_ASSET_TYPES } from '@shared/domain/cloudAsset'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { LIBRARY_SOURCES, libraryTypes, TYPE_FACET } from '@/features/cloud/facets'
import { revealPanel } from '@/features/shell/panels'
import { MAX_THUMBNAIL, MIN_THUMBNAIL, setFacetValue } from '@/helpers/collectionState'
import { FOLDER_SORTS, folderSortOf } from '@/helpers/folderSort'
import { modelHolding } from '@/model/compiledModel'
import { noProject, projectFs } from '@/stores/project'
import { collectionNamed } from '@/project/collections'
import { dirname, normalizePath } from '@/vfs/types'
import { useCollections } from './collectionsStore'
import { FILTER_KINDS, kindFilters, withKindFilters } from './contentFilters'
import {
  browseCollection,
  browsedFolder,
  browseFolder,
  browseSource,
  setCollection,
  setLibraryCollection,
  setTrashShown,
  useContentStore,
  walkFolders,
} from './contentStore'
import { canWalkBy } from './folderWalk'

/** How the Content Browser reads the project: an agent's way to every button of its bar. */

const ContentViewInput = z.object({
  folder: z
    .string()
    .optional()
    .describe('Project folder to browse, e.g. "Images"; "" is the project root'),
  step: z
    .enum(['back', 'forward', 'up'])
    .optional()
    .describe('Back or forward along the folders browsed, or up to the parent folder'),
  view: z.enum(['grid', 'list']).optional(),
  sort: z
    .enum(FOLDER_SORTS)
    .optional()
    .describe(
      "The order, as the list view's column titles set it: folders first, then by name (A→Z), type (the kind word, A→Z), size (smallest first) or modified (oldest first); the Desc suffix reverses it, so sizeDesc is the heaviest first and modifiedDesc the latest change first",
    ),
  search: z
    .string()
    .optional()
    .describe('Shows the files of the whole project whose name holds these words; "" clears it'),
  thumbnailSize: z.number().int().min(MIN_THUMBNAIL).max(MAX_THUMBNAIL).optional(),
  trash: z.boolean().optional().describe('Shows the .trash folder, where deleted files wait'),
  filters: z
    .array(z.enum(FILTER_KINDS))
    .optional()
    .describe(
      'Type filters: only files of these asset kinds, found under the folder browsed and every folder in it (folders hidden), or in the collection browsed; [] shows everything again. Combines with search.',
    ),
  collection: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Shows the files of this collection (content.collections lists them) instead of a folder; null goes back to the folder. Giving folder leaves the collection too.',
    ),
  source: z
    .enum(LIBRARY_SOURCES)
    .nullable()
    .optional()
    .describe(
      'Shows a library of the account instead of the project: "mine" is what it already generated or uploaded (cloud.browseAccountLibrary reads it, cloud.pull brings assets in). null goes back to the project; giving folder or collection leaves it too. While it is shown, view, search and thumbnailSize are the library\'s own, search asks the cloud, and sort, filters and trash do not reach it.',
    ),
  types: z
    .array(z.enum(CLOUD_ASSET_TYPES))
    .max(1)
    .optional()
    .describe(
      "The library's type filter, one kind or [] for all of them: only while source is shown.",
    ),
})
type ContentViewInput = z.infer<typeof ContentViewInput>

/** What a control of the browser hands the action: only the fields it changes. */
export type ContentViewChange = z.input<typeof ContentViewInput>

function shown() {
  const state = useContentStore.getState()
  const { walk, selection, collection, showTrash, library, browsedSource } = state
  const drawn = browsedSource === null ? collection : library
  return {
    folder: browsedFolder(state),
    view: drawn.view,
    sort: folderSortOf(collection.sort),
    search: drawn.search,
    thumbnailSize: drawn.thumbnailSize,
    trash: showTrash,
    filters: kindFilters(collection),
    collection: state.browsedCollection,
    source: browsedSource,
    types: libraryTypes(library),
    selection,
    canBack: canWalkBy(walk, -1),
    canForward: canWalkBy(walk, 1),
  }
}

/** A collection browsed by its stored name, refused when the project has none of that name. */
function browseNamed(name: string | null): void {
  if (name === null) return browseCollection(null)
  const held = collectionNamed(useCollections.getState().file, name)
  if (!held) throw new Error(`No collection named « ${name} ». content.collections lists them.`)
  browseCollection(held.name)
}

/** Synchronous on purpose: the search field is controlled, and a late write moves its caret. */
function apply(input: ContentViewInput) {
  const { step, view, sort, search, thumbnailSize, trash, filters, types } = input
  if (step === 'back') walkFolders(-1)
  else if (step === 'forward') walkFolders(1)
  else if (step === 'up') browseFolder(dirname(browsedFolder(useContentStore.getState())))
  // Before the search: browsing a collection ends the one under way, as browsing a folder does.
  if (input.source !== undefined && input.folder === undefined) browseSource(input.source)
  if (input.collection !== undefined && input.folder === undefined) browseNamed(input.collection)
  const { collection, library, browsedSource } = useContentStore.getState()
  if (browsedSource === null) {
    const viewed = { ...collection, ...defined({ view, sort, search, thumbnailSize }) }
    setCollection(filters === undefined ? viewed : withKindFilters(viewed, filters))
  } else {
    const viewed = { ...library, ...defined({ view, search, thumbnailSize }) }
    setLibraryCollection(types ? setFacetValue(viewed, TYPE_FACET, types[0] ?? null) : viewed)
  }
  if (trash !== undefined) setTrashShown(trash)
  return shown()
}

async function browseThen(folder: string, input: ContentViewInput) {
  const clean = normalizePath(folder)
  const entry = clean ? await projectFs().stat(clean) : { kind: 'folder' }
  if (entry?.kind !== 'folder')
    throw new Error(`No folder at ${clean}. Call files.list to see what exists.`)
  const model = await modelHolding(projectFs(), clean)
  if (model)
    throw new Error(
      `${model} is a compiled model, which the Content Browser shows as one asset: files.reveal selects it, files.list { dir: "${model}" } lists what it holds.`,
    )
  browseFolder(clean)
  return apply(input)
}

export const CONTENT_VIEW_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'content.view',
    title: 'content.viewAction',
    description:
      'Sets what the Content Browser shows, as its toolbar does: the folder browsed (or a step back, forward or up), grid or list, the sort, a search over the whole project, the thumbnail size, the trash shown or hidden, the type filters, a collection or a library of the account instead of a folder. Every field is optional; call it with none to read the current view. Changes no file. Returns the view: folder, view, sort, search, thumbnailSize, trash, filters, collection, source, types, selection, canBack, canForward.',
    input: ContentViewInput,
    risk: 'read',
    unavailable: noProject,
    run: (input, source) => {
      if (source !== 'ui') revealPanel('content')
      return input.folder === undefined ? apply(input) : browseThen(input.folder, input)
    },
  }),
]
