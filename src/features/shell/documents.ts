import type {
  AddPanelOptions,
  DockviewApi,
  DockviewPanelRenderer,
  IDockviewPanel,
} from 'dockview-react'
import { create } from 'zustand'
import { fileViewOf, type FileViewId } from '@shared/domain/fileView'
import { splitName } from '@/features/content/fileOps'
import { documentFace } from '@/features/content/kindStyle'
import { modelNameOf } from '@/model/compiledModel'
import { modelImageTitle } from '@/model/modelImage'
import { assetKindOf, documentExtensionOf } from '@/model/project'
import { DOUBLE_CLICK_WINDOW } from '@/hooks/useDeferredPress'
import { documentIsMarkedModified, forgetModified, noteModified } from '@/stores/documentModified'
import { basename, projectPathOf, normalizePath } from '@/vfs/types'

/**
 * The documents open in the centre, as Dockview tabs: the level viewport, and one tab per file
 * opened from the Content Browser (a script in the code editor, a picture in a viewer).
 *
 * Document kinds and the component each opens (`DocumentArea.tsx`):
 * - `level`: the level viewport; one tab, id `level`.
 * - `code`: any text file in the code editor, id `code:<path>`.
 * - `image`: a picture in the image editor (`.png`, `.jpg`, `.webp`…), or a viewer for what it does
 *   not paint — a film, a KTX2, an HDR —, id `image:<path>`.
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
 * - `hlodLayer`: an HLOD layer (`.hlod.json`) edited as a form, id `hlodLayer:<path>`.
 * - `physicsAsset`: a model's ragdoll (`.physics.json`) on its model, id `physicsAsset:<path>`.
 * - `audio`: a sound file (`.wav`, `.mp3`, `.ogg`…) in ADS's take editor, id `audio:<path>`.
 * - `character`: a compiled model in ADS's character tab, its motions looked at and retargeted
 *   onto it, id `character:<manifest path>`.
 * - `model`: a glTF model opened by its source file as a scene of its own, edited in the scene
 *   editor (`features/model/modelScene.ts`), id `model:<path>`; one with a skeleton waits for its
 *   compile, then its tab gives way to the `character` tab.
 * - `pawn`: a pawn (`.pawn.json`), its actors edited in the scene editor as a model's are
 *   (`features/pawn/pawnScene.ts`), id `pawn:<path>`.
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
  | 'hlodLayer'
  | 'physicsAsset'
  | 'audio'
  | 'character'
  | 'model'
  | 'pawn'

export type DocumentParams = { path: string }

/** What a tab holds: its kind, and the project path of its file. */
export type HeldDocument = { kind: DocumentKind; path: string }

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
  'hlodLayer',
  'physicsAsset',
  'audio',
  'character',
  'model',
  'pawn',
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
 * A second click at the spot of a click on a tab, this soon, is a double-click, which renames it.
 * The panels follow the tab in front at once, and can take the tab from under the pointer: that
 * second click is then on whatever took its place, and must not act on it.
 */
const SAME_SPOT_PX = 5

/** The tab a double-click asks to rename, for its own `DocumentTab` to take up. */
export const useTabToRename = create<{ id: string | null }>(() => ({ id: null }))

let lastClick: { id: string; x: number; y: number; at: number } | null = null
/** The rest of a press that was a second click: it belongs to nothing under the pointer. */
let swallowing = false

function isSecondClick(event: PointerEvent): boolean {
  return (
    lastClick !== null &&
    event.timeStamp - lastClick.at < DOUBLE_CLICK_WINDOW &&
    Math.hypot(event.clientX - lastClick.x, event.clientY - lastClick.y) < SAME_SPOT_PX
  )
}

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
      swallowing = false
      if (event.button !== 0) return
      const id = documentTabAt(event)
      // On the same tab, the browser's own double-click answers (`DocumentTab`).
      if (lastClick && id !== lastClick.id && isSecondClick(event) && api?.getPanel(lastClick.id)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        swallowing = true
        useTabToRename.setState({ id: lastClick.id })
        lastClick = null
        return
      }
      if (!event.shiftKey && id) Object.defineProperty(event, 'defaultPrevented', { value: true })
    },
    true,
  )
  for (const type of ['pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick'])
    window.addEventListener(
      type,
      event => {
        if (!swallowing) return
        event.preventDefault()
        event.stopImmediatePropagation()
        // The press ends within this task: a click the keyboard makes later is nobody's second.
        if (type.startsWith('pointer')) setTimeout(() => (swallowing = false))
      },
      true,
    )
  // On the way up: the tab's cross stops its own click before it gets here.
  window.addEventListener('click', event => {
    const id = documentTabAt(event)
    if (!id) return
    // A second click has made its double-click: a third, in the field it opened, is the field's.
    lastClick =
      event.detail > 1 ? null : { id, x: event.clientX, y: event.clientY, at: event.timeStamp }
    showDocumentTab(id)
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

/** Puts a tab drawn on an overlay of its own (`rendererOf`) over its group. */
function placeOverlay(panel: IDockviewPanel): void {
  const overlay = panel.view.content.element.parentElement
  const shell = overlay?.parentElement
  const content = panel.group.element.querySelector('.dv-content-container')
  if (!overlay || !shell || !content) return
  const box = content.getBoundingClientRect()
  const origin = shell.getBoundingClientRect()
  overlay.style.left = `${box.left - origin.left}px`
  overlay.style.top = `${box.top - origin.top}px`
  overlay.style.width = `${box.width}px`
  overlay.style.height = `${box.height}px`
}

/**
 * Lays the centre's tabs out at this size, now (`useDockWithSize`), and the overlays with them:
 * Dockview has an overlay follow its group a frame later, which leaves the tab's content short of
 * its panel for as long as a resize lasts. Its own placing, then, writes the same values.
 */
export function layoutDocuments(width: number, height: number): void {
  if (!api) return
  api.layout(width, height)
  for (const panel of api.panels)
    if (panel.api.renderer === 'always' && panel.api.isVisible) placeOverlay(panel)
}

/**
 * A tab's id: its kind and its file, written as every tab writes it (`normalizePath`), however the
 * path comes — a mark or a lookup by a loosely written path finds its tab. A path climbing above
 * the project names no tab, and is kept as given: whatever reads that file refuses it, with why.
 */
export function documentId(kind: DocumentKind, path: string): string {
  return kind === 'level' ? 'level' : `${kind}:${tabPath(path)}`
}

const tabPath = (path: string): string => projectPathOf(path) ?? path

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

/** What an open tab holds, read off the tab itself: its kind is its id's prefix, its path a param. */
export function documentOf(id: string): HeldDocument | null {
  const kind = documentIdParts(id)?.kind
  const path: unknown = api?.getPanel(id)?.params?.path
  return kind && typeof path === 'string' ? { kind, path } : null
}

/** Whether a tab holds `document` still: the same kind, the same file. */
export const holdsStill = (now: HeldDocument | null, document: HeldDocument): boolean =>
  now?.kind === document.kind && now.path === document.path

/**
 * A file's name on its tab: an editor document (a level, a pawn, a control map, a graph…) or a
 * script by its title, its extension dropped — the glyph in front says the kind —, any other file
 * by its whole name. A file view keeps its kind, as ADS titles one: `character.input` beside
 * `character.anim`. An image a model carries is named by its model's file and its index.
 */
export function fileTitleOf(path: string): string {
  const image = modelImageTitle(path)
  if (image) return image
  const view = fileViewOf(path)
  if (view) return view.title
  const name = basename(path)
  const extension = documentExtensionOf(name)
  if (extension) return name.slice(0, -extension.length)
  return documentFace(assetKindOf(path)) ? splitName(name)[0] : name
}

/** What a tab is called, however it comes to be opened: a character by its model's name. */
const titleOf = (kind: DocumentKind, path: string): string =>
  kind === 'character' ? modelNameOf(path) : fileTitleOf(path)

/**
 * What a document's tab is made of, wherever it lands. Its path comes written as every tab writes
 * it: each way in normalizes it once (`openDocument`, `openDocumentBehind`, `replaceTab`).
 */
const tabOf = (kind: DocumentKind, path: string, title = titleOf(kind, path)) => ({
  id: documentId(kind, path),
  component: kind,
  title,
  params: { path } satisfies DocumentParams,
  renderer: rendererOf(kind),
})

/** Opens (or brings forward) a document tab, in the group in front. */
export function openDocument(
  kind: DocumentKind,
  given: string,
  title = titleOf(kind, given),
): void {
  const path = normalizePath(given)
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
export function openDocumentBehind(kind: DocumentKind, given: string): void {
  const path = normalizePath(given)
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

/** A viewport keeps its canvas while another tab is in front: the engine's world lives on — the
 *  scene's, a model's open as a scene, a pawn's. */
const rendererOf = (kind: DocumentKind): DockviewPanelRenderer =>
  kind === 'level' || kind === 'model' || kind === 'pawn' ? 'always' : 'onlyWhenVisible'

/**
 * A file's tab follows it to `path`: the same kind, title and place in its group, in front of it
 * when it was, its modified mark kept — what it holds having gone to `path` first. Dockview keeps
 * a panel's id for its life, and the id names the path: the tab is laid down again beside itself
 * under the new one, and the old one goes. The level's tab is the open scene's, and follows it.
 */
export function moveDocumentTab(id: string, path: string): void {
  const kind = documentIdParts(id)?.kind
  if (kind && kind !== 'level') replaceTab(id, kind, path)
}

/** Lays `kind`'s tab of `path` where tab `id` stands, and takes `id` away. */
function replaceTab(id: string, kind: DocumentKind, given: string): void {
  const path = normalizePath(given)
  const panel = api?.getPanel(id)
  if (!api || !panel) return
  const { group } = panel
  const front = group.activePanel === panel
  const focused = api.activePanel
  const next = documentId(kind, path)
  // A tab already there keeps its own mark: its unsaved work is not the one being replaced.
  if (!api.getPanel(next)) {
    noteModified(next, documentIsMarkedModified(id))
    api.addPanel({
      ...tabOf(kind, path),
      inactive: true,
      position: { referenceGroup: group, index: group.panels.indexOf(panel) },
    })
  }
  if (front) showDocumentTab(next)
  panel.api.close()
  if (focused && focused !== panel) focused.api.setActive()
}

/**
 * A model's tab, waiting for its compile, gives way to its character tab: one file, one tab, where
 * it stood. If the character tab is already open, that one comes forward.
 */
export function modelTabBecomesCharacter(source: string, manifest: string): void {
  replaceTab(documentId('model', source), 'character', manifest)
}

/**
 * Takes the tab away, and nothing else: `closeTabAsking` is where a close asks about unsaved work
 * first, and `dropTab` where a deleted file's tab drops it; this is what they call once the
 * document's own bookkeeping is done.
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

/** What the open tabs hold, and what they are called, in the order the centre lists them. */
export const openDocuments = (): (HeldDocument & { title: string | undefined })[] =>
  openDocumentIds().flatMap(id => {
    const held = documentOf(id)
    return held ? [{ ...held, title: tabTitleOf(id) }] : []
  })

/** What the open tabs hold, every one: what a refusal naming tabs adds for the agent. */
export function openTabsSaid(): string {
  const open = openDocuments().map(held => held.path)
  return open.length ? `The open tabs hold: ${open.join(', ')}` : 'No tab is open'
}

/**
 * The open tabs holding `path` — `'level'` naming the level's tab, as the open scene's path does
 * too. Two when a file is open in two views: a control map as a form and as text.
 */
export const tabsHolding = (path: string): string[] =>
  openDocumentIds().filter(
    id => (id === 'level' && path === 'level') || documentOf(id)?.path === path,
  )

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
export function showOpenDocument(path: string): HeldDocument | null {
  const id = tabsHolding(path).at(0)
  const held = id ? documentOf(id) : null
  if (id && held) showDocumentTab(id)
  return held
}

/**
 * Whether a document holds unsaved work, said by the space that owns it: the mark the tab draws
 * beside a clean title (`DocumentTab`). A close asks the kind itself (`holdsUnsavedWork`): a tab
 * in the background draws nothing, and its mark can be stale.
 */
export function markDocumentModified(kind: DocumentKind, path: string, modified: boolean): void {
  noteModified(documentId(kind, path), modified)
}
