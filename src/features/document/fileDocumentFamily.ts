import { z } from 'zod'
import { isUnder } from '@shared/domain/folder'
import { folderField, type FolderRole } from '@shared/domain/folderRole'
import { messageOf } from '@shared/guards'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { UNNAMED } from '@/features/library/templateWords'
import { frontPathOf, openDocument, type DocumentKind } from '@/features/shell/documents'
import { sameValues } from '@/helpers/objects'
import type { FileDocuments } from '@/stores/fileDocuments'
import { noProject, projectFs, requireOpenProject, throwIfProjectChanged } from '@/stores/project'
import { projectPathsWhere } from '@/features/content/fileOps'
import { normalizePath } from '@/vfs/types'

/** What the actions of one family of form-edited files say about themselves, in English. */
export type FileFamilySpec<T> = {
  /** The tab kind — ADS's file view id where it has one — and the domain of the family's actions. */
  kind: DocumentKind
  documents: FileDocuments<T>
  /** The format an edit has to pass before it is held: an edit a save would refuse is no edit. */
  schema: z.ZodType<T>
  extension: string
  /**
   * The folder its files sit under, for a family whose extension is not its own: a `.gltf` is a sky
   * under the skyboxes role's folder, and a model anywhere else.
   */
  within?: () => string
  /** `control map`, `animation graph`: how a refusal names one. */
  noun: string
  /**
   * Where a family shown one file at a time shows it — a Level Sequence, in its one tab, on the
   * Sequence editor's trail: the one an action given no path acts on (`current`), how an action brings
   * one into view (`show`), and what a refusal says when none is there (`none`). Absent: the tab in
   * front, and its tab.
   */
  shown?: { current(): string | null; show(path: string): void; none: string }
}

/** What the family's `save`, `undo` and `redo` say to an agent, and the file they take. */
type HistoryWords = {
  path: z.ZodType<string | undefined>
  save: string
  undo: string
  redo: string
  /**
   * The move asked of `path` taken in a history it shares — a sequence's ⌘Z with its scene's
   * (`jointHistory.ts`) —: what it did and in which history, or null when the file steps alone.
   */
  joint?: (move: 'undo' | 'redo', path: string) => { moved: boolean; history: string } | null
}

/** What the family's `get` says to an agent, and the file it takes. */
type GetWords = { path: z.ZodType<string | undefined>; description: string }

/**
 * The gestures every family edited as forms shares (`inputMap.*`, `material.*`, …): which file an
 * action means, the files of the project, and reading, saving, undoing and redoing one — the GUI
 * editor's `target` (`gui/actions`) for these families. Each family writes its own edits over
 * these, so every one keeps its own description for an agent.
 */
export function fileFamily<T>(spec: FileFamilySpec<T>) {
  const { kind, documents, schema, extension, within, noun, shown } = spec

  const isOurs = (path: string): boolean =>
    path.toLowerCase().endsWith(extension) && (!within || isUnder(path, within()))

  function pathOf(path: string | undefined): string {
    const chosen = path ? normalizePath(path) : shown ? shown.current() : frontPathOf(kind)
    if (!chosen)
      throw new Error(
        shown
          ? `${shown.none}: open one in it with files.open, or pass path to an action that takes one (${kind}.list shows them), or make one with ${kind}.create`
          : `No ${noun} tab is in front: pass path (${kind}.list shows them) or make one with ${kind}.create`,
      )
    if (!isOurs(chosen))
      throw new Error(
        `A ${noun} is a ${extension} file${within ? ` under ${within()}` : ''}: ${chosen}`,
      )
    return chosen
  }

  /**
   * Its tab opened (or brought forward), titled as ADS titles a file view (`fileTitleOf`) — or
   * shown where the family shows its file.
   */
  function open(path: string): void {
    if (shown) shown.show(path)
    else openDocument(kind, path)
  }

  /** The file an action acts on, read into the store; its tab opened when it should be seen. */
  async function target(path: string | undefined, show = true): Promise<string> {
    const chosen = pathOf(path)
    if (!documents.entryOf(chosen)) {
      const files = projectFs()
      const entry = await files.stat(chosen)
      // Another project opened meanwhile: what was looked at is the last one's file.
      requireOpenProject(files)
      if (entry?.kind !== 'file')
        throw new Error(`No ${noun} at ${chosen}. Make one with ${kind}.create.`)
      try {
        await documents.ensure(chosen)
      } catch (error) {
        // Another project opened during the read: said as that, never as a file to rewrite.
        throwIfProjectChanged(error)
        throw new Error(
          `${chosen} is not a valid ${noun} (${messageOf(error)}): replace it whole with ${kind}.set, or fix it with files.write`,
        )
      }
    }
    if (show) open(chosen)
    return chosen
  }

  /** The file as held, unsaved edits included; refused when it is not open. */
  function value(path: string): T {
    return documents.held(path).value
  }

  /**
   * What `<kind>.list` answers for each file of the family in the project, the trash left out:
   * its path, what `summary` says of it and whether a tab holds unsaved changes — or the problem a
   * file that cannot be read has.
   */
  async function list<S extends object>(summary: (value: T) => S) {
    const files = projectFs()
    const listed = await projectPathsWhere(files, isOurs)
    // Listed in the last project: what this one holds at those paths is not what was listed. The
    // files are asked for in one turn, before any other project can open.
    requireOpenProject(files)
    return Promise.all(
      listed.map(async path => {
        try {
          await target(path, false)
        } catch (error) {
          throwIfProjectChanged(error)
          return { path, problem: messageOf(error) }
        }
        return { path, ...summary(value(path)), dirty: documents.isDirty(documents.held(path)) }
      }),
    )
  }

  /**
   * Text typed into the JSON view and not read back yet, read back as its own step: an edit is made
   * beside that view, and landing first it would write over the text. A text that does not read
   * refuses the edit, and stays as typed: only a whole file takes its place.
   */
  function readBackTyped(path: string): void {
    if (documents.adopt(path)) return
    throw new Error(typedProblem(path))
  }

  /** What holds a file back while its JSON view has text that does not read. */
  const typedProblem = (path: string): string =>
    `The JSON view of ${path} holds text that does not read (${documents.held(path).reason}): fix it, or replace the file whole with ${kind}.set`

  /**
   * A move along the history stopped by that text says so: to an agent, `false` alone reads as
   * nothing left to move to.
   */
  const stoppedBy = (path: string): { problem?: string } =>
    documents.held(path).ahead ? { problem: typedProblem(path) } : {}

  /**
   * One undoable step of the file, its tab opened unless `show` is false; an edit that changes
   * nothing is no step. A step of the gesture it was asked in, whatever lands during the read.
   */
  async function edit(
    path: string | undefined,
    next: (held: T) => T,
    show = true,
  ): Promise<string> {
    const within = editContext()
    const at = await target(path, show)
    readBackTyped(at)
    within(() => documents.change(at, next(value(at))))
    return at
  }

  /**
   * Refused before it is held: an edit the file could not be saved with is no edit. What the format
   * leaves as it was stays the same object: its copy would make every part of the file look edited,
   * and a canvas draw all of it again for one value.
   */
  function checked(next: T): T {
    const read = schema.safeParse(next)
    if (!read.success) throw new Error(z.prettifyError(read.error))
    return sameValues(read.data, next) ? next : read.data
  }

  /**
   * The whole file replaced: one step when it was readable, written at once when it was not —
   * a file that did not parse has nothing to undo back to.
   */
  async function replace(path: string, whole: T): Promise<{ path: string; saved: boolean }> {
    const within = editContext()
    const chosen = pathOf(path)
    try {
      await target(chosen)
    } catch (error) {
      // Another project opened during the read: its file at that path is no one's to replace.
      throwIfProjectChanged(error)
      documents.hold(chosen, whole)
      const written = await documents.save(chosen)
      if (!written.ok) {
        // Held, it would read as a clean file with contents the disk never got.
        documents.forget(chosen)
        throw new Error(written.reason)
      }
      open(chosen)
      return { path: chosen, saved: true }
    }
    // A text that reads stays one undo away; one that does not is what this replaces, and the way
    // out for an agent, who has no tab to fix it in.
    documents.adopt(chosen)
    within(() => documents.change(chosen, whole))
    return { path: chosen, saved: false }
  }

  async function save(path: string | undefined): Promise<{ path: string; notice: string | null }> {
    const at = await target(path, false)
    const written = await documents.save(at)
    if (!written.ok) {
      const wayOut =
        documents.entryOf(at)?.trouble === 'invalid'
          ? `: fix it, or replace the file whole with ${kind}.set`
          : ''
      throw new Error(`${at} was not saved: ${written.reason}${wayOut}`)
    }
    return { path: at, notice: documents.entryOf(at)?.notice ?? null }
  }

  /** What `get` answers: the file as held, unsaved edits included. */
  function held(path: string) {
    const entry = documents.held(path)
    return {
      path,
      dirty: documents.isDirty(entry),
      // Typed into the JSON view and not read back yet: what a save would try to write.
      ...(entry.ahead ? { pendingText: entry.source } : {}),
      problem: entry.reason ?? entry.notice,
    }
  }

  // Composed from the kind, so `dynamic-keys.i18n.test.ts` is the guard that checks them.
  const titleOf = (step: 'get' | 'save' | 'undo' | 'redo') => `actions.${kind}.${step}`

  /** `save`, `undo` and `redo`: what ⌘S, ⌘Z and ⇧⌘Z run in the family's tab. */
  function historyActions(words: HistoryWords): ActionDef[] {
    const input = z.object({ path: words.path })
    return [
      defineAction({
        name: `${kind}.save`,
        title: titleOf('save'),
        description: words.save,
        input,
        risk: 'files',
        unavailable: noProject,
        run: async ({ path }) => save(path),
      }),
      defineAction({
        name: `${kind}.undo`,
        title: titleOf('undo'),
        description: words.undo,
        input,
        risk: 'edit',
        unavailable: noProject,
        run: async ({ path }) => {
          const at = await target(path)
          const joint = words.joint?.('undo', at)
          if (joint) return { undone: joint.moved, history: joint.history, ...stoppedBy(at) }
          return { undone: documents.undo(at), ...stoppedBy(at) }
        },
      }),
      defineAction({
        name: `${kind}.redo`,
        title: titleOf('redo'),
        description: words.redo,
        input,
        risk: 'edit',
        unavailable: noProject,
        run: async ({ path }) => {
          const at = await target(path)
          const joint = words.joint?.('redo', at)
          if (joint) return { redone: joint.moved, history: joint.history, ...stoppedBy(at) }
          return { redone: documents.redo(at), ...stoppedBy(at) }
        },
      }),
    ]
  }

  /** `get`: the file as held, read without bringing its tab forward, as `answer` says it. */
  function getAction(words: GetWords, answer: (path: string) => unknown): ActionDef {
    return defineAction({
      name: `${kind}.get`,
      title: titleOf('get'),
      description: words.description,
      input: z.object({ path: words.path }),
      risk: 'read',
      unavailable: noProject,
      run: async ({ path }) => answer(await target(path, false)),
    })
  }

  return {
    target,
    list,
    edit,
    replace,
    save,
    held,
    value,
    checked,
    open,
    getAction,
    historyActions,
  }
}

/**
 * What a family's `create` takes beside its starting point: the file's name (`example` shows one),
 * its folder (`folderField`) and whether its tab opens.
 */
export function createFields(example: string, role: FolderRole) {
  return {
    name: z
      .string()
      .min(1)
      .optional()
      .describe(`File name without extension, e.g. "${example}". ${UNNAMED}`),
    folder: folderField(role),
    open: z.boolean().default(true),
  }
}
