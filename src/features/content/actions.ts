import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { ZipInto } from '@/features/shell/dialogStore'
import { KEPT, LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { prepareModels } from '@/features/compile/prepareModels'
import { noProject } from '@/stores/project'
import { messageOf } from '@shared/guards'
import { bytesToBase64 } from '@shared/base64'
import { base64ToBytes } from './bytes'
import { CONTENT_COLLECTION_ACTIONS } from './collectionActions'
import { FILE_READ_ACTIONS } from './fileReadActions'
import { FILE_WRITE_ACTIONS } from './fileWriteActions'
import { exportProjectZip, importProjectZip, mergeProjectZip } from './projectZip'
import { REFERENCE_ACTIONS } from './referenceActions'
import { THUMBNAIL_ACTIONS } from './thumbnailActions'
import { CONTENT_VIEW_ACTIONS } from './viewActions'

/**
 * The project's files, for agents and for the Content Browser alike, whole projects as zips, and
 * what the browser shows of them.
 */

const BASE64_LIMIT = 25 * 1024 * 1024

/** The models an imported project's scenes name and it lacks, compiled; a failure said, not thrown:
 *  the files are in either way. */
const preparedModels = () =>
  prepareModels({ scope: 'project', retry: true }).catch((error: unknown) => ({
    error: messageOf(error),
  }))

const ZIP_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'project.exportZip',
    title: 'actions.project.exportZip',
    description:
      'Packs the whole open project (its manifest .project.json and every folder beside it, with their role markers; the trash, .index/ and the image editor’s .ai/ left out) into <project name>.zip and downloads it in the browser. With base64: true (and download: false if the file is not wanted) the zip comes back as base64 too, up to 25 MB. Returns the file name, its size in bytes and how many files it holds.',
    input: z.object({
      download: z.boolean().default(true),
      base64: z.boolean().default(false),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ download, base64 }) => {
      const { file, size, files, bytes } = await exportProjectZip(download)
      if (base64 && size > BASE64_LIMIT)
        throw new Error(`The zip weighs ${size} bytes, over the 25 MB returned as base64`)
      return {
        file,
        size,
        files,
        downloaded: download,
        ...(base64 ? { base64: bytesToBase64(bytes) } : {}),
      }
    },
  }),
  defineAction({
    name: 'project.importZip',
    title: 'actions.project.importZip',
    description:
      'Brings in a project zip (base64; .project.json — or project.json in an older zip — at its root or in its one top folder, as project.exportZip writes it). into: "new" (the default) makes a new project in the browser storage and opens it with its start scene, under a new id; every document holding unsaved work is settled first: a person is asked, an agent passes saveFirst or discardUnsaved, or is refused with their list. into: "open" lays its files into the open project, which stays open with its settings and unsaved work: each file under the open project\'s folder of the same role (Scenes, Models…), the zip\'s manifest, role markers and collections left out, nothing written over — an entry whose name the project holds takes a number (lamp 2.glb, with its model folder lamp 2) and every path the zip\'s documents store follows. A zip of the old layout (everything under Content/, scenes as .level.json) is migrated either way: folders by role, .level.json to .scene.json, stored paths rewritten. Then the models its scenes name and the project lacks are compiled (compile.prepare), under the Preparing window. Returns, for "new", its id, name and start scene (startLevel); for "open", how many files were added, the scenes among them and what was renamed; both with models: what compile.prepare answered.',
    input: LeavingAnswer.extend({
      base64: z.string().min(1).optional(),
      bytes: z
        .instanceof(Uint8Array)
        .optional()
        .describe(
          'The zip as bytes: what the page hands over for a zip dropped on it. Use base64.',
        ),
      into: ZipInto.default('new').describe(
        'A new project opened in place of this one, or the open project',
      ),
    }),
    risk: 'files',
    run: async ({ base64, bytes, into, ...answer }, source) => {
      const zip = bytes ?? (base64 ? base64ToBytes(base64) : null)
      if (!zip) throw new Error('No zip given: pass base64')
      if (into === 'open') {
        if (noProject()) throw new Error('No project is open to add the zip to: pass into: "new"')
        const merged = await mergeProjectZip(zip)
        return { into, ...merged, models: await preparedModels() }
      }
      const project = await importProjectZip(zip, source, answer)
      if (!project) return KEPT
      return {
        into,
        id: project.id,
        name: project.name,
        startLevel: project.startLevel,
        models: await preparedModels(),
      }
    },
  }),
]

export const FILES_ACTIONS: ActionDef[] = [
  ...FILE_READ_ACTIONS,
  ...FILE_WRITE_ACTIONS,
  ...ZIP_ACTIONS,
  ...CONTENT_VIEW_ACTIONS,
  ...CONTENT_COLLECTION_ACTIONS,
  ...REFERENCE_ACTIONS,
  ...THUMBNAIL_ACTIONS,
]
