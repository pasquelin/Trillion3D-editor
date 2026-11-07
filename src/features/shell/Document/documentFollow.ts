import type { PathChange } from '@shared/domain/fileOp'
import { DOCUMENT_KIND_SPECS, heldPaths } from '@/features/document/documentKinds'
import { isInside, isInTrash } from '@/features/content/fileOps'
import { storedPathCodec, type Follow } from '@/project/storedPaths'
import {
  DOCUMENT_KINDS,
  documentId,
  documentIdParts,
  moveDocumentTab,
  openDocumentIds,
} from '../documents'
import { dropTab } from './closeTab'

/**
 * ADS names a document by its id and writes it wherever its file now sits, so an open document
 * follows a rename or a move with its edits and its history; here a document is held by its path,
 * so what each kind holds (`documentKinds.ts`) changes path with the file, and its tab with it.
 * The open scene follows its file in `followMoves`, and its tab follows the scene.
 */

/**
 * The tabs of what went to the trash go with it, their edits too: a tab over a file that is gone
 * shows nothing. The author's choice, where ADS keeps the tab. A restore does not bring them back.
 */
function dropTabsOfTrashed(changes: readonly PathChange[]): void {
  const trashed = changes.filter(({ from, to }) => to && isInTrash(to) && !isInTrash(from))
  for (const id of openDocumentIds()) {
    const path = documentIdParts(id)?.path
    if (path && trashed.some(({ from }) => isInside(path, from))) dropTab(id)
  }
}

/** Where `path` is after `changes`, or `null` when it stays: nothing follows a file to the trash. */
function landing(path: string, changes: readonly PathChange[]): string | null {
  const carried = changes
    .filter(({ from, to }) => to && isInside(path, from) && (!isInTrash(to) || isInTrash(from)))
    .sort((one, other) => other.from.length - one.from.length)[0]
  return carried ? `${carried.to}${path.slice(carried.from.length)}` : null
}

/**
 * After a batch of moves, every document the editor holds follows its file as the open scene
 * does: what it holds, edits and history, goes to the new path, its tab with it, and the paths it
 * stores follow as its file's did on disk (`written`: the files the move rewrote). A place already
 * taken — a tab open there, a document held there — keeps both where they are.
 */
export function followOpenDocuments(
  changes: readonly PathChange[],
  follow: Follow | null,
  written: readonly string[],
): void {
  dropTabsOfTrashed(changes)
  const tabs = openDocumentIds().flatMap(id => {
    const parts = documentIdParts(id)
    return parts?.path ? [{ kind: parts.kind, path: parts.path }] : []
  })
  const held = heldPaths()
  const moves = DOCUMENT_KINDS.flatMap(kind => {
    const taken = new Set([...held, ...tabs].filter(one => one.kind === kind).map(one => one.path))
    return [...taken].flatMap(from => {
      const to = landing(from, changes)
      return to && !taken.has(to) ? [{ kind, from, to }] : []
    })
  })
  for (const { kind, from, to } of moves) {
    // What it holds first: the tab laid down at `to` reads it there, rather than the file.
    DOCUMENT_KIND_SPECS[kind].move?.(from, to)
    moveDocumentTab(documentId(kind, from), to)
  }
  if (!follow) return
  // Held again: the moves above changed the paths.
  for (const { path, spec } of heldPaths()) {
    // The format's own codec, the one its file was just rewritten with: the two agree.
    const codec = storedPathCodec(path)
    if (codec)
      spec.rewrite?.(path, value => codec.followHeld(value, follow), written.includes(path))
  }
}
