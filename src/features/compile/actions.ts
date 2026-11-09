import { z } from 'zod'
import { showSettings } from '@/features/shell/dialogStore'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { MODEL_EXTENSIONS } from '@/model/project'
import { noProject } from '@/stores/project'
import { WaitSeconds } from '@/stores/tasks'
import {
  chooseSource,
  clearFinishedJobs,
  openProjectJobs,
  showCompileWindow,
  useCompileStore,
} from './compileStore'
import { jobSummary } from './jobSummary'
import { prepareModels } from './prepareModels'
import { MODEL_ACTIONS } from './modelActions'
import { RUNNER, RUNNER_NOTE } from './compileRoute'
import { compileUnavailable } from './compileAvailability'
import {
  checkOptionNames,
  compilerFields,
  OptionsInput,
  projectDefaults,
  setProjectDefaults,
} from './options'

/**
 * Model compiling: a .glb, .fbx, .obj, .usd… of the project into the engine's streamed format, in
 * the page by the engine's compiler built for WebAssembly, or by the native one the MCP bridge
 * runs (`compileRoute.ts`). The registry gets these through `EXPORT_ACTIONS`.
 */

/** The runner, fetched with the first compile: the catalogue is read at start-up, a compile is rare. */
const jobs = () => import('./jobs')

const firstSentence = (text: string | undefined) => (text ?? '').split(/(?<=\.)\s/)[0].slice(0, 200)

export const COMPILE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'compile.model',
    title: 'actions.compile.model',
    description: `Compiles a 3D model file of the project (${MODEL_EXTENSIONS.join(' ')}) with the Trillion3D compiler into a streamed model under <models folder>/<name>/ — Models/ by default, the folder carrying the models role marker — (its manifest.json is a model actor's source). Starts the job and returns at once with its id: follow it with compile.wait or compile.jobs. The job's options are the project's defaults (compile.getDefaults), then that model's own settings (compile.getModelSettings, kept in its folder's .compile.json), then options (compile.options lists them all); compile.rebuild recompiles a model with its settings alone. place: true adds the model to the open scene when done. ${RUNNER_NOTE}`,
    input: z.object({
      path: z.string().describe('Project path of the source, e.g. Models/Robot.glb'),
      options: OptionsInput.optional().describe(
        'Compiler options, e.g. { "scope": "full", "triangleBudget": 200000 }',
      ),
      name: z
        .string()
        .optional()
        .describe('Folder name under the models folder, Models/ (default: the source name)'),
      place: z.boolean().default(false),
      runner: RUNNER,
    }),
    risk: 'files',
    unavailable: compileUnavailable,
    run: async ({ path, options, name, place, runner }) => {
      if (options) await checkOptionNames(options)
      const { startCompile } = await jobs()
      return jobSummary(await startCompile({ source: path, options, name, place, runner }))
    },
  }),
  defineAction({
    name: 'compile.prepare',
    title: 'actions.compile.prepare',
    description:
      "Compiles every model the open scene (scope: level) or every scene of the project (scope: project) names and the project holds no compile of: a project imported as a zip carries the sources (Models/Lamp.glb) without the compiled folders its scenes name (Models/Lamp/native/full/manifest.json). A model's source is what its last compile recorded in its .compile.json, else the model file of its folder's name beside that folder or in it. The compiles run one after another as one task, the most used models first, under the Preparing window; each model appears in the scene as its compile lands. Opening a scene does this for its own models, but never starts again a model whose compile failed or was stopped in this session (this action does), and project.importZip for the whole project. Returns task (follow it with task.wait; null when nothing was missing; it answers compiled, failed, cancelled, unsourced), the job ids, unsourced (manifests whose model has no source in the project) and refused (compiles that could not start, with why).",
    input: z.object({ scope: z.enum(['level', 'project']).default('level') }),
    risk: 'files',
    unavailable: noProject,
    run: ({ scope }) => prepareModels({ scope, retry: true }),
  }),
  defineAction({
    name: 'compile.jobs',
    title: 'actions.compile.jobs',
    description:
      "Lists the model compile jobs of the open project in this editor session, newest first: runner (page or bridge), state (queued, reading, uploading, compiling, writing, done, failed, cancelled), phase, progress %, error (in the person's language), cause (a failed job: why, in English — the compiler's or the editor's own words), peakMemoryBytes (a page compile), and the manifest path once done. Another project's jobs, stopped when it was left, are listed again once it is open again. The log says why a job runs on the bridge when it was not asked to.",
    input: z.object({}),
    risk: 'read',
    run: () => openProjectJobs(useCompileStore.getState().jobs).map(jobSummary),
  }),
  defineAction({
    name: 'compile.wait',
    title: 'actions.compile.wait',
    description:
      'Waits until a compile job is finished (done, failed or cancelled), at most `seconds`, then returns it as it stands. Call it again while its state is not final.',
    input: z.object({
      jobId: z.string(),
      seconds: WaitSeconds,
    }),
    risk: 'read',
    run: async ({ jobId, seconds }) =>
      jobSummary(await (await jobs()).waitForJob(jobId, seconds * 1000)),
  }),
  defineAction({
    name: 'compile.cancel',
    title: 'actions.compile.cancel',
    description:
      'Cancels a compile job that has not finished. The previous compile of that model, if any, stays as it was.',
    input: z.object({ jobId: z.string() }),
    risk: 'edit',
    run: async ({ jobId }) => jobSummary((await jobs()).cancelCompile(jobId)),
  }),
  defineAction({
    name: 'compile.retry',
    title: 'actions.compile.retry',
    description:
      "Starts a compile job again with the same source, options and runner asked for, as a new job. Refused for a job of another project than the open one: its options are that project's defaults and model settings.",
    input: z.object({ jobId: z.string() }),
    risk: 'files',
    unavailable: compileUnavailable,
    run: async ({ jobId }) => jobSummary(await (await jobs()).retryCompile(jobId)),
  }),
  defineAction({
    name: 'compile.clearJobs',
    title: 'actions.compile.clearJobs',
    description:
      'Forgets the finished compile jobs of the open project, those compile.jobs lists (the compiled files stay).',
    input: z.object({}),
    risk: 'edit',
    run: () => clearFinishedJobs(),
  }),
  defineAction({
    name: 'compile.options',
    title: 'actions.compile.options',
    description:
      "Describes the compiler options a compile or the project defaults accept: without field, each option with its type, default and first sentence; with field, that option's whole JSON Schema.",
    input: z.object({ field: z.string().optional() }),
    risk: 'read',
    run: async ({ field }) => {
      const fields = await compilerFields()
      if (field) {
        const schema = fields[field]
        if (!schema)
          throw new Error(
            `No compiler option ${field}. The options are: ${Object.keys(fields).join(', ')}`,
          )
        return schema
      }
      return Object.entries(fields).map(([name, schema]) => ({
        name,
        type:
          schema.type ??
          (schema.anyOf ? schema.anyOf.map(option => option.type ?? 'object').join(' | ') : 'any'),
        default: schema.default,
        enum: schema.enum,
        description: firstSentence(schema.description),
      }))
    },
  }),
  defineAction({
    name: 'compile.getDefaults',
    title: 'actions.compile.getDefaults',
    description:
      "Returns the project's default compiler options (.project.json, key compiler): what every compile starts from before its own options.",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: () => projectDefaults(),
  }),
  defineAction({
    name: 'compile.setDefaults',
    title: 'actions.compile.setDefaults',
    description:
      "Sets the project's default compiler options, saved in .project.json: merged into the current ones (a null value removes one), or replacing them all with replace: true. Returns the new defaults.",
    input: z.object({
      options: OptionsInput,
      replace: z.boolean().default(false),
    }),
    risk: 'files',
    unavailable: noProject,
    run: ({ options, replace }) => setProjectDefaults(options, replace),
  }),
  defineAction({
    name: 'compile.showWindow',
    title: 'actions.compile.showWindow',
    description:
      "Shows the Compilation window: what to compile, that model's own settings (« Réglages de ce modèle »), and the open project's compile jobs with their progress, log, cancel and retry. source picks the model source it shows.",
    input: z.object({
      source: z
        .string()
        .optional()
        .describe('Project path of a model source to show, e.g. Models/Robot.glb'),
    }),
    risk: 'read',
    run: ({ source }) => {
      if (source) chooseSource(source)
      showCompileWindow(true)
    },
  }),
  ...MODEL_ACTIONS,
  defineAction({
    name: 'compile.showSettings',
    title: 'actions.compile.showSettings',
    description:
      "Opens Project Settings › Compiler, where the person edits the project's default compiler options (compile.setDefaults writes them).",
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: () => void showSettings('compiler'),
  }),
]
