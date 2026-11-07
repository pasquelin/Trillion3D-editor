import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { KEPT, LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { noProject } from '@/stores/project'
import { bytesToBase64 } from '@shared/base64'
import { base64ToBytes } from './bytes'
import { CONTENT_COLLECTION_ACTIONS } from './collectionActions'
import { FILE_READ_ACTIONS } from './fileReadActions'
import { FILE_WRITE_ACTIONS } from './fileWriteActions'
import { exportProjectZip, importProjectZip } from './projectZip'
import { REFERENCE_ACTIONS } from './referenceActions'
import { THUMBNAIL_ACTIONS } from './thumbnailActions'
import { CONTENT_VIEW_ACTIONS } from './viewActions'

/**
 * The project's files, for agents and for the Content Browser alike, whole projects as zips, and
 * what the browser shows of them.
 */

const BASE64_LIMIT = 25 * 1024 * 1024

const ZIP_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'project.exportZip',
    title: 'actions.project.exportZip',
    description:
      'Packs the whole open project (its manifest .project.json and every folder beside it, with their role markers; the trash and .index/ left out) into <project name>.zip and downloads it in the browser. With base64: true (and download: false if the file is not wanted) the zip comes back as base64 too, up to 25 MB. Returns the file name, its size in bytes and how many files it holds.',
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
      'Makes a new project in the browser storage from a project zip (base64; .project.json — or project.json in an older zip — at its root or in its one top folder, as project.exportZip writes it) and opens it with its start scene. A zip of the old layout (everything under Content/, scenes as .level.json) is migrated as it opens: folders to the root by role, .level.json to .scene.json, every stored path rewritten. The imported project gets a new id. Every document holding unsaved work is settled first: a person is asked, an agent passes saveFirst or discardUnsaved, or is refused with their list. Returns its id, name and start scene (startLevel).',
    input: LeavingAnswer.extend({
      base64: z.string().min(1).optional(),
      bytes: z
        .instanceof(Uint8Array)
        .optional()
        .describe(
          'The zip as bytes: what the page hands over for a zip dropped on it. Use base64.',
        ),
    }),
    risk: 'files',
    run: async ({ base64, bytes, ...answer }, source) => {
      const zip = bytes ?? (base64 ? base64ToBytes(base64) : null)
      if (!zip) throw new Error('No zip given: pass base64')
      const project = await importProjectZip(zip, source, answer)
      if (!project) return KEPT
      return { id: project.id, name: project.name, startLevel: project.startLevel }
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
