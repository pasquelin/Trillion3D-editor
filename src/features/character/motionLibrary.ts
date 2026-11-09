import { create } from 'zustand'
import { editorUrl, servedFolder } from '@/engine/loadEngine'
import { noteMotionFileWritten } from '@/features/animation/motionFiles'
import { useViewportClips } from '@/features/animation/viewportClips'
import { projectPathsWhere } from '@/features/content/fileOps'
import { fetchBytes } from '@/runtime/assetRead'
import { isMotionPath } from '@/runtime/animation/motionPath'
import { LIBRARY_FOLDER, libraryPath } from '@/runtime/animation/modelClips'
import { writeMotion } from '@/runtime/animation/motionGlb'
import type { Motion } from '@/runtime/animation/motion'
import { documentPathFor } from '@/model/project'
import { availableDocumentPath, making } from '@/project/documentPaths'
import { folderFor, roleFolderOf } from '@/project/roleFolders'
import { projectFs, requireOpenProject } from '@/stores/project'
import { isUnder } from '@shared/domain/folder'
import { orElse } from '@shared/promises'
import type { FileSystem } from '@/vfs/types'

/**
 * Where a motion comes from, for the editor's pickers: AI Desktop Studio's library the app serves
 * (`public/animations`), and the project's own motion files (`Animations/*.glb`) — what a clip is
 * chosen from, and where a retargeted one is written.
 */

let libraryRead: Promise<string[]> | null = null

/** The library's clips, by their folder's name (`public/animations/files.json`); none until read. */
export function libraryNames(): Promise<string[]> {
  libraryRead ??= servedFolder(LIBRARY_FOLDER).catch(() => {
    libraryRead = null
    return []
  })
  return libraryRead
}

/** The project's motion files: every glTF of the animations role's folder. */
export async function projectMotions(): Promise<string[]> {
  const folder = roleFolderOf('animations')
  const wanted = (path: string) => isMotionPath(path) && isUnder(path, folder)
  return orElse(projectPathsWhere(projectFs(), wanted), [])
}

/** A library clip's file, as the editor serves it. */
export const libraryClipBytes = (name: string): Promise<Uint8Array> =>
  fetchBytes(editorUrl(libraryPath(name)))

const MOTION_EXTENSION = '.glb'

/** Where a motion goes in `files`: `folder`, else the animations role's folder. */
const motionFolder = async (folder: string | undefined, files: FileSystem): Promise<string> =>
  folder ?? (await folderFor('animations', files))

/**
 * A new motion, written without replacing one — `name`, then `name-2`, `name-3`… — in the
 * animations role's folder or `folder` of `files`, the project it is asked in (refused once
 * another is open); its path. Its bytes as given, or a motion written as a `.glb`.
 */
export async function writeNewMotion(
  name: string,
  folder: string | undefined,
  motion: Motion | Uint8Array,
  files: FileSystem = projectFs(),
): Promise<string> {
  const into = await motionFolder(folder, files)
  const path = await availableDocumentPath(name, into, MOTION_EXTENSION, { files })
  await making(path, () =>
    files.write(path, motion instanceof Uint8Array ? motion : writeMotion(motion)),
  )
  // Written: the models playing it read it again.
  noteMotionFileWritten(path)
  useMotionList.getState().refresh()
  return path
}

/**
 * A library clip copied into the project as it is (`Animations/<Name>.glb`), so the game the
 * project exports carries it; the copy already there is kept. Into the project it is asked in,
 * refused once another is open.
 */
export async function importLibraryClip(name: string, folder?: string): Promise<string> {
  const fs = projectFs()
  if (!(await libraryNames()).includes(name)) throw new Error(`The library has no clip ${name}`)
  const path = documentPathFor(name, await motionFolder(folder, fs), MOTION_EXTENSION)
  if (await fs.stat(path)) return path
  const bytes = await libraryClipBytes(name)
  requireOpenProject(fs)
  await fs.write(path, bytes)
  useMotionList.getState().refresh()
  return path
}

/** A model actor's own clips, as the viewport read them once it loaded the model. */
export const ownClipsOf = (actorId: string) => useViewportClips.getState().byActor[actorId] ?? []

/**
 * The clip as a document keeps it: the model's own by name, a motion file by path, and a library
 * clip the model does not ship as the project's copy, so the exported game carries it. Null for a
 * name that is none of these.
 */
export async function storedClip(actorId: string, clip: string): Promise<string | null> {
  if (isMotionPath(clip)) return clip
  if (ownClipsOf(actorId).some(one => one.name === clip)) return clip
  if ((await libraryNames()).includes(clip)) return importLibraryClip(clip)
  return null
}

/** The project's motions and the library's, read again whenever one is written. */
export const useMotionList = create<{
  project: string[]
  library: string[]
  refresh: () => void
}>(set => ({
  project: [],
  library: [],
  refresh: () => {
    void Promise.all([projectMotions(), libraryNames()]).then(([project, library]) =>
      set({ project, library }),
    )
  },
}))
