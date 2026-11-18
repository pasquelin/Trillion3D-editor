import { z } from 'zod'
import { foldForFileName } from '@shared/domain/fileName'
import type { PathChange } from '@shared/domain/fileOp'
import { isAtOrUnder, isUnder } from '@shared/domain/folder'
import { messageOf } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { rereadSettled } from '@/features/document/documentKinds'
import { namedDocument } from '@/model/documentNames'
import { parseLevel } from '@/model/level'
import { TRASH, assetKindOf, isScenePath } from '@/model/project'
import {
  copyWithCompanions,
  goingWith,
  moveFiles,
  onDisk,
  takenFor,
  type MoveOutcome,
} from '@/project/fileOps'
import { isDocumentDirty, SCENE_DOCUMENT, scenePathOf, useLevelStore } from '@/stores/level'
import { noProject, projectFs } from '@/stores/project'
import { basename, encoder, joinPath, normalizePath, walkFiles, type FileSystem } from '@/vfs/types'
import { base64ToBytes } from './bytes'
import { renamedPaths } from './bulkRename'
import {
  destinationFor,
  editablePath,
  followMoves,
  nothingAt,
  refuseRemoving,
  refuseTrash,
  takenBy,
  type FolderListings,
} from './fileGuards'
import {
  freePath,
  landingFolder,
  isInTrash,
  moveToTrash,
  outermost,
  restoreFromTrash,
  projectListing,
  sourcesGoingWith,
  sourcesMovingWith,
  sourcesRenamedBack,
} from './fileOps'

/** Changing the project's files. Nothing here erases a file but `files.emptyTrash`. */

const Paths = z.array(z.string().min(1)).min(1).max(500)

/** Refuses a scene file the scene editor could not open later, read as it will read it. */
function checkLevelText(path: string, text: string): void {
  if (!isScenePath(path)) return
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`${path} would not be valid JSON`)
  }
  const parsed = parseLevel(namedDocument(path, json))
  if (!parsed.ok) throw new Error(`${path} would not be a valid scene:\n${parsed.error}`)
}

/**
 * What a batch that moved only some of its entries adds to its answer — a partial result is the
 * ordinary one — refused outright only when nothing moved at all.
 */
function partly(outcome: MoveOutcome): { failed?: MoveOutcome['failed'] } {
  const [first] = outcome.failed
  if (first && !outcome.followed.length) throw new Error(first.error)
  return first ? { failed: outcome.failed } : {}
}

/** Where `files.move` takes `from`, refused as it refuses; `from` itself when it stays put. */
async function plannedMove(
  fs: FileSystem,
  from: string,
  to: string,
  listings?: FolderListings,
): Promise<PathChange> {
  const source = editablePath(from)
  const target = editablePath(await destinationFor(fs, source, to))
  if (isInTrash(target) && !isInTrash(source))
    throw new Error('Moving into the trash is deleting: call files.delete')
  if (!(await fs.stat(source))) throw nothingAt(source)
  if (source === target) return { from: source, to: target }
  if (isAtOrUnder(target, source)) throw new Error('A folder cannot be moved into itself')
  if (await takenBy(fs, source, target, listings)) throw new Error(`${target} already exists`)
  return { from: source, to: target }
}

/**
 * A bulk rename's moves, each one inside another's folder taken through that folder's own:
 * `Props/crate.png` renamed with `Props` lands in the renamed folder, `old_Props/old_crate.png`.
 * Each still leaves from where it is now, and `moveFiles` carries it alone, in the same batch.
 */
function throughParents(changes: readonly PathChange[]): PathChange[] {
  // The shallowest first, so a folder's landing is known before what it holds is placed.
  const byDepth = [...changes].sort((one, other) => one.from.length - other.from.length)
  const landing = new Map<string, string>()
  for (const { from, to } of byDepth) {
    const parent = byDepth.filter(other => isUnder(from, other.from)).at(-1)
    const there = parent && landing.get(parent.from)
    landing.set(from, parent && there ? `${there}${to.slice(parent.from.length)}` : to)
  }
  return changes.map(({ from, to }) => ({ from, to: landing.get(from) ?? to }))
}

/**
 * Several entries into one folder in ONE batch, as ADS's `files.move` takes its `paths`: one
 * journal, one walk of the project, one pass over its documents. The outermost only — a folder
 * carries the files in it. Each that cannot go is refused alone, the rest moving, and two taking
 * one name there are refused as ADS's plan refuses them: the second is taken.
 */
async function moveInto(fs: FileSystem, paths: readonly string[], to: string) {
  const folder = normalizePath(to)
  if ((await fs.stat(folder))?.kind !== 'folder')
    throw new Error(`${folder} is not a folder: several paths move into a folder`)
  const changes: PathChange[] = []
  const refused: MoveOutcome['failed'] = []
  const claimed = new Set<string>()
  const listings: FolderListings = new Map()
  for (const path of outermost(paths)) {
    try {
      const change = await plannedMove(fs, path, folder, listings)
      if (change.from === change.to) continue
      const name = foldForFileName(change.to)
      if (claimed.has(name)) throw new Error(`${change.to} already exists`)
      claimed.add(name)
      changes.push(change)
    } catch (error) {
      refused.push({ path, error: messageOf(error) })
    }
  }
  const outcome = changes.length ? await moveFiles(fs, changes) : null
  if (outcome) await followMoves(fs, outcome)
  const failed = [...refused, ...(outcome?.failed ?? [])]
  if (failed[0] && !outcome?.followed.length) throw new Error(failed[0].error)
  return {
    moved: outcome?.done ?? [],
    followed: outcome?.rewritten ?? [],
    ...(failed.length ? { failed } : {}),
  }
}

/**
 * What a write of the open scene's file did to it: read again, as every document holding no
 * unsaved work is (`startDocumentKinds`), once that read has landed.
 */
async function openLevelNote(path: string, dirty: boolean): Promise<string | undefined> {
  if (scenePathOf(useLevelStore.getState()) !== path) return undefined
  if (dirty)
    return 'The open scene has unsaved edits in the editor and was not reloaded; level.save would overwrite this write.'
  await rereadSettled(path)
  return 'The open scene was reloaded from the new file.'
}

export const FILE_WRITE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'files.write',
    title: 'actions.files.write',
    description:
      'Writes a project file from text (UTF-8) or base64, creating its folders; an existing file is replaced, its old version moved to .trash/ first (files.restore brings it back). A .scene.json must be a valid scene. Writing the open scene reloads it in the editor when it has no unsaved edits. Files the editor keeps for itself (dotted: the folder-role markers, .index/) are refused. Not for .project.json (use project.update) nor the trash. Returns path, size and whether it was created.',
    input: z
      .object({
        path: z.string().min(1).describe('Project path, e.g. "Scripts/Spin.ts"'),
        text: z.string().optional(),
        base64: z.string().optional(),
      })
      .refine(input => (input.text === undefined) !== (input.base64 === undefined), {
        message: 'Give exactly one of text or base64',
      }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, text, base64 }) => {
      const clean = editablePath(path)
      refuseTrash(clean)
      const fs = projectFs()
      const existing = await fs.stat(clean)
      if (existing?.kind === 'folder') throw new Error(`${clean} is a folder`)
      if (text !== undefined) checkLevelText(clean, text)
      const data = text ?? base64ToBytes(base64 ?? '')
      // The version replaced goes to the trash, as every other overwrite here: nothing is lost,
      // and nothing is written over a version that could not go.
      const trashed = existing ? await moveToTrash(fs, [clean]) : null
      const stuck = trashed?.failed[0]
      if (stuck) throw new Error(stuck.error)
      const kept = trashed?.done[0]?.to
      // The scene's own, edited or waiting behind a model open as a scene.
      const dirty = isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT)
      await fs.write(clean, data)
      const size = (typeof data === 'string' ? encoder.encode(data) : data).byteLength
      await rereadSettled(clean)
      const note = await openLevelNote(clean, dirty)
      return {
        path: clean,
        size,
        created: !existing,
        ...(kept ? { previous: kept } : {}),
        ...(note ? { note } : {}),
      }
    },
  }),
  defineAction({
    name: 'files.mkdir',
    title: 'actions.files.mkdir',
    description: 'Creates a folder (and its parents). Does nothing when it already exists.',
    input: z.object({ path: z.string().min(1).describe('e.g. "Images/Walls"') }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path }) => {
      const clean = editablePath(path)
      refuseTrash(clean)
      const fs = projectFs()
      if ((await fs.stat(clean))?.kind === 'file') throw new Error(`${clean} is a file`)
      await fs.mkdir(clean)
      return { path: clean }
    },
  }),
  defineAction({
    name: 'files.move',
    title: 'actions.files.move',
    description:
      "Renames or moves a file or folder. to is the new path; when to is an existing folder, the entry moves into it keeping its name. from may also list several paths (as AI Desktop Studio's files.move takes paths): they move together into the folder to, in one batch — a folder and a file inside it move as the folder, an entry already in to stays, and one that cannot move is listed in failed while the others move. A scene takes its HLOD build with it (Main_HLOD beside Main.scene.json), a build already standing at the destination being an orphan that goes to the trash; a build still running for it is cancelled. Refused when the destination exists; a name differing only in case is the same file renamed, never a duplicate (as on macOS and Windows), and one that differs from another entry only in case is taken. Every document naming a moved path follows it: scenes (model sources, script components, material textures), interfaces, control maps, animation graphs, a model's .compile.json (its source), the project manifest (its start scene) and the quoted paths of .ts scripts; followed lists the documents rewritten. An open document follows its file, its tab, unsaved edits and undo history with it, and the paths it stores follow too, in one undo step. A folder that serves a role (Scenes, Scripts, Images…) keeps serving it under its new name or place: its role marker moves with it. Each file is copied, read back and compared before its original goes, and the move is written down first, so one cut short is finished when the project next opens.",
    input: z.object({
      from: z
        .union([z.string().min(1), Paths])
        .describe('A path, or several moved together into the folder to'),
      to: z.string().describe('New path, or an existing folder to move into ("" is the root)'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ from, to }) => {
      const fs = projectFs()
      if (typeof from !== 'string') return moveInto(fs, from, to)
      const change = await plannedMove(fs, from, to)
      if (change.from === change.to) return { ...change, moved: false }
      const outcome = await moveFiles(fs, [change])
      await followMoves(fs, outcome)
      const [stuck] = outcome.failed
      if (stuck) throw new Error(stuck.error)
      return { ...change, moved: true, followed: outcome.rewritten }
    },
  }),
  defineAction({
    name: 'files.rename',
    title: 'actions.files.rename',
    description:
      'Renames several files or folders at once, each beside where it is, in one batch — a bulk rename: `prefix` and `suffix` are added to each name, `find` is replaced by `replace` in it (case ignored unless `matchCase`). The extension stays, so a scene stays a scene. A folder renamed with entries inside it takes them along renamed (Props and Props/crate.png with prefix old_ give old_Props/old_crate.png). Every document naming a renamed path follows it, as files.move. One that cannot be renamed (its new name taken, or taken by another of the batch) is listed in failed while the others go. Returns renamed (from, to) and followed.',
    input: z.object({
      paths: Paths,
      prefix: z.string().optional(),
      suffix: z.string().optional(),
      find: z.string().optional().describe('Text replaced in each name'),
      replace: z.string().optional().describe('What find becomes; "" removes it'),
      matchCase: z.boolean().optional(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ paths, ...rule }) => {
      const fs = projectFs()
      const changes: PathChange[] = []
      const refused: MoveOutcome['failed'] = []
      const claimed = new Set<string>()
      const listings: FolderListings = new Map()
      for (const { from, to } of renamedPaths(paths, rule)) {
        try {
          const change = await plannedMove(fs, from, to, listings)
          if (change.from === change.to) continue
          const name = foldForFileName(change.to)
          if (claimed.has(name)) throw new Error(`${change.to} is the new name of another path too`)
          claimed.add(name)
          changes.push(change)
        } catch (error) {
          refused.push({ path: from, error: messageOf(error) })
        }
      }
      const outcome = changes.length ? await moveFiles(fs, throughParents(changes)) : null
      if (outcome) await followMoves(fs, outcome)
      const failed = [...refused, ...(outcome?.failed ?? [])]
      if (failed[0] && !outcome?.done.length) throw new Error(failed[0].error)
      return {
        renamed: outcome?.done ?? [],
        followed: outcome?.rewritten ?? [],
        ...(failed.length ? { failed } : {}),
      }
    },
  }),
  defineAction({
    name: 'files.copy',
    title: 'actions.files.copy',
    description:
      'Copies a file or a folder with everything in it — a PNG with the layers file kept beside it (Wall.ora), under the copy’s name. to is the new path; when to is an existing folder, the copy goes into it under a name free for the file and its layers file ("brick 2.png" if needed). A scene’s HLOD build is not copied: the copy builds its own at its first save. Refused when to is an existing file, or when a layers file already stands where the copy’s would land. Returns the path of the copy.',
    input: z.object({ from: z.string().min(1), to: z.string() }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ from, to }) => {
      const fs = projectFs()
      const source = editablePath(from)
      if (!(await fs.stat(source))) throw nothingAt(source)
      const clean = normalizePath(to)
      const into = !clean || (await fs.stat(clean))?.kind === 'folder'
      // A layered picture keeps its layers: its `.ora` comes along under the copy's name — found
      // once, for every name tried — and nothing is copied when a file stands where either lands.
      const going = goingWith(fs, source, 'copy')
      const target = into
        ? await freePath(takenFor(fs, going), editablePath(joinPath(clean, basename(source))))
        : editablePath(clean)
      refuseTrash(target)
      if (isAtOrUnder(target, source)) throw new Error('A folder cannot be copied into itself')
      await copyWithCompanions(fs, source, target, going)
      return { from: source, path: target }
    },
  }),
  defineAction({
    name: 'files.delete',
    title: 'actions.files.delete',
    description:
      'Deletes files or folders by moving them to .trash/<date>/<their path>: nothing is erased (files.restore brings them back, files.emptyTrash erases for good). A compiled model takes with it the source file only it was compiled from. Refused for .project.json, the open scene and the start scene. A tab open on a deleted file stays open with what it holds, as in AI Desktop Studio: saving it writes the file back where it was. What names a deleted file keeps its path, so a restore makes it whole again. A scene takes its HLOD build (Main_HLOD) with it, and a build running for it is cancelled. A role folder thrown away is laid down again, empty, by the next file written for that role. Returns where each went, and failed for any that could not go.',
    input: z.object({ paths: Paths }),
    risk: 'destructive',
    unavailable: noProject,
    run: async ({ paths }) => {
      const fs = projectFs()
      const clean = outermost(paths.map(editablePath))
      for (const path of clean) {
        refuseTrash(path)
        refuseRemoving(path)
        if (!(await fs.stat(path))) throw nothingAt(path)
      }
      const sources = sourcesGoingWith(await projectListing(fs), clean)
      const outcome = await moveToTrash(fs, outermost([...clean, ...sources]))
      await followMoves(fs, outcome)
      return { trashed: outcome.done, ...partly(outcome) }
    },
  }),
  defineAction({
    name: 'files.restore',
    title: 'actions.files.restore',
    description:
      'Puts entries of the trash (paths under .trash/<date>/, see files.list with includeTrash) back where they were deleted from, under a free name when that place is taken again. A scene brings its HLOD build back with it. Returns where each went, and failed for any that could not.',
    input: z.object({ paths: Paths }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ paths }) => {
      const fs = projectFs()
      const listing = await projectListing(fs, true)
      const sources = sourcesMovingWith(listing, paths)
      const outcome = await restoreFromTrash(fs, [...paths, ...sources])
      const renamed = sourcesRenamedBack(listing, outcome.done)
      if (renamed.length > 0) {
        // Imported here: the compile's modules arrive with the first call, not at start-up.
        const { updateModelSettings } = await import('@/features/compile/modelSettings')
        for (const { model, source } of renamed)
          await updateModelSettings(model, settings => ({ ...settings, source }))
      }
      await followMoves(fs, outcome)
      return { restored: outcome.done, ...partly(outcome) }
    },
  }),
  defineAction({
    name: 'files.emptyTrash',
    title: 'actions.files.emptyTrash',
    description:
      'Erases everything in the project trash (.trash) for good. Returns how many files went.',
    input: z.object({}),
    risk: 'destructive',
    unavailable: noProject,
    run: async () => {
      const fs = projectFs()
      if (!(await fs.stat(TRASH))) return { removed: 0 }
      const removed = (await walkFiles(fs, TRASH)).length
      await fs.remove(TRASH)
      return { removed }
    },
  }),
  defineAction({
    name: 'files.import',
    title: 'actions.files.import',
    description:
      'Brings a file into the project from base64 (a data: URL works too). path is a project path, or a bare file name that lands in the folder of its role (found by the folder\'s role marker, so a renamed folder still receives): pictures in Images, models in Models, audio in Audio, scripts in Scripts, .scene.json in Scenes, .ui.json in GUI, .input.json in Controls, .anim.json in Animations, other JSON in Data, the rest at the project root. Never replaces a file: a taken name becomes "name 2.ext". Returns the path used.',
    input: z.object({
      path: z.string().min(1).describe('"Images/brick.png", or just "brick.png"'),
      base64: z.string().min(1),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, base64 }) => {
      const wanted = path.includes('/')
        ? path
        : joinPath(await landingFolder(assetKindOf(path)), path)
      const clean = editablePath(wanted)
      refuseTrash(clean)
      const fs = projectFs()
      const target = await freePath(onDisk(fs), clean)
      const bytes = base64ToBytes(base64)
      await fs.write(target, bytes)
      return { path: target, size: bytes.byteLength }
    },
  }),
]
