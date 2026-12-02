import type { PathChange } from '@shared/domain/fileOp'
import { DOCUMENT_KIND_SPECS, documentFileOf, heldPaths } from '@/features/document/documentKinds'
import { isAtOrUnder } from '@shared/domain/folder'
import { isInTrash } from '@/features/content/fileOps'
import { storedPathCodec, type Follow } from '@/project/storedPaths'
import {
  DOCUMENT_KINDS,
  documentId,
  documentIdParts,
  dropFromSequenceEditor,
  moveDocumentTab,
  openDocumentIds,
  type DocumentKind,
} from '../documents'
import { followRecentDocuments } from '../recentDocuments'
import { dropTab } from './closeTab'

/**
 * ADS names a document by its id and writes it wherever its file now sits, so an open document
 * follows a rename or a move with its edits and its history; here a document is held by its path,
 * so what each kind holds (`documentKinds.ts`) changes path with the file, and its tab with it.
 * The open scene follows its file in `followMoves`, and its tab follows the scene.
 */

/**
 * Whether the document of `kind` at `path` goes where `from` goes: the file it is held in
 * (`documentFileOf`: itself, or the model that carries an image) is `from` or lies in it.
 */
const goesWith = (kind: DocumentKind, path: string, from: string): boolean =>
  isAtOrUnder(documentFileOf(kind, path), from)

/** A change that took a file to the trash. */
const toTrash = ({ from, to }: PathChange): boolean => !!to && isInTrash(to) && !isInTrash(from)

/**
 * The tabs of what went to the trash go with it, their edits too: a tab over a file that is gone
 * shows nothing. The author's choice, where ADS keeps the tab. A restore does not bring them back.
 */
function dropTabsOfTrashed(changes: readonly PathChange[]): void {
  const trashed = changes.filter(toTrash)
  // Sequences are kept with no tab — on the Sequence editor's trail, or edited by path, unseen: they go as
  // a tab would, edits and all, before the tab of the one shown is looked at. Saved on leaving,
  // their work would write the trashed file back.
  const gone = (path: string) => trashed.some(({ from }) => goesWith('levelSequence', path, from))
  const sequences = DOCUMENT_KIND_SPECS.levelSequence
  for (const path of (sequences.held?.() ?? []).filter(gone)) sequences.discard?.(path)
  dropFromSequenceEditor(gone)
  for (const id of openDocumentIds()) {
    const parts = documentIdParts(id)
    const path = parts?.path
    if (parts && path && trashed.some(({ from }) => goesWith(parts.kind, path, from))) dropTab(id)
  }
}

/** Where `path` is after `changes`, or `null` when it stays: nothing follows a file to the trash. */
function landing(kind: DocumentKind, path: string, changes: readonly PathChange[]): string | null {
  const carried = changes
    .filter(
      ({ from, to }) => to && goesWith(kind, path, from) && (!isInTrash(to) || isInTrash(from)),
    )
    .sort((one, other) => other.from.length - one.from.length)[0]
  return carried ? `${carried.to}${path.slice(carried.from.length)}` : null
}

/**
 * The project's recent documents follow their files as the open ones do; what went to the trash,
 * or went for good, leaves the list.
 */
function followRecent(changes: readonly PathChange[]): void {
  const went = changes.filter(change => change.from && (!change.to || toTrash(change)))
  followRecentDocuments(({ kind, path }) =>
    went.some(({ from }) => goesWith(kind, path, from))
      ? null
      : (landing(kind, path, changes) ?? path),
  )
}

/** The paths a document of `kind` stands at: one it holds, or one its tab is open on. */
function placesOf(kind: DocumentKind): Set<string> {
  const tabs = openDocumentIds().flatMap(id => {
    const parts = documentIdParts(id)
    return parts?.kind === kind && parts.path ? [parts.path] : []
  })
  return new Set([...(DOCUMENT_KIND_SPECS[kind].held?.() ?? []), ...tabs])
}

/**
 * A document follows its file from `from` to `to`: what it holds, edits and history, then its tab.
 * Not onto a place already taken — a tab open there, a document held there —, which keeps both
 * where they are; false then.
 */
export function followDocument(kind: DocumentKind, from: string, to: string): boolean {
  if (placesOf(kind).has(to)) return false
  // What it holds first: the tab laid down at `to` reads it there, rather than the file.
  DOCUMENT_KIND_SPECS[kind].move?.(from, to)
  moveDocumentTab(documentId(kind, from), to)
  return true
}

/**
 * After a batch of moves, every document the editor holds follows its file as the open scene
 * does (`followDocument`), and the paths it stores follow as its file's did on disk (`written`:
 * the files the move rewrote). The places taken are read before any moves: a document never
 * lands where another stood when the batch began.
 */
export function followOpenDocuments(
  changes: readonly PathChange[],
  follow: Follow | null,
  written: readonly string[],
): void {
  dropTabsOfTrashed(changes)
  const moves = DOCUMENT_KINDS.flatMap(kind => {
    const taken = placesOf(kind)
    return [...taken].flatMap(from => {
      const to = landing(kind, from, changes)
      return to && !taken.has(to) ? [{ kind, from, to }] : []
    })
  })
  for (const { kind, from, to } of moves) followDocument(kind, from, to)
  followRecent(changes)
  if (!follow) return
  // Held again: the moves above changed the paths.
  for (const { path, spec } of heldPaths()) {
    // The format's own codec, the one its file was just rewritten with: the two agree.
    const codec = storedPathCodec(path)
    if (codec)
      spec.rewrite?.(path, value => codec.followHeld(value, follow), written.includes(path))
  }
}
