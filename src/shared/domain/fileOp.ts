/**
 * What a batch of file gestures did, and what it would not do.
 *
 * AI Desktop Studio's `shared/domain/fileOp.ts`, less `touchesDocuments`, which reads ADS's
 * `fileRole` table the editor does not have. In `shared/` there because the answer crosses the
 * bridge whole; here because every layer that moves a file says it the same way — the journal,
 * the stored paths that follow, the actions, the ported pickers.
 */

/** One file that moved: where it was, where it now is. Both relative to the project folder. */
export type PathChange = {
  /** `''` for a file that CAME — a folder created, a copy laid down. */
  from: string
  /**
   * `''` for a file that WENT. The editor's trash is a folder of the project (`.trash/`), so a
   * trashed file names where it went, and is followed by nothing that stores its path.
   */
  to: string
}

/**
 * Why one member of a batch did not happen.
 *
 * `private` is what the studio holds for itself. It says nothing about the user's rights and
 * everything about what still reads a path.
 */
type RefusalReason = 'exists' | 'into-itself' | 'missing' | 'private'

export type Refusal = { path: string; reason: RefusalReason }

/**
 * What a batch actually did. **A partial result is the ordinary one**: two hundred and
 * ninety-eight rushes moved and two names already taken is what a file browser answers, where a
 * throw would have undone the lot over them.
 *
 * `batch` names it, so the window that asked can tell its own echo from another window's, and
 * so the undo stack has something to pop by.
 */
export type FileOutcome = {
  done: readonly PathChange[]
  refused: readonly Refusal[]
  batch: string
}
