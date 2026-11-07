import { z } from 'zod'
import { CLOUD_ASSET_TYPES, CLOUD_ORDERS, type CloudAsset } from '@shared/domain/cloudAsset'
import { defineAction } from '@/core/actions/registry'
import { heldRemoteAssets } from '@/project/remoteAssets'
import { failureAnswer, throwPageRefusal } from '@/services/failureMessage'
import { generation } from '@/services/generation'
import { PAGE_SIZE_MAX } from '@/services/provider/limits'
import type { PullOutcome } from '@/services/provider/libraryPull'
import { isInTrash, isPrivatePath } from '@/features/content/fileOps'
import {
  aimAtProject,
  noProject,
  useProjectStore,
  writableWhileOpen,
  type ProjectAim,
} from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { pullAssets } from './pull'

/**
 * The account's library, as AI Desktop Studio's agents reach it (`cloudActions.ts`): read a page of
 * what the account already generated, bring what is wanted into the project. Every gesture of the
 * Content Browser's « Ma bibliothèque » goes through the same two.
 */

/**
 * The folder a pull was asked to land in, held to the rules every write of the project meets:
 * a folder that exists in the project `aim` names, neither the trash nor one the editor keeps for
 * itself (ADS's `parseLandingFolder`).
 */
async function landingFolderOf(
  aim: ProjectAim,
  folder: string | undefined,
): Promise<string | undefined> {
  if (folder === undefined) return undefined
  const clean = normalizePath(folder)
  if (isInTrash(clean) || isPrivatePath(clean))
    throw new Error(`${clean} is the trash or kept by the editor: name a folder of the project`)
  if (clean !== '' && (await writableWhileOpen(aim).stat(clean))?.kind !== 'folder')
    throw new Error(`No folder at ${clean}. files.list shows those that exist.`)
  return clean
}

/** An asset as an agent reads it, with the file the open project holds it in, if any. */
const assetOf = (asset: CloudAsset, held: ReadonlyMap<string, string>) => ({
  ...asset,
  file: held.get(asset.id) ?? null,
})

/** Why an asset was stopped when its project closed or changed during the pull. */
const PROJECT_CHANGED =
  'The project was closed or changed during the download: open the project the assets are for, and call again'

/** What each asset did, in ADS's `SyncOutcome` words, with where it is, or why not and what to do. */
const outcomeOf = (outcome: PullOutcome) => {
  const { assetId } = outcome
  switch (outcome.status) {
    case 'landed':
      return { assetId, ok: true, path: outcome.path }
    case 'held':
      return { assetId, ok: true, path: outcome.path, alreadyHere: true }
    case 'stopped':
      return outcome.projectChanged
        ? { assetId, ok: false, error: 'stopped', reason: PROJECT_CHANGED }
        : { assetId, ok: false, error: 'stopped' }
    case 'failed':
      return { assetId, ok: false, ...failureAnswer(outcome.error) }
  }
}

export const CLOUD_ACTIONS = [
  defineAction({
    name: 'cloud.browseAccountLibrary',
    title: 'actions.cloud.browseAccountLibrary',
    description:
      'Reads one page of what the account already generated or uploaded on its cloud (Scenario), newest first; nothing is downloaded and nothing is spent. text searches prompts and descriptions (add order: relevance to rank by them), tags narrows, types keeps these kinds. Returns { assets, cursor }: pass cursor back for the next page, null at the end; there is no total, the API gives none. Each asset has id, name, type, remoteType (the API\'s metadata.type), createdAt, thumbnailUrl and url (signed and short-lived: never keep them, keep the id), width, height, bytes, generation { modelId, prompt, seed } when a model made it, and file: the project path the open project holds it at, or null. Pass ids to cloud.pull to bring them in. Refused with the way forward when there is no key or the cloud refuses it. content.view { source: "mine" } shows the same library to the user.',
    input: z.object({
      text: z.string().optional().describe('Words to look for in prompts and descriptions'),
      tags: z.array(z.string()).optional().describe('Only assets carrying every one of these tags'),
      types: z.array(z.enum(CLOUD_ASSET_TYPES)).optional().describe('Only these kinds of asset'),
      cursor: z.string().optional().describe('The cursor the previous page answered'),
      pageSize: z.number().int().min(1).max(PAGE_SIZE_MAX).optional(),
      order: z
        .enum(CLOUD_ORDERS)
        .optional()
        .describe('newest by default; relevance ranks against text, and needs it'),
    }),
    risk: 'read',
    run: async query => {
      if (query.order === 'relevance' && !query.text) {
        throw new Error('order "relevance" wants "text" to rank against: give the words')
      }
      const page = await generation.library.browse(query)
      throwPageRefusal(page, page.assets.length)
      const fs = useProjectStore.getState().fs
      const held = fs
        ? await heldRemoteAssets(
            fs,
            page.assets.map(asset => asset.id),
          )
        : new Map<string, string>()
      return { assets: page.assets.map(asset => assetOf(asset, held)), cursor: page.cursor }
    },
  }),
  defineAction({
    name: 'cloud.pull',
    title: 'actions.cloud.pull',
    description:
      "Downloads assets of the account's library (ids from cloud.browseAccountLibrary) into the open project, filed as a generation is: a 3D asset in the models folder (Models/) and compiled, a texture in Materials/, a sky in Skyboxes/, a video in Video/, audio in Audio/, any other picture in Images/ — or all into folder when one is named. A file is named after the asset's own name, else its prompt, else the model that made it. Nothing joins the scene and no panel moves. An asset the project already holds is not written again: its outcome says alreadyHere, with its path. Returns { outcomes }, one per asset: { assetId, ok, path } or { assetId, ok: false, error, reason }, error being the API's or the download's code (invalid-credentials, forbidden, not-found, rate-limited, network…) or storage when the project refused to write the file, and reason the sentence that says what to do about it; { assetId, ok: false, error: 'stopped' } for one stopped before it came down, with a reason when the project was closed or changed meanwhile (its file may then have landed without the project knowing it holds it): the files that landed are in the project the pull was asked in, and the models it wrote (ok, without alreadyHere) are compiled if that project is the open one again by the end of the pull, else nothing is compiled; one alreadyHere is left as it is, compiled or not (compile.model compiles it). One asset failing leaves the others. files.reveal shows a file to the user; compile.jobs follows a model's compilation.",
    input: z.object({
      remoteAssetIds: z.array(z.string().min(1)).min(1).describe('The assets to bring in'),
      folder: z
        .string()
        .optional()
        .describe(
          'A project folder to download them straight into, instead of the one their kind names (a drop on a folder does this). It must exist; "" is the project root.',
        ),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ remoteAssetIds, folder }) => {
      // The project it was asked in, its folder checked there: a pull waiting behind another
      // lands in it, or nowhere.
      const aim = aimAtProject()
      const into = await landingFolderOf(aim, folder)
      return { outcomes: (await pullAssets(aim, remoteAssetIds, into)).map(outcomeOf) }
    },
  }),
]
