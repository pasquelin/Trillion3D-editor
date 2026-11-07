import type { AddPanelOptions, DockviewApi, DockviewPanelRenderer } from 'dockview-react'
import { create } from 'zustand'
import { fileViewOf, type FileViewId } from '@shared/domain/fileView'
import { splitName } from '@/features/content/fileOps'
import { documentFace } from '@/features/content/kindStyle'
import { assetKindOf } from '@/model/project'
import { documentIsMarkedModified, forgetModified, noteModified } from '@/stores/documentModified'
import { basename } from '@/vfs/types'

/**
 * The documents open in the centre, as Dockview tabs: the level viewport, and one tab per file
 * opened from the Content Browser (a script in the code editor, a picture in a viewer).
 *
 * Document kinds and the component each opens (`DocumentArea.tsx`):
 * - `level`: the level viewport; one tab, id `level`.
 * - `code`: any text file in the code editor, id `code:<path>`.
 * - `image`: a picture viewer, or a player for a film, id `image:<path>`.
 * - `gui`: a game interface in the GUI editor, id `gui:<path>`.
 * - `inputMap`, `animationGraph`: ADS's two file views — a control map (`.input.json`) and an
 *   animation graph (`.anim.json`) edited as forms, ids `inputMap:<path>`, `animationGraph:<path>`.
 * - `levelSequence`: a Level Sequence (`.otio`) in the Sequencer, id `levelSequence:<path>`, docked
 *   under the level's viewport, so the preview is seen while it is worked.
 * - `material`: a material or a material instance (`.mtlx`) in the material editor, id
 *   `material:<path>`.
 * - `particleSystem`: a particle system (`.particles.json`) in its editor, id
 *   `particleSystem:<path>`.
 * - `dataTable`: a data table (`.table.json`) in its editor, id `dataTable:<path>`.
 * - `skybox`: a sky (`.gltf` in the skyboxes role's folder) in ADS's sky space, id `skybox:<path>`.
 * - `audio`: a sound file (`.wav`, `.mp3`, `.ogg`…) in ADS's take editor, id `audio:<path>`.
 * - `character`: a compiled model in ADS's character tab, its motions looked at and retargeted
 *   onto it, id `character:<manifest path>`.
 */
export type DocumentKind =
  | 'level'
  | 'code'
  | 'image'
  | 'gui'
  | FileViewId
  | 'levelSequence'
  | 'material'
  | 'particleSystem'
  | 'dataTable'
  | 'skybox'
  | 'audio'
  | 'character'
  | 'model'

export type DocumentParams = { path: string }

export const DOCUMENT_KINDS: readonly DocumentKind[] = [
  'level',
  'code',
  'image',
  'gui',
  'inputMap',
  'animationGraph',
  'levelSequence',
  'material',
  'particleSystem',
  'dataTable',
  'skybox',
  'audio',
  'character',
  'model',
]

const isDocumentKind = (value: string): value is DocumentKind =>
  DOCUMENT_KINDS.some(kind => kind === value)

let api: DockviewApi | null = null
const waiting: (() => void)[] = []

/** The tab in front of the centre, by its id: what the Outliner and Details answer for. */
export const useFrontDocument = create<{ id: string | null }>(() => ({ id: null }))

const tellFront = (): void => {
  useFrontDocument.setState({ id: api?.activePanel?.id ?? null })
}

/** The document whose tab is under an event. The panels' own tabs are not this file's. */
function documentTabAt(event: Event): string | null {
  if (!(event.target instanceof Element)) return null
  const held = event.target.closest('.dv-tab')?.querySelector<HTMLElement>('[data-document-tab]')
  return held?.dataset.documentTab ?? null
}

/**
 * How long after a click on a tab a second one still makes a double-click, which renames it. What
 * moves the tab (`panels.ts`) waits this long, or that second click lands on what took its place.
 * Under the platform's own window (`useDeferredPress`), on purpose: every change of tab pays this
 * wait, and a double-click slower than this is rare.
 */
const SECOND_CLICK_MS = 300

let clickingTab = false

/**
 * The tab in front, as what stands around the documents answers for it: the panels offered, their
 * widths, the arrangement. One signal, so they move together, and after a click on a tab they wait
 * for the second click. The Outliner and Details read `useFrontDocument`, which never waits.
 */
export const useArrangedDocument = create<{ id: string | null }>(() => ({ id: null }))

let arranging: ReturnType<typeof setTimeout> | undefined

useFrontDocument.subscribe(({ id }) => {
  clearTimeout(arranging)
  if (!clickingTab) return useArrangedDocument.setState({ id })
  arranging = setTimeout(
    () => useArrangedDocument.setState({ id: useFrontDocument.getState().id }),
    SECOND_CLICK_MS,
  )
})

let hearingTabs = false

/**
 * Dockview brings a tab forward on the press: the document changed, and the panels beside it
 * (`panels.ts`), under a drag only starting. It leaves alone a press already cancelled, so a
 * document's tab comes forward at the end of its click. A drag makes no click, and Dockview brings
 * forward the tab it drops.
 */
function bringTabsForwardOnClick(): void {
  // No page, no click: the actions run under Node in the suites.
  if (hearingTabs || typeof window === 'undefined') return
  hearingTabs = true
  // On the way down, for Dockview to read it as cancelled. Only read so: a press the browser sees
  // cancelled starts no drag. Shift floats the tab: that one is Dockview's.
  window.addEventListener(
    'pointerdown',
    event => {
      if (event.button === 0 && !event.shiftKey && documentTabAt(event))
        Object.defineProperty(event, 'defaultPrevented', { value: true })
    },
    true,
  )
  // On the way up: the tab's cross stops its own click before it gets here.
  window.addEventListener('click', event => {
    const id = documentTabAt(event)
    if (!id) return
    clickingTab = true
    showDocumentTab(id)
    clickingTab = false
  })
}

export function setDocumentsApi(next: DockviewApi | null): void {
  api = next
  if (!next) return
  bringTabsForwardOnClick()
  tellFront()
  next.onDidActivePanelChange(tellFront)
  // Every way a tab goes — its cross, its file moved under a new id, a project left — forgets its
  // mark: a tab reopened later starts clean, as its document does.
  next.onDidRemovePanel(panel => forgetModified(panel.id))
  for (const run of waiting.splice(0)) run()
}

const whenReady = (run: () => void) => (api ? run() : waiting.push(run))

export function documentId(kind: DocumentKind, path: string): string {
  return kind === 'level' ? 'level' : `${kind}:${path}`
}

/**
 * `documentId` read backwards: the kind a tab's id names and the path it carries —
 * `gui:GUI/HUD.ui.json`. The level's id carries none: its path is the tab's param (`documentOf`).
 */
export function documentIdParts(
  id: string | null,
): { kind: DocumentKind; path: string | null } | null {
  if (!id) return null
  if (id === 'level') return { kind: 'level', path: null }
  const at = id.indexOf(':')
  const kind = id.slice(0, at)
  return at > 0 && isDocumentKind(kind) ? { kind, path: id.slice(at + 1) } : null
}

const pathOfKind = (id: string | null, kind: DocumentKind): string | null => {
  const front = documentIdParts(id)
  return front?.kind === kind ? front.path : null
}

/** The file of the `kind` tab in front of the centre, by its path; null for any other tab. */
export const frontPathOf = (kind: DocumentKind): string | null =>
  pathOfKind(useFrontDocument.getState().id, kind)

/** `frontPathOf`, read again whenever the front tab changes. */
export const useFrontPath = (kind: DocumentKind): string | null =>
  useFrontDocument(state => pathOfKind(state.id, kind))

/** What a tab holds, read off the tab itself: its kind is its id's prefix, its path a param. */
export function documentOf(id: string): { kind: DocumentKind; path: string } | null {
  const kind = documentIdParts(id)?.kind
  const path: unknown = api?.getPanel(id)?.params?.path
  return kind && typeof path === 'string' ? { kind, path } : null
}

/**
 * A file's name on its tab, as the Content Browser writes it: a document (a level, a script, an
 * interface) by its title — the glyph in front says the kind —, any other file by its whole name.
 * A file view keeps its kind, as ADS titles one: `character.input` beside `character.anim`.
 */
export function fileTitleOf(path: string): string {
  const view = fileViewOf(path)
  if (view) return view.title
  const name = basename(path)
  return documentFace(assetKindOf(path)) ? splitName(name)[0] : name
}

/** What a document's tab is made of, wherever it lands. */
const tabOf = (kind: DocumentKind, path: string, title = fileTitleOf(path)) => ({
  id: documentId(kind, path),
  component: kind,
  title,
  params: { path } satisfies DocumentParams,
  renderer: rendererOf(kind),
})

/** Opens (or brings forward) a document tab, in the group in front. */
export function openDocument(kind: DocumentKind, path: string, title = fileTitleOf(path)): void {
  whenReady(() => {
    if (!api) return
    // A sequence previews in the level's viewport: the level comes to the front of its group
    // first, so the sequence is seen under the view it drives, not under a tab in front of it.
    if (kind === 'levelSequence') showDocumentTab('level')
    const open = api.getPanel(documentId(kind, path))
    if (open) {
      open.api.setActive()
      if (kind === 'level') open.api.updateParameters({ path })
      if (title && open.title !== title) open.api.setTitle(title)
      return
    }
    // No `position`: Dockview opens a panel in the active group, which is what ADS relies on. A
    // reference to the level's tab would throw with no level open, or its tab closed.
    api.addPanel({
      ...tabOf(kind, path, title),
      ...(kind === 'levelSequence' ? sequencerPlace(api) : {}),
    })
  })
}

/**
 * Lays a tab down behind the one in front, where a file view stays undrawn until it is shown: a
 * visit's remembered tabs are not each loaded on the way to the one that was in front.
 */
export function openDocumentBehind(kind: DocumentKind, path: string): void {
  whenReady(() => {
    if (!api || api.getPanel(documentId(kind, path))) return
    api.addPanel({
      ...tabOf(kind, path),
      inactive: true,
      ...(kind === 'levelSequence' ? sequencerPlace(api) : {}),
    })
  })
}

/**
 * Where a sequence opens: beside another sequence, else in a group of its own under the level's
 * viewport — the Sequencer tab, docked below the view it previews. Wherever Dockview puts
 * it when there is no level tab.
 */
function sequencerPlace(dock: DockviewApi): Partial<AddPanelOptions> {
  const sibling = dock.panels.find(panel => documentIdParts(panel.id)?.kind === 'levelSequence')
  if (sibling) return { position: { referencePanel: sibling } }
  const level = dock.getPanel('level')
  return level
    ? { position: { referencePanel: level, direction: 'below' }, initialHeight: 240 }
    : {}
}

/** The viewport keeps its canvas while another tab is in front: the engine's world lives on. */
const rendererOf = (kind: DocumentKind): DockviewPanelRenderer =>
  kind === 'level' ? 'always' : 'onlyWhenVisible'

/**
 * A file's tab follows it to `path`: the same kind, title and place in its group, in front of it
 * when it was, its modified mark kept — what it holds having gone to `path` first. Dockview keeps
 * a panel's id for its life, and the id names the path: the tab is laid down again beside itself
 * under the new one, and the old one goes. The level's tab is the open scene's, and follows it.
 */
export function moveDocumentTab(id: string, path: string): void {
  const kind = documentIdParts(id)?.kind
  const panel = api?.getPanel(id)
  if (!api || !panel || !kind || kind === 'level') return
  const { group } = panel
  const front = group.activePanel === panel
  const focused = api.activePanel
  const next = documentId(kind, path)
  noteModified(next, documentIsMarkedModified(id))
  api.addPanel({
    ...tabOf(kind, path),
    inactive: true,
    position: { referenceGroup: group, index: group.panels.indexOf(panel) },
  })
  if (front) showDocumentTab(next)
  panel.api.close()
  if (focused && focused !== panel) focused.api.setActive()
}

/**
 * Takes the tab away, and nothing else: `closeTab` is where a gesture asks about unsaved work
 * first, and this is what it calls once the document's own bookkeeping is done.
 */
export function closePanel(id: string): void {
  api?.getPanel(id)?.api.close()
}

/** What a tab is called on screen — the name a question about it has to use. */
export function tabTitleOf(id: string): string | undefined {
  return api?.getPanel(id)?.title
}

/** The open tabs, in the order the centre lists them. */
export function openDocumentIds(): string[] {
  return (api?.panels ?? []).map(panel => panel.id)
}

/** The file a gesture sent to `kind` lands in — ADS's `documentOfKind`: the one in front, else any. */
export function openPathOf(kind: DocumentKind): string | null {
  const held = openDocumentIds().map(documentIdParts)
  return frontPathOf(kind) ?? held.find(open => open?.kind === kind)?.path ?? null
}

/** Brings this tab forward, as a click on it does: a path alone can name two views of one file. */
export function showDocumentTab(id: string): void {
  api?.getPanel(id)?.api.setActive()
}

/**
 * Brings forward the open tab holding `path` — `'level'` naming the level's tab, as the open
 * scene's path does too. What it holds; null when no tab holds it.
 */
export function showOpenDocument(path: string): { kind: DocumentKind; path: string } | null {
  const id =
    path === 'level' ? path : openDocumentIds().find(open => documentOf(open)?.path === path)
  const held = id ? documentOf(id) : null
  if (id && held) showDocumentTab(id)
  return held
}

/**
 * Whether a document holds unsaved work, said by the space that owns it. The tab draws the mark
 * beside a clean title (`DocumentTab`), and closing asks before letting the work go.
 */
export function markDocumentModified(kind: DocumentKind, path: string, modified: boolean): void {
  noteModified(documentId(kind, path), modified)
}
