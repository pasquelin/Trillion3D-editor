import { z } from 'zod'
import { isFinished, type Job } from '@shared/domain/job'
import { aiRoleId, partsOfRole, primaryRoleOf, type AiRoleId } from '@shared/domain/aiRole'
import {
  CAPABILITIES_BY_FAMILY,
  ROLE_FAMILIES,
  type ModelFamily,
  type ModelPage,
  type ModelQuery,
} from '@shared/domain/model'
import { CLOUD_IDS } from '@shared/domain/aiCloud'
import { waitUntil } from '@shared/promises'
import { defineAction } from '@/core/actions/registry'
import { isShownIn, panelRefusal, panelsStore, revealPanel } from '@/features/shell/panels'
import { noProject, useProjectStore } from '@/stores/project'
import { failureAnswer, throwPageRefusal } from '@/services/failureMessage'
import { generation } from '@/services/generation'
import { selectEntries, useContentStore } from '@/features/content/contentStore'
import { dropOfferedFile } from '@/features/image/pictureOffer'
import { deselect } from '@/helpers/selection'
import { settledWithin } from '@/helpers/settledWithin'
import { useGeneration } from '@/stores/generation'
import { useJobs } from '@/stores/jobs'
import { useModels } from '@/stores/models'
import { CALL_WAIT_SECONDS } from '@/mcp/protocol'
import { walkModelPages } from '@/hooks/useModelPages'
import { onceEach } from '@/hooks/usePages'
import { generatorHost, subscribeGenerator, type ArmedGeneration } from './generatorBridge'

/**
 * The generator, as AI Desktop Studio's agents reach it (`coreActions.ts`, `jobActions.ts`):
 * search a model, read its inputs, prepare the form, price it, run it, follow the job. Every
 * button of the panel goes through the same calls.
 */

const Family = z
  .enum(ROLE_FAMILIES)
  .describe(
    'What is made: image, video, 3d, audio, texture, skybox — the Generator’s Family row — or retouch, the image editor’s model edits of a picture that exists (upscale, cutout, vectorize; image.prepareAiEdit)',
  )

const Parameters = z
  .record(z.string(), z.unknown())
  .describe(
    'The model\'s own inputs, as models.readGenerationModelFields lists them. A project file goes in a picture or 3D field as "project:<path>", e.g. "project:Images/ref.png": it is uploaded when the generation is sent.',
  )

/**
 * The employment a family and an operation name, the family's first when none is named. Either
 * spelling, as ADS's `openGeneratorOn` takes it: `txt23d`, or the `3d/txt23d` that
 * generator.readArmedGeneration answers with.
 */
function roleOf(family: ModelFamily, operation: string | undefined): AiRoleId {
  if (operation === undefined) {
    const role = primaryRoleOf(family)
    if (!role) throw new Error(`The ${family} family has no operation`)
    return role
  }
  const operations = CAPABILITIES_BY_FAMILY[family]
  // Also taken as `3d/txt23d`, the way `generator.readArmedGeneration` spells it: of this family.
  const prefix = `${family}/`
  const named = operation.startsWith(prefix) ? operation.slice(prefix.length) : operation
  if (!operations.includes(named))
    throw new Error(
      `${operation} is not an operation of the ${family} family: ${operations.join(', ')}`,
    )
  return aiRoleId(family, named)
}

/**
 * A search followed page after page until its limit is met, as many pages as the panel's list: a
 * sparse family filtered locally (Material) can answer a first page with nothing while the models
 * sit further on. The last page says the refusal, each model once.
 */
async function modelsWalked(query: ModelQuery & { limit: number }): Promise<ModelPage> {
  const pages = await walkModelPages(
    page => generation.provider.searchModels(page),
    query,
    query.limit,
  )
  const last = pages.at(-1) ?? { items: [], cursor: null }
  return { ...last, items: [...onceEach(pages)] }
}

/**
 * A job as an agent reads it: its state, what it produced (project paths), what it cost, and why it
 * failed — its code, and what to do about it.
 */
const jobOf = (job: Job) => ({
  id: job.id,
  model: job.targetId,
  label: job.label,
  status: job.status,
  progress: Math.round(job.progress * 100),
  files: job.assetIds,
  ...(job.cost === undefined ? {} : { cost: job.cost, unit: job.costUnit ?? 'creative units' }),
  ...(job.error === undefined ? {} : failureAnswer(job.error)),
})

const jobById = (jobId: string): Job | undefined =>
  useJobs.getState().jobs.find(one => one.id === jobId)

const findJob = (jobId: string): Job => {
  const job = jobById(jobId)
  if (!job) throw new Error(`No generation ${jobId} in this session: jobs.list lists them`)
  return job
}

/** Under the bridge's own call timeout: the answer lands first. */
const LONGEST_WAIT_MS = CALL_WAIT_SECONDS * 1000

/**
 * Resolves once the job is finished, or after `ms` with the job as it stands — as
 * `compile.wait`'s does. A job that leaves the list (the job manager drops a finished one whose
 * project is not open) answers at once, as it was last seen: as ADS's `jobHandlers.ts` does.
 */
function waitForJob(jobId: string, ms: number): Promise<Job> {
  let last = findJob(jobId)
  return settledWithin(
    ms,
    listener => useJobs.subscribe(listener),
    () => {
      const job = jobById(jobId)
      if (!job) return last
      last = job
      return isFinished(job.status) ? job : undefined
    },
    () => last,
  )
}

/** What `job.cancelCloudGeneration` answers for a job whose files are landing (`Job.landing`). */
const TOO_LATE_TO_CANCEL =
  'Too late to cancel: the cloud has finished this generation and its files are being filed in the project. job.waitForCloudGeneration answers them'

/** What `generator.prepare` answers when the panel goes before its form is filled. */
const GENERATOR_CLOSED =
  'The Generator was closed before its form was filled: generator.prepare opens it again'

/**
 * Where the wait for `modelId`'s form stands: filled (what the panel holds), never to be (why),
 * or `null` while it is still on its way. `mounted` says the panel's form was seen up already.
 */
function armingOutcome(
  role: AiRoleId,
  modelId: string,
  mounted: boolean,
): ArmedGeneration | string | null {
  const open = generatorHost.get()
  const armed = open?.armed() ?? null
  if (armed?.modelId === modelId) return armed
  const refused = open?.refused() ?? null
  if (refused?.modelId === modelId)
    return `The Generator could not read ${modelId}: ${refused.reason}`
  if (
    useModels.getState().selected[role] !== modelId ||
    useGeneration.getState().forcedCapability !== role
  )
    return `The Generator was pointed at another model or operation before ${modelId} was filled in: generator.prepare again`
  const noneOpen = noProject()
  if (noneOpen) return noneOpen
  // Gone once up: a blocker took the form's place (no key any more), or the panel failed.
  if (!isShownIn(panelsStore.getState(), 'generator') || (mounted && open === null))
    return GENERATOR_CLOSED
  return null
}

/**
 * Resolves with what the panel holds once its form for `modelId` is filled, refused with the
 * reason once it never will be. Woken by what can settle it, never by a clock.
 */
async function armedWith(role: AiRoleId, modelId: string): Promise<ArmedGeneration> {
  const wait: { mounted: boolean; outcome: ArmedGeneration | string | null } = {
    mounted: false,
    outcome: null,
  }
  await waitUntil(() => {
    wait.outcome = armingOutcome(role, modelId, wait.mounted)
    wait.mounted ||= generatorHost.get() !== null
    return wait.outcome !== null
  }, [
    wake => useModels.subscribe(wake),
    wake => useGeneration.subscribe(wake),
    wake => useProjectStore.subscribe(wake),
    wake => panelsStore.subscribe(wake),
    // A microtask late: a remount lets the old form go before the new one holds, and the panel
    // would read as gone in between.
    wake => subscribeGenerator(() => queueMicrotask(wake)),
  ])
  if (wait.outcome !== null && typeof wait.outcome !== 'string') return wait.outcome
  throw new Error(wait.outcome ?? GENERATOR_CLOSED)
}

/**
 * Points the generator at a family and an employment — `null` back to following the selection,
 * `undefined` leaving the employment as the family leaves it — as the panel's two rows do.
 */
function aim(family: ModelFamily, role: AiRoleId | null | undefined): void {
  useGeneration.getState().setFamily(family)
  if (role !== undefined) useGeneration.getState().forceCapability(role)
}

export const GENERATION_ACTIONS = [
  defineAction({
    name: 'models.search',
    title: 'actions.models.search',
    description: `Searches generation models (clouds: ${CLOUD_IDS.join(', ')}) by model name or id, family and operation. The query names the model, not the content to generate; with no query the family's models come back, best first. Returns id, name, family, capabilities, cloud and plan grade. Changes nothing on screen. Needs an API key (Settings > API keys, or accounts.add).`,
    input: z.object({
      query: z.string().optional(),
      family: Family.optional(),
      operation: z
        .string()
        .optional()
        .describe('A capability of the family: txt23d, img23d, txt2img, txt2skybox, upscale…'),
      limit: z.number().int().min(1).max(100).default(24),
    }),
    risk: 'read',
    run: async ({ query, family, operation, limit }) => {
      if (operation && !family) throw new Error('An operation is read within a family: name it')
      const role = family ? roleOf(family, operation) : null
      const capability = role ? partsOfRole(role)?.capability : undefined
      const narrowed = {
        ...(family ? { family } : {}),
        ...(capability ? { capabilities: [capability] } : {}),
        limit,
      }
      const named = await modelsWalked({ ...narrowed, ...(query ? { search: query } : {}) })
      // As in ADS: a name no model of the family carries still answers with the family's models.
      const page =
        named.items.length === 0 && query && family ? await modelsWalked(narrowed) : named
      throwPageRefusal(page, page.items.length)
      return page.items.slice(0, limit).map(model => ({
        id: model.id,
        name: model.name,
        family: model.family,
        capabilities: model.capabilities,
        cloud: model.runsOn,
        tags: model.tags,
        ...(model.requiredPlanLevel === undefined ? {} : { planLevel: model.requiredPlanLevel }),
      }))
    },
  }),
  defineAction({
    name: 'models.readGenerationModelFields',
    title: 'actions.models.readGenerationModelFields',
    description:
      "Returns the inputs one generation model accepts — key, kind (text, longText, number, integer, boolean, choice, image, mesh, color, seed…), required, default, bounds, options — as the Generator builds its form from. This is what to fill generator.prepare's parameters with.",
    input: z.object({ modelId: z.string().min(1) }),
    risk: 'read',
    run: async ({ modelId }) => {
      const model = await generation.provider.describeModel(modelId)
      return { id: model.id, name: model.name, family: model.family, fields: model.fields }
    },
  }),
  defineAction({
    name: 'models.select',
    title: 'actions.models.select',
    description:
      "Chooses the model a generation family's operation runs with (the family's first operation by default), as the Generator's model picker does. A choice only: the panel keeps the family and operation it shows (generator.aim points it); it builds its form on this model whenever it is on that operation.",
    input: z.object({
      family: Family,
      modelId: z.string().min(1),
      operation: z.string().optional(),
    }),
    risk: 'read',
    run: ({ family, modelId, operation }) => {
      const role = roleOf(family, operation)
      useModels.getState().select(role, modelId)
      return { role }
    },
  }),
  defineAction({
    name: 'generator.aim',
    title: 'actions.generator.aim',
    description:
      "Points the Generator at a family and, when one is named, one of its operations, as the panel's Family and Operation rows do. operation null goes back to following the selection (the operation the picked files suggest); left out, the operation stays as the family leaves it — kept on the same family, following the selection on another. Answers the family and the operation forced, null while it follows the selection.",
    input: z.object({
      family: Family,
      operation: z
        .string()
        .nullable()
        .optional()
        .describe('A capability of the family (txt23d, img23d…), or null to follow the selection'),
    }),
    risk: 'read',
    run: ({ family, operation }) => {
      aim(family, typeof operation === 'string' ? roleOf(family, operation) : operation)
      return { family, operation: useGeneration.getState().forcedCapability }
    },
  }),
  defineAction({
    name: 'generator.prepare',
    title: 'actions.generator.prepare',
    description:
      "Fills the Generator's form with a model and its parameters (a field not named keeps what it holds): points the panel at the family and operation (the family's first by default), shows it, and answers once the form is filled, with what generator.readArmedGeneration reads. Refused at once when no API key serves the model or the API knows no such model, and while the editor loads or the tab in front does not offer the Generator (editor.state says when it is done). Nothing is sent: cost.estimate prices it, generator.submit runs it.",
    input: z.object({
      family: Family,
      modelId: z.string().min(1),
      operation: z.string().optional(),
      parameters: Parameters,
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ family, modelId, operation, parameters }) => {
      const role = roleOf(family, operation)
      // Before anything changes: the form fills only in a panel shown, and none is while the
      // editor loads or while the tab in front does not offer it.
      const refusal = panelRefusal('generator')
      if (refusal) throw new Error(refusal)
      // The real reason at once — no key holds the model's cloud, the API knows no such model —
      // where the panel would show a blocker and never fill. Cached: the panel's own read of the
      // model answers from it.
      await generation.provider.describeModel(modelId)
      aim(family, role)
      useModels.getState().prepare(role, modelId, parameters)
      await revealPanel('generator')
      // Answered once the panel has read the model and filled its form, so a submit right after
      // sends what was prepared — never an empty form still loading.
      return await armedWith(role, modelId)
    },
  }),
  defineAction({
    name: 'generator.readArmedGeneration',
    title: 'actions.generator.readArmedGeneration',
    description:
      "Returns { armed }: the Generator's model, operation, sources and parameters as it stands, or null while the panel is closed, holds no model or is still filling its form. Sends nothing and spends nothing.",
    input: z.object({}),
    risk: 'read',
    run: () => ({ armed: generatorHost.get()?.armed() ?? null }),
  }),
  defineAction({
    name: 'generator.dropSource',
    title: 'actions.generator.dropSource',
    description:
      "Takes a source out of the Generator (a path that generator.readArmedGeneration lists with origin 'explorer' or 'picture'), as the ✕ on its row does. A picked file is unpicked in the Content Browser too: the generation takes what is picked there. The open picture's pixels or a model edit's mask (origin 'picture') take the picture's whole offer back with them, as generator.usePicture { from: null } does.",
    input: z.object({ path: z.string().min(1) }),
    risk: 'read',
    run: ({ path }) => {
      if (dropOfferedFile(path)) return
      selectEntries(deselect(useContentStore.getState().selection, path))
    },
  }),
  defineAction({
    name: 'generator.submit',
    title: 'actions.generator.submit',
    description:
      'Starts the prepared generation, as the Generate button does. Spends on the account serving that model (estimate it first with cost.estimate). Returns the job at once: follow it with job.waitForCloudGeneration. Its files only land in the project folders, since a generation takes minutes — models in Models (then compiled), textures in Materials, skies in Skyboxes, videos in Video, other pictures in Images, sounds in Audio: nothing joins the level or a material, which you do afterwards with the paths job.waitForCloudGeneration answers. One exception: a generation sent with a picture’s own pixels (image.prepareAiEdit, generator.usePicture) also lands each picture it makes in that picture, as a new layer above the active one — one undo step each.',
    input: z.object({}),
    risk: 'credits',
    unavailable: noProject,
    run: async () => {
      const open = generatorHost.get()
      if (!open) throw new Error('The Generator is not open: generator.prepare opens and fills it')
      if (!open.armed())
        throw new Error('The Generator has no model armed, or its form is still loading')
      const job = await open.submit()
      if (!job) throw new Error('The Generator has no model armed')
      return jobOf(job)
    },
  }),
  defineAction({
    name: 'cost.estimate',
    title: 'actions.cost.estimate',
    description:
      'Prices a model and a set of parameters without running anything. Its parameters take the shape models.readGenerationModelFields answers with. Returns { estimate: { creativeUnits } }, or { estimate: null } where the API declines to price that model, rather than inventing a figure.',
    input: z.object({ modelId: z.string().min(1), parameters: Parameters }),
    risk: 'read',
    run: async ({ modelId, parameters }) => ({
      estimate: await generation.provider.estimateCost({ id: modelId }, parameters),
    }),
  }),
  defineAction({
    name: 'jobs.list',
    title: 'actions.jobs.list',
    description:
      "Returns this session's generations, newest first, with their status, progress, files and cost. Changes nothing on screen.",
    input: z.object({}),
    risk: 'read',
    run: () => useJobs.getState().jobs.map(jobOf),
  }),
  defineAction({
    name: 'job.readCloudGeneration',
    title: 'actions.job.readCloudGeneration',
    description:
      'Returns one generation whole — its status, how far along it is, the project files it produced, what it cost, and why it failed if it did: error, its code, and reason, what to do about it.',
    input: z.object({ jobId: z.string().min(1) }),
    risk: 'read',
    run: ({ jobId }) => jobOf(findJob(jobId)),
  }),
  defineAction({
    name: 'job.waitForCloudGeneration',
    title: 'actions.job.waitForCloudGeneration',
    description: `Waits until a generation succeeds, fails or is cancelled, then returns it with the files it produced. Waits ${LONGEST_WAIT_MS / 1000} s at most: past timeoutMs it returns the job as it stands, which is an answer rather than a failure — call it again to keep waiting.`,
    input: z.object({
      jobId: z.string().min(1),
      timeoutMs: z.number().int().min(1000).max(LONGEST_WAIT_MS).default(LONGEST_WAIT_MS),
    }),
    risk: 'read',
    run: async ({ jobId, timeoutMs }) => jobOf(await waitForJob(jobId, timeoutMs)),
  }),
  defineAction({
    name: 'job.cancelCloudGeneration',
    title: 'actions.job.cancelCloudGeneration',
    description:
      'Stops a generation that is still queued or running. A queued one is answered cancelled at once; a running one is stopped at its next poll, a few seconds later, so the answer may still say running and job.waitForCloudGeneration answers it cancelled — or succeeded, if the cloud finished first. What has already been spent is not given back. Refused once the cloud has finished it and its files are being filed in the project: job.waitForCloudGeneration then answers them.',
    input: z.object({ jobId: z.string().min(1) }),
    risk: 'destructive',
    run: async ({ jobId }) => {
      const asked = findJob(jobId)
      if (asked.landing) throw new Error(TOO_LATE_TO_CANCEL)
      await useJobs.getState().cancel(jobId)
      // Gone from the list meanwhile (its project closed): the cancel stands, answered as
      // `waitForJob` does, with the job as last seen.
      return jobOf(jobById(jobId) ?? asked)
    },
  }),
]
