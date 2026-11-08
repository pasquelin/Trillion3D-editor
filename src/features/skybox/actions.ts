import { z } from 'zod'
import {
  ADJUSTMENT_FIELDS,
  NEUTRAL_ADJUSTMENTS,
  type AdjustmentStack,
} from '@shared/domain/adjustments'
import {
  FACE_SIZES,
  MAX_FIELD_OF_VIEW,
  MIN_FIELD_OF_VIEW,
  SKY_PANORAMAS,
  SKYBOX_VIEWS,
  type SkyboxContent,
} from '@shared/domain/skybox'
import { isUnder } from '@shared/domain/folder'
import { defined, messageOf } from '@shared/guards'
import { defineAction, isPersonSource, type ActionDef } from '@/core/actions/registry'
import { freePath, splitName } from '@/features/content/fileOps'
import { existingFile } from '@/features/content/fileReadActions'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import { i18n } from '@/i18n/i18n'
import { Color } from '@/model/level'
import { SKYBOX_EXTENSION, VIDEO_EXTENSIONS } from '@/model/project'
import {
  ENVIRONMENT_INTENSITY,
  isSkySource,
  SkyboxContentSchema,
  SUN_AZIMUTH,
  SUN_ELEVATION,
  SUN_INTENSITY,
} from '@/model/skybox'
import { CALL_WAIT_SECONDS } from '@/mcp/protocol'
import { onDisk } from '@/project/fileOps'
import { folderFor, roleFolderOf } from '@/project/roleFolders'
import { writeLog } from '@/stores/editor'
import { useJobs } from '@/stores/jobs'
import { aimAtProject, noProject, useProjectStore, writableWhileOpen } from '@/stores/project'
import { skyboxViewOf, useSkyboxViews } from '@/stores/skyboxViews'
import { startTask, waitForTask } from '@/stores/tasks'
import { basename, dirname, joinPath, normalizePath } from '@/vfs/types'
import { createSkyboxFile } from './createSkybox'
import { skyboxDocuments } from './skyboxDocuments'

/**
 * The sky as agents drive it: what it hangs, its sun, its grading, what it lights, how it is looked
 * at and what it exports, each the action a control of its tab or of Details calls. An edit is an
 * undoable step of that file, saved by `skybox.save`; the view is session state, and changes no file.
 */

const FORMAT_HINT = `A sky is a ${SKYBOX_EXTENSION} (glTF, the format AI Desktop Studio writes) in the skyboxes role's folder: a directional light for the sun, a node rotation for the horizon, and the rest in extras. The editor holds it as { source: { path } | null (the project path of an equirectangular picture or 360° video), adjustments: { exposure (stops), contrast, saturation, temperature, tint, rotationY (horizon, radians), blur }, sun: { elevation, azimuth (radians), intensity, color "#rrggbb" }, environment: { intensity (image-based lighting), showBackground }, generation?: { modelId, modelLabel, prompt, seed? } (what made the picture, stated once) }.`

const PATH = z
  .string()
  .optional()
  .describe(
    `The sky, a ${SKYBOX_EXTENSION} project path such as "Skyboxes/Dusk.gltf". Default: the sky whose tab is in front.`,
  )

const family = fileFamily<SkyboxContent>({
  kind: 'skybox',
  documents: skyboxDocuments,
  schema: SkyboxContentSchema,
  extension: SKYBOX_EXTENSION,
  within: () => roleFolderOf('skyboxes'),
  noun: 'sky',
})

const viewOf = (path: string) => skyboxViewOf(useSkyboxViews.getState(), path)

const answer = (path: string) => ({
  ...family.held(path),
  content: family.value(path),
  view: viewOf(path),
})

/** One checked, undoable step of the file, answered with the sky as held. */
async function step(path: string | undefined, change: (content: SkyboxContent) => SkyboxContent) {
  const at = await family.edit(path, content => family.checked(change(content)))
  return answer(at)
}

/**
 * Where a file came from, as far as the job store knows: the model and what the person wrote. A
 * job keeps no seed, and no prompt when its form had none: the empty prompt is the truth of what
 * is known, never a claim that there was none.
 */
function provenanceOf(path: string | null): SkyboxContent['generation'] {
  if (!path) return undefined
  const project = useProjectStore.getState().record?.id
  const job = useJobs
    .getState()
    .jobs.find(one => one.projectPath === project && one.assetIds.includes(path))
  return job
    ? { modelId: job.targetId, modelLabel: job.label, prompt: job.prompt ?? '' }
    : undefined
}

/** A file a sky can hang, by the path it goes by; refused with the reason when it is not one. */
async function hangable(source: string): Promise<string> {
  const chosen = normalizePath(source)
  if (!isSkySource(chosen))
    throw new Error(`A sky hangs a picture or a video: ${chosen} is neither`)
  // Missing, it says where a path of the old layout now lies.
  const entry = await existingFile(source)
  if (entry.kind !== 'file') throw new Error(`${chosen} is a folder, not a picture or a video`)
  return chosen
}

const listSkies = async () => ({
  skies: await family.list(content => ({ source: content.source?.path ?? null })),
})

const ADJUSTMENT_KEYS: readonly (keyof AdjustmentStack)[] = ADJUSTMENT_FIELDS.map(({ key }) => key)

const adjustmentRanges = ADJUSTMENT_FIELDS.map(
  ({ key, min, max }) => `${key} ${min} to ${max}`,
).join(', ')

const Export = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('faces'),
    size: z
      .number()
      .refine(size => FACE_SIZES.includes(size), `A face is ${FACE_SIZES.join(', ')} px`)
      .describe(`Each face's side, in pixels: ${FACE_SIZES.join(', ')}`),
  }),
  z.object({ kind: z.literal('panorama'), target: z.enum(SKY_PANORAMAS) }),
])

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'skybox.list',
    title: 'actions.skybox.list',
    description: `Lists the skies (${SKYBOX_EXTENSION} in the skyboxes role's folder) of the project: path, what each hangs, whether a tab holds unsaved changes. ${FORMAT_HINT}`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: listSkies,
  }),
  defineAction({
    name: 'skybox.get',
    title: 'actions.skybox.get',
    description: `Reads a sky as the editor holds it (unsaved edits included): its content, how its tab is looked at (view, fieldOfView, probes), whether it is dirty, and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
  defineAction({
    name: 'skybox.setView',
    title: 'actions.skybox.setView',
    description: `Changes how a sky's tab is looked at, never the file, and no undo step: view (${SKYBOX_VIEWS.join(', ')}: immersive is the 3D sky, the rest flat layouts), fieldOfView (the immersive view's lens, degrees), probes (the test spheres that show the light it gives). Answers the view as it stands. Opens the tab.`,
    input: z.object({
      path: PATH,
      view: z.enum(SKYBOX_VIEWS).optional(),
      fieldOfView: z.number().min(MIN_FIELD_OF_VIEW).max(MAX_FIELD_OF_VIEW).optional(),
      probes: z.boolean().optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, ...patch }) => {
      const at = await family.target(path)
      useSkyboxViews.getState().set(at, defined(patch))
      return { path: at, view: viewOf(at) }
    },
  }),
]

const EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'skybox.create',
    title: 'actions.skybox.create',
    description: `Creates an empty sky in <name>${SKYBOX_EXTENSION} of the skyboxes role's folder (Skyboxes by default, found by its role marker, laid down if missing) or of a folder under it (a ${SKYBOX_EXTENSION} anywhere else is a model), opens it and returns its path and content. Hang a picture or a video on it with skybox.setSource: a generation never lands in a sky by itself. ${FORMAT_HINT}`,
    input: z.object({
      name: z.string().min(1).optional().describe('File name without extension, e.g. "Dusk"'),
      folder: z.string().optional().describe('Project folder, under the skyboxes one'),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, folder, open }) => {
      const { path, content } = await createSkyboxFile({ name, folder })
      if (open) family.open(path)
      return { path, content }
    },
  }),
  defineAction({
    name: 'skybox.openPicture',
    title: 'actions.skybox.openPicture',
    description: `Opens the sky made of a picture or a 360° video of the project: the sky that already hangs it, else a new ${SKYBOX_EXTENSION} named after the file and hanging it, written at once, in the folder it sits in when that is under the skyboxes one and in the skyboxes folder otherwise. It is what a double-click on a picture of the skyboxes folder does, and the way from a generated panorama to a sky. The file is referenced, never rewritten. Answers the sky's path and whether it was made.`,
    input: z.object({ source: z.string().min(1).describe('A project path') }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ source }) => {
      const chosen = await hangable(source)
      const { skies } = await listSkies()
      const found = skies.find(sky => 'source' in sky && sky.source === chosen)
      if (found) {
        family.open(found.path)
        return { path: found.path, made: false }
      }
      const generation = provenanceOf(chosen)
      const { path } = await createSkyboxFile({
        name: splitName(basename(chosen))[0],
        folder: isUnder(chosen, roleFolderOf('skyboxes')) ? dirname(chosen) : undefined,
        starts: { source: { path: chosen }, ...(generation ? { generation } : {}) },
      })
      family.open(path)
      return { path, made: true }
    },
  }),
  defineAction({
    name: 'skybox.set',
    title: 'actions.skybox.set',
    description: `Replaces a sky whole with the one given, validated against the format (one undoable step; save with skybox.save). A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({ path: z.string().min(1), content: SkyboxContentSchema }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, content }) => ({ ...(await family.replace(path, content)), content }),
  }),
  defineAction({
    name: 'skybox.setSource',
    title: 'actions.skybox.setSource',
    description: `Hangs an equirectangular picture or a 360° video (${VIDEO_EXTENSIONS.join(', ')}) of the project in a sky, or takes it back off with null. Any picture goes, wherever it is filed. The file is referenced, never rewritten. A new source replaces what the sky said produced its picture, in the same undoable step: the model that made it, when a generation of this project filed it.`,
    input: z.object({
      path: PATH,
      source: z.string().min(1).nullable().describe('A project path, or null for no source'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, source }) => {
      const chosen = source === null ? null : await hangable(source)
      const generation = provenanceOf(chosen)
      return step(path, ({ generation: _replaced, ...content }) => ({
        ...content,
        source: chosen === null ? null : { path: chosen },
        ...(generation ? { generation } : {}),
      }))
    },
  }),
  defineAction({
    name: 'skybox.setSun',
    title: 'actions.skybox.setSun',
    description: `Changes a sky's sun; a field left out stays. elevation in radians (0 the horizon, up to ±${SUN_ELEVATION.max.toFixed(3)}, just short of the poles), azimuth in radians (0 aims at +Z and grows towards +X), intensity ${SUN_INTENSITY.min} to ${SUN_INTENSITY.max}, color #rrggbb. One undoable step.`,
    input: z.object({
      path: PATH,
      elevation: z.number().min(SUN_ELEVATION.min).max(SUN_ELEVATION.max).optional(),
      azimuth: z.number().min(SUN_AZIMUTH.min).max(SUN_AZIMUTH.max).optional(),
      intensity: z.number().min(SUN_INTENSITY.min).max(SUN_INTENSITY.max).optional(),
      color: Color.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, ...patch }) =>
      step(path, content => ({ ...content, sun: { ...content.sun, ...defined(patch) } })),
  }),
  defineAction({
    name: 'skybox.setAdjustment',
    title: 'actions.skybox.setAdjustment',
    description: `Sets one dial of a sky's non-destructive grading, by key: ${adjustmentRanges}. Neutral is exposure, temperature, tint, rotationY and blur 0, contrast and saturation 1. The file on disk is never rewritten. One undoable step.`,
    input: z
      .object({
        path: PATH,
        key: z.enum(ADJUSTMENT_KEYS),
        value: z.number(),
      })
      .refine(
        ({ key, value }) => {
          const field = ADJUSTMENT_FIELDS.find(one => one.key === key)
          return field !== undefined && value >= field.min && value <= field.max
        },
        { error: `Out of range: ${adjustmentRanges}` },
      ),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, key, value }) =>
      step(path, content => ({
        ...content,
        adjustments: { ...content.adjustments, [key]: value },
      })),
  }),
  defineAction({
    name: 'skybox.resetAdjustments',
    title: 'actions.skybox.resetAdjustments',
    description:
      "Brings every dial of a sky's grading back to neutral, in one undoable step. The source and the sun stay.",
    input: z.object({ path: PATH }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) =>
      step(path, content => ({ ...content, adjustments: { ...NEUTRAL_ADJUSTMENTS } })),
  }),
  defineAction({
    name: 'skybox.setEnvironment',
    title: 'actions.skybox.setEnvironment',
    description: `Changes what a sky lights; a field left out stays. intensity (${ENVIRONMENT_INTENSITY.min} to ${ENVIRONMENT_INTENSITY.max}) multiplies the image-based lighting the test objects receive; showBackground draws the picture behind them, or only its light. One undoable step.`,
    input: z.object({
      path: PATH,
      intensity: z
        .number()
        .min(ENVIRONMENT_INTENSITY.min)
        .max(ENVIRONMENT_INTENSITY.max)
        .optional(),
      showBackground: z.boolean().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, ...patch }) =>
      step(path, content => ({
        ...content,
        environment: { ...content.environment, ...defined(patch) },
      })),
  }),
  defineAction({
    name: 'skybox.export',
    title: 'actions.skybox.export',
    description: `Renders a sky, its grading applied (a video's first frame), into a new folder <skyboxes folder>/<name>/ of the project, "Dusk 2" when "Dusk" is taken, so an earlier export is never overwritten: six square faces named <name>_Rt, _Lf, _Up, _Dn, _Ft, _Bk (kind "faces", size ${FACE_SIZES.join(', ')}), or one panorama holding a range eight bits cannot (kind "panorama", target ${SKY_PANORAMAS.join(', ')}). It takes seconds, shown in the status line, where a person may stop it (task.cancelLocalTask, by its id). Refused for a sky with no source. Answers the folder and the files written, or { cancelled: true } once stopped; still running after ${CALL_WAIT_SECONDS} s, it answers { taskId } instead, and task.wait follows it to its end.`,
    input: z.object({ path: PATH, command: Export }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, command }, source) => {
      // The project pressed in, taken before the first await and read and written there alone: one
      // closed or left during the render ends the export (`ProjectChanged`), said as its failure.
      const out = writableWhileOpen(aimAtProject())
      const at = await family.target(path, false)
      // Read once, before any wait: a slider moved during the export would otherwise grade one sky's
      // pixels with another's settings.
      const content = family.value(at)
      if (!content.source) throw new Error(`${at} has no source to export`)
      const name = splitName(basename(at))[0]
      const task = startTask(i18n.t('skybox.exporting', { name }), async watch => {
        // Through `import()`: the export pass is for whoever exports, not for whoever opens a sky.
        const { renderSkyboxFiles } = await import('./skyboxExport')
        const files = await renderSkyboxFiles(content, name, command, file => out.read(file), watch)
        watch.signal?.throwIfAborted()
        const folder = await freePath(onDisk(out), joinPath(await folderFor('skyboxes', out), name))
        // One file at a time, the stop heard before each: a stopped export writes nothing more.
        // The first write lays the folder.
        const paths: string[] = []
        for (const file of files) {
          watch.signal?.throwIfAborted()
          const path = joinPath(folder, `${file.name}${file.extension}`)
          await out.write(path, file.bytes)
          paths.push(path)
        }
        return { folder, files: paths }
      })
      const answer = task.done.then(
        written => {
          if (!written) return { cancelled: true }
          writeLog(
            'info',
            'skybox',
            i18n.t('skybox.exported', { count: written.files.length, folder: written.folder }),
            { reveal: written.files[0], announce: isPersonSource(source) },
          )
          return written
        },
        (error: unknown) => {
          if (!isPersonSource(source)) throw error
          // Seconds after the press, once they may have gone on working: said where they look.
          writeLog('error', 'skybox', i18n.t('skybox.exportFailed', { name }), {
            detail: messageOf(error),
          })
          return { failed: messageOf(error) }
        },
      )
      // Past the wait an agent hears of a failure from `task.wait`, not from this answer.
      void answer.catch(() => {})
      const standing = await waitForTask(task.id, CALL_WAIT_SECONDS * 1000)
      return standing.state === 'running' ? { taskId: task.id } : answer
    },
  }),
  ...family.historyActions({
    path: PATH,
    save: `Writes a sky to its ${SKYBOX_EXTENSION}. Refused, with the reason, when the file holds more than a sky writes back: a second scene, another light, a mesh, an extension.`,
    undo: 'Undoes the last edit of a sky (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of a sky.',
  }),
]

export const SKYBOX_ACTIONS: ActionDef[] = [...READ_ACTIONS, ...EDIT_ACTIONS]
