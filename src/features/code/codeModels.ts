import type { editor } from 'monaco-editor'
import { listeners } from '@/helpers/listeners'
import { projectFs } from '@/stores/project'
import { extname } from '@/vfs/types'
import type { Monaco } from './monacoSetup'

/**
 * One Monaco model per file, outliving its tab's editor: a tab hidden or remounted keeps its
 * unsaved text and its undo history. A model is let go when its last holder leaves it clean.
 */
export type HeldModel = {
  model: editor.ITextModel
  /** The model's version when it last matched the file: dirty is "it moved". */
  saved: number
  holders: number
}

const LANGUAGES: Record<string, string> = {
  '.ts': 'typescript',
  '.js': 'javascript',
  '.json': 'json',
  '.md': 'markdown',
  '.css': 'css',
  '.html': 'html',
  '.txt': 'plaintext',
}

export const languageOf = (path: string) => LANGUAGES[extname(path)] ?? 'plaintext'

const MODELS = new Map<string, HeldModel>()

const changed = listeners()

/**
 * Calls `listener` whenever a held script's text or what its file holds moves — an edit, a save,
 * a move —, its tab drawn or not: what the tab's mark follows (`codeFileIsDirty`).
 */
export const onCodeModelsChange = changed.on

/** The Monaco the models were made with, once the first one is: what a moved file's is made by. */
let loaded: Monaco | null = null

function createModel(monaco: Monaco, path: string, text: string): editor.ITextModel {
  const uri = monaco.Uri.parse(`file:///${path.split('/').map(encodeURIComponent).join('/')}`)
  // A model left behind by a hot reload still owns the URI, and creating another throws.
  monaco.editor.getModel(uri)?.dispose()
  const model = monaco.editor.createModel(text, languageOf(path), uri)
  // Disposed with the model.
  model.onDidChangeContent(() => changed.emit())
  return model
}

export function holdModel(monaco: Monaco, path: string, text: string): HeldModel {
  loaded = monaco
  let held = MODELS.get(path)
  if (!held) {
    const model = createModel(monaco, path, text)
    held = { model, saved: model.getAlternativeVersionId(), holders: 0 }
    MODELS.set(path, held)
  }
  held.holders += 1
  return held
}

/** The files a model is held for, its tab open or its edits kept after it closed. */
export const heldCodePaths = (): string[] => [...MODELS.keys()]

/** The text held for `path`, unsaved edits included; undefined when no model holds it. */
export const heldCodeText = (path: string): string | undefined => MODELS.get(path)?.model.getValue()

/**
 * The file moved: unsaved text goes with it to `to`, still unsaved. A model keeps the URI it was
 * made with — the one the Problems panel names it by — so the text is carried into one made for
 * the new path; Monaco has no way to carry its undo stack across. A clean model is let go with its
 * old tab, and the new one reads the file where it now is.
 */
export function moveCodeModel(from: string, to: string): void {
  const held = MODELS.get(from)
  if (!held || !isDirty(held) || MODELS.has(to) || !loaded) return
  const model = createModel(loaded, to, held.model.getValue())
  // No version of the new model ever matched the file: it is unsaved from the start.
  MODELS.set(to, { model, saved: -1, holders: 0 })
  MODELS.delete(from)
  held.model.dispose()
  changed.emit()
}

/**
 * The text rewritten from outside — the paths a script quotes, after a move rewrote its file's:
 * one edit Monaco can undo, still saved when it was and `written` says its file took the same
 * rewrite.
 */
export function rewriteCodeModel(
  path: string,
  rewrite: (text: string) => string,
  written: boolean,
): void {
  const held = MODELS.get(path)
  if (!held) return
  const text = rewrite(held.model.getValue())
  if (text === held.model.getValue()) return
  if (!isDirty(held) && written) return replaceText(held, text)
  const { model } = held
  model.pushEditOperations(null, [{ range: model.getFullModelRange(), text }], () => null)
}

export function releaseModel(path: string): void {
  const held = MODELS.get(path)
  if (!held) return
  held.holders -= 1
  if (held.holders > 0 || isDirty(held)) return
  held.model.dispose()
  MODELS.delete(path)
}

export const isDirty = (held: HeldModel) => held.model.getAlternativeVersionId() !== held.saved

/** Whether the script at `path` holds text its file does not. */
export function codeFileIsDirty(path: string): boolean {
  const held = MODELS.get(path)
  return held !== undefined && isDirty(held)
}

/**
 * Writes the file's text where its model stands — ⌘S in its tab, and Save when the tab closes.
 * Read off the model rather than the editor: a tab hidden behind another still holds its edits.
 * Throws, so the caller says where it failed.
 */
export async function saveCodeFile(path: string): Promise<void> {
  const held = MODELS.get(path)
  if (!held) return
  const version = held.model.getAlternativeVersionId()
  await projectFs().write(path, held.model.getValue())
  held.saved = version
  // Saved from anywhere — ⌘S, File › Save, an export's Save all —, its tab says so.
  changed.emit()
}

/** Don't save: the edits go with the model, and the file is read again on its next opening. */
export function discardCodeFile(path: string): void {
  const held = MODELS.get(path)
  if (!held) return
  held.saved = held.model.getAlternativeVersionId()
  changed.emit()
  // Disposed once its last editor lets go of it, which `releaseModel` now allows: it is clean.
  if (held.holders > 0) return
  held.model.dispose()
  MODELS.delete(path)
}

/** Puts the file's text in the model as an edit, so undo still reaches what was there. */
export function replaceText(held: HeldModel, text: string): void {
  const { model } = held
  if (model.getValue() !== text)
    model.pushEditOperations(null, [{ range: model.getFullModelRange(), text }], () => null)
  held.saved = model.getAlternativeVersionId()
  changed.emit()
}
