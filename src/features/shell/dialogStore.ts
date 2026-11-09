import { z } from 'zod'
import { create } from 'zustand'
import type { SettingsSectionId } from '@/features/settings/sections'
import type { CreatableKind, NewDocumentAsk } from '@/features/document/creatable'
import type { LibraryEntry } from '@/features/library/libraryCatalog'
import type { Margins } from '@/features/image/aiEdits'

/**
 * The editor's windows and modal questions, held in one store so any code (a menu command, an
 * action) can ask and await the answer. `Dialogs.tsx` draws the whole stack, oldest first: a
 * question asked over the settings window leaves the window, its section and its search in place.
 */
export type DialogRequest = { id: number } & (
  | {
      kind: 'text'
      title: string
      label: string
      initial: string
      confirm: string
      resolve: (value: string | null) => void
    }
  | {
      kind: 'confirm'
      title: string
      message: string
      confirm: string
      danger: boolean
      resolve: (value: boolean) => void
    }
  | {
      kind: 'choice'
      title: string
      message: string
      /** What Save and Don't save say, where the question is not about one document's close. */
      labels?: ChoiceLabels
      resolve: (value: CloseChoice) => void
    }
  | { kind: 'projects'; resolve: () => void }
  | { kind: 'newDocument'; ask: NewDocumentAsk; resolve: () => void }
  /** Every starting point of one kind: what « Voir plus » opens, answering the one chosen. */
  | {
      kind: 'library'
      of: CreatableKind
      value: string
      resolve: (entry: LibraryEntry | null) => void
    }
  | { kind: 'about'; resolve: () => void }
  | { kind: 'licences'; resolve: () => void }
  /** ADS's file information window, on one project path. */
  | { kind: 'fileInfo'; path: string; resolve: () => void }
  | { kind: 'bulkRename'; paths: readonly string[]; resolve: () => void }
  /** A project zip brought in while a project is open: a project of its own, or into this one. */
  | { kind: 'zipImport'; name: string; resolve: (into: ZipInto | null) => void }
  /** How far each side of a picture grows before a model paints the border (Image › AI › Extend). */
  | { kind: 'aiExtend'; path: string; resolve: (margins: Margins | null) => void }
  /** The motions of one compiled model, by its manifest. */
  | { kind: 'characterAnimation'; path: string; resolve: () => void }
  /** `asked` counts the requests: asked again while open, the window moves to `section`. */
  | { kind: 'settings'; section?: SettingsSectionId; asked: number; resolve: () => void }
)

/** Where a project zip goes: a new project of its own, or the open one. */
export const ZipInto = z.enum(['new', 'open'])
export type ZipInto = z.infer<typeof ZipInto>

/** What to do with a document that has unsaved work — ADS's `CloseChoice`. */
export type CloseChoice = 'save' | 'discard' | 'cancel'

type ChoiceLabels = { save: string; discard: string }

/** A request as a caller writes it: the store numbers it. Distributed, so each kind keeps its own fields. */
type Unnumbered<R> = R extends DialogRequest ? Omit<R, 'id'> : never
type Asked = Unnumbered<DialogRequest>

type DialogState = { stack: DialogRequest[] }

export const useDialogStore = create<DialogState>(() => ({ stack: [] }))

let nextId = 1

function push(request: Asked) {
  const numbered: DialogRequest = { ...request, id: nextId++ }
  useDialogStore.setState(state => ({ stack: [...state.stack, numbered] }))
}

/** Takes the window off the stack and hands its caller the answer: the one way a request ends. */
export function settle<Answer extends unknown[]>(
  request: { id: number; resolve: (...answer: Answer) => void },
  ...answer: Answer
): void {
  useDialogStore.setState(state => ({ stack: state.stack.filter(item => item.id !== request.id) }))
  request.resolve(...answer)
}

export function askText(
  title: string,
  label: string,
  initial = '',
  confirm = '',
): Promise<string | null> {
  return new Promise(resolve => push({ kind: 'text', title, label, initial, confirm, resolve }))
}

export function askConfirm(
  title: string,
  message: string,
  confirm = '',
  danger = false,
): Promise<boolean> {
  return new Promise(resolve => push({ kind: 'confirm', title, message, confirm, danger, resolve }))
}

/**
 * Save, Don't save or Cancel — ADS's `askCloseChoice`. Cancel is also what a dismissed question
 * gives back: closing is the one gesture that throws work away, so Escape is never consent.
 */
export function askCloseChoice(
  title: string,
  message: string,
  labels?: ChoiceLabels,
): Promise<CloseChoice> {
  return new Promise(resolve => push({ kind: 'choice', title, message, labels, resolve }))
}

/** Where the project zip `name` goes, asked of the person; null when they let it be. */
export function askZipImport(name: string): Promise<ZipInto | null> {
  return new Promise(resolve => push({ kind: 'zipImport', name, resolve }))
}

/**
 * The « Nouveau document » window, on what it was asked. Asked again while open, it is opened
 * afresh on the new question rather than twice: one window makes things, as in ADS.
 */
export function showNewDocument(ask: NewDocumentAsk): Promise<void> {
  const open = useDialogStore.getState().stack.find(item => item.kind === 'newDocument')
  if (open?.kind === 'newDocument') settle(open)
  return new Promise(resolve => push({ kind: 'newDocument', ask, resolve }))
}

/** The library of one kind, over the window that asked: the starting point chosen, or `null`. */
export function showLibrary(of: CreatableKind, value: string): Promise<LibraryEntry | null> {
  return new Promise(resolve => push({ kind: 'library', of, value, resolve }))
}

/** The projects window, once: asked again from the header or the File menu, it stays as it is. */
export function showProjectBrowser(): Promise<void> {
  if (useDialogStore.getState().stack.some(item => item.kind === 'projects'))
    return Promise.resolve()
  return new Promise(resolve => push({ kind: 'projects', resolve }))
}

/**
 * The Animation window of a model; `ended` runs however it goes. One at a time, as it borrows the
 * model's canvas: asked for the same model it stays, for another it opens afresh on that one.
 */
export function showCharacterAnimation(path: string, ended: () => void): void {
  const open = useDialogStore.getState().stack.find(item => item.kind === 'characterAnimation')
  if (open?.kind === 'characterAnimation') {
    if (open.path === path) return
    settle(open)
  }
  push({ kind: 'characterAnimation', path, resolve: ended })
}

/** Ends the Animation window, if it stands on this model: its tab went. */
export function closeCharacterAnimation(path: string): void {
  const open = useDialogStore.getState().stack.find(item => item.kind === 'characterAnimation')
  if (open?.kind === 'characterAnimation' && open.path === path) settle(open)
}

export function showInfo(kind: 'about' | 'licences'): Promise<void> {
  return new Promise(resolve => push({ kind, resolve }))
}

/**
 * ADS's file information window: one per file, as there — comparing two files means having both
 * open — and the same file asked again leaves the one already open.
 */
export function showFileInfo(path: string): Promise<void> {
  const open = useDialogStore
    .getState()
    .stack.some(item => item.kind === 'fileInfo' && item.path === path)
  if (open) return Promise.resolve()
  return new Promise(resolve => push({ kind: 'fileInfo', path, resolve }))
}

/** Extend's margins for the picture at `path`, asked of the person; null when they let it be. */
export function askExtendMargins(path: string): Promise<Margins | null> {
  return new Promise(resolve => push({ kind: 'aiExtend', path, resolve }))
}

/** The bulk rename window, on the entries picked: its preview, then `files.rename`. */
export function showBulkRename(paths: readonly string[]): Promise<void> {
  return new Promise(resolve => push({ kind: 'bulkRename', paths, resolve }))
}

let asked = 0

/**
 * The settings window, open on one of its sections. Already open, it is told to move rather than
 * opened twice — as AI Desktop Studio's `openSettingsWindow` does, which would otherwise throw
 * away a half-typed value; the promise then settles with the window already there.
 */
export function showSettings(section?: SettingsSectionId): Promise<void> {
  asked += 1
  const open = useDialogStore.getState().stack.find(item => item.kind === 'settings')
  if (open) {
    useDialogStore.setState(state => ({
      stack: state.stack.map(item =>
        item.id === open.id && item.kind === 'settings' ? { ...item, section, asked } : item,
      ),
    }))
    return Promise.resolve()
  }
  return new Promise(resolve => push({ kind: 'settings', section, asked, resolve }))
}
