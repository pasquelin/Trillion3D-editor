import type { DockviewApi, DockviewPanelRenderer, IDockviewPanel } from 'dockview-react'
import { z } from 'zod'
import { create } from 'zustand'
import { FileViewId, fileViewOf } from '@shared/domain/fileView'
import { currentNames } from '@shared/legacyNames'
import { splitName } from '@/features/content/fileOps'
import { documentFace } from '@/features/content/kindStyle'
import { modelImageTitle } from '@/model/modelImage'
import { assetKindOf, documentExtensionOf, documentStemOf } from '@/model/project'
import { listeners } from '@/helpers/listeners'
import { DOUBLE_CLICK_WINDOW } from '@/hooks/useDeferredPress'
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
 * - `levelSequence`: a Level Sequence (`.seq.json`), id `levelSequence:<path>`: its own view of
 *   the open scene's world when it works with that scene, else of a stage of its own, its
 *   stand-ins with it, while the Sequence editor below works its tracks — one sequence at a time, on a
 *   trail of the sub-sequences gone into (`openSequence`), a scene open or none.
 * - `material`: a material or a material instance (`.mtlx`) in the material editor, id
 *   `material:<path>`.
 * - `particleSystem`: a particle system (`.particles.json`) in its editor, id
 *   `particleSystem:<path>`.
 * - `dataTable`: a data table (`.table.json`) in its editor, id `dataTable:<path>`.
 * - `skybox`: a sky (`.gltf` in the skyboxes role's folder) in ADS's sky space, id `skybox:<path>`.
 * - `hlodLayer`: an HLOD layer (`.hlod.json`) edited as a form, id `hlodLayer:<path>`.
 * - `ragdollAsset`: a model's ragdoll (`.physics.json`) on its model, id `ragdollAsset:<path>`.
 * - `audio`: a sound file (`.wav`, `.mp3`, `.ogg`…) in ADS's take editor, id `audio:<path>`.
 * - `model`: a glTF model opened by its source file as a scene of its own, its skeleton's joints
 *   bones among its actors, edited in the scene editor (`features/model/modelScene.ts`), id
 *   `model:<path>`.
 * - `avatar`: an avatar (`.avatar.json`), its actors edited in the scene editor as a model's are
 *   (`features/avatar/avatarScene.ts`), id `avatar:<path>`.
 */
export const DocumentKind = z.enum([
  'level',
  'code',
  'image',
  'gui',
  // ADS's two file views.
  ...FileViewId.options,
  'levelSequence',
  'material',
  'particleSystem',
  'dataTable',
  'skybox',
  'hlodLayer',
  'ragdollAsset',
  'audio',
  'model',
  'avatar',
])
export type DocumentKind = z.infer<typeof DocumentKind>

export type DocumentParams = { path: string }

/**
 * The Sequence editor's trail: the way down it shows (`trail`, outermost first, the sequence shown last
 * — its title row's breadcrumb), and every sequence it went into (`entered`), those gone back up
 * from included, kept with their unsaved work until the trail ends and settled together then
 * (`sequenceEditorTrail.ts`).
 */
type SequenceEditorTrail = { trail: readonly string[]; entered: readonly string[] }

const NO_TRAIL: SequenceEditorTrail = { trail: [], entered: [] }

/** What a tab holds: its kind, and the project path of its file. */
export type HeldDocument = { kind: DocumentKind; path: string }

export const DOCUMENT_KINDS: readonly DocumentKind[] = DocumentKind.options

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
  // A centre laid afresh holds no sequence: the trail was the last one's.
  sequenceEditorWay.setState(NO_TRAIL)
  tellSequenceSeen()
  if (!next) return
  bringTabsForwardOnClick()
  tellFront()
  next.onDidActivePanelChange(tellFront)
  next.onDidAddPanel(panel => {
    if (isSequenceTab(panel.id)) panel.api.onDidVisibilityChange(tellSequenceSeen)
    tellSequenceSeen()
  })
  next.onDidRemovePanel(panel => {
    // Gone, not replaced — a replacement is laid down before the one it replaces goes: its trail
    // ends with it.
    if (isSequenceTab(panel.id) && !sequencePanel(next)) sequenceEditorWay.setState(NO_TRAIL)
    tellSequenceSeen()
  })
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
 * A kind renamed since, in an id a page remembered, is read under its new name (`currentNames`).
 */
export function documentIdParts(
  id: string | null,
): { kind: DocumentKind; path: string | null } | null {
  if (!id) return null
  if (id === 'level') return { kind: 'level', path: null }
  const at = id.indexOf(':')
  if (at <= 0) return null
  // Read on every front-tab change: the earlier names are looked up only for a kind not known.
  const named = id.slice(0, at)
  const now = DocumentKind.safeParse(named)
  const kind = now.success ? now : DocumentKind.safeParse(currentNames(DocumentKind, named))
  return kind.success ? { kind: kind.data, path: id.slice(at + 1) } : null
}

/** Whether tab `id` holds a Level Sequence: the one the Sequence editor works on, one at a time. */
export const isSequenceTab = (id: string | null): boolean =>
  documentIdParts(id)?.kind === 'levelSequence'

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

/** The kind of the tab in front; null with none. */
export const frontKind = (): DocumentKind | null =>
  documentIdParts(useFrontDocument.getState().id)?.kind ?? null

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
 * A file's name on its tab: an editor document (a level, an avatar, a control map, a graph…) or a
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
  if (documentExtensionOf(name)) return documentStemOf(path)
  return documentFace(assetKindOf(path)) ? splitName(name)[0] : name
}

/**
 * What a document's tab is made of, wherever it lands. Its path comes written as every tab writes
 * it: each way in normalizes it once (`openDocument`, `openDocumentBehind`, `replaceTab`).
 */
const tabOf = (kind: DocumentKind, path: string, title = fileTitleOf(path)) => ({
  id: documentId(kind, path),
  component: kind,
  title,
  params: { path } satisfies DocumentParams,
  renderer: rendererOf(kind),
})

const opened = listeners<HeldDocument>()

/**
 * Told every document opened: a tab laid down, in front, for a document that had none, whoever
 * laid it — a person, an agent's open, an agent's edit that opens the tab it edits in (a
 * sequence's, an image's) —, once laid (`openDocument`, a sequence in `openSequence`), or once
 * read for one read after its tab (`openLoadedDocument`: a model, an avatar). What the project's
 * recent documents keep (`recentDocuments.ts`). A tab only brought forward — clicked, by Play, by
 * an edit of its file — is no opening, nor a visit's tabs laid back behind (`openDocumentBehind`).
 * The scene's tab, which follows the scene open, is told by the level's store instead.
 */
export const onDocumentOpened = opened.on

/** Opens (or brings forward) a document tab, in the group in front. */
export function openDocument(kind: DocumentKind, given: string, title = fileTitleOf(given)): void {
  const path = normalizePath(given)
  whenReady(() => {
    if (layTab(kind, path, title) && kind !== 'level') opened.emit({ kind, path })
  })
}

/**
 * `path`'s tab of `kind` in front, laid down when it has none; whether it was laid. A sequence's
 * opening is `openSequence`'s to tell.
 */
function layTab(kind: DocumentKind, path: string, title: string): boolean {
  if (!api) return false
  if (kind === 'levelSequence') {
    showDocumentTab(openSequence(api, path))
    return false
  }
  const open = api.getPanel(documentId(kind, path))
  if (open) {
    showDocumentTab(open.id)
    if (kind === 'level') open.api.updateParameters({ path })
    if (title && open.title !== title) open.api.setTitle(title)
    return false
  }
  // No `position`: Dockview opens a panel in the active group, which is what ADS relies on.
  api.addPanel(tabOf(kind, path, title))
  return true
}

/**
 * Opens a document whose tab comes before what it shows is read — a model open as a scene, an
 * avatar —, as `openDocument` does, `load` reading it: told an opening once read, and only when
 * its tab is new. One whose reading throws was never opened.
 */
export async function openLoadedDocument(
  kind: DocumentKind,
  given: string,
  load: () => Promise<void>,
): Promise<void> {
  const path = normalizePath(given)
  const laid = !api?.getPanel(documentId(kind, path))
  whenReady(() => void layTab(kind, path, fileTitleOf(path)))
  await load()
  if (laid) opened.emit({ kind, path })
}

/**
 * Lays a tab down behind the one in front, where a file view stays undrawn until it is shown: a
 * visit's remembered tabs are not each loaded on the way to the one that was in front.
 */
export function openDocumentBehind(kind: DocumentKind, given: string): void {
  const path = normalizePath(given)
  whenReady(() => {
    if (!api || api.getPanel(documentId(kind, path))) return
    // Laid behind, as a visit's tabs come back: never over the sequence an action showed meanwhile.
    if (kind === 'levelSequence') {
      if (shownSequence() === null) openSequence(api, path, { behind: true })
    } else api.addPanel({ ...tabOf(kind, path), inactive: true })
  })
}

/** The open sequence's tab: one at a time. */
const sequencePanel = (dock: DockviewApi): IDockviewPanel | undefined =>
  dock.panels.find(panel => isSequenceTab(panel.id))

/**
 * The Sequence editor's trail, beside it rather than in its tab: a file's tab is laid down again when its
 * file moves, and the sequences above the one shown have no tab to follow. A store, so its title
 * row follows a move or a trash of one of them (`useSequenceEditorTrail`); `NO_TRAIL` once the
 * Sequence editor is gone. Its last sequence is the one shown (`shownSequence`).
 */
const sequenceEditorWay = create<SequenceEditorTrail>(() => NO_TRAIL)

/**
 * Whether a sequence's tab is on screen — in front of its group, beside the scene's or alone —:
 * what brings the Sequence editor below (`panels.ts`, `sequenceDocument`).
 */
const sequenceSeen = create<{ seen: boolean }>(() => ({ seen: false }))

function tellSequenceSeen(): void {
  // Any of them: one replacing another is laid down before the one it replaces goes.
  const seen = api?.panels.some(panel => isSequenceTab(panel.id) && panel.api.isVisible) ?? false
  if (sequenceSeen.getState().seen !== seen) sequenceSeen.setState({ seen })
}

/**
 * Where `path` takes the Sequence editor from `now`: down `into` it, the trail grown by it; back up to
 * it when it is on the trail, what it went into below kept — a sub-sequence that plays one above
 * it, as a file written by hand can make it, cut back to as well, so a trail never names one twice;
 * else a trail of its own.
 */
function trailTo(now: SequenceEditorTrail, path: string, into: boolean): SequenceEditorTrail {
  const at = now.trail.indexOf(path)
  if (at >= 0) return { trail: now.trail.slice(0, at + 1), entered: now.entered }
  return into
    ? { trail: [...now.trail, path], entered: [...new Set([...now.entered, path])] }
    : { trail: [path], entered: [path] }
}

/**
 * Opens `path`'s tab, the sequence's own view — of the open scene's world when it works with that
 * scene, else of a stage of its own —, in the group in front — `behind` the tab in front there, as
 * a visit's tabs come back —, a scene open or none. One sequence at a time: another one takes the
 * place of the one shown, in its tab's place — what that one held unsaved settled first by whoever
 * opens it when that ends the trail (`sequenceEditorTrail.ts`), else held still
 * (`unsavedDocuments`). Its trail, the breadcrumb of the Sequence editor's title row, goes on from
 * the one shown, down `into` it when entered (`trailTo`). Answers its tab's id.
 */
function openSequence(
  dock: DockviewApi,
  path: string,
  { into = false, behind = false }: { into?: boolean; behind?: boolean } = {},
): string {
  const id = documentId('levelSequence', path)
  const shown = sequencePanel(dock)
  if (shown?.id === id) return id
  sequenceEditorWay.setState(trailTo(sequenceEditorWay.getState(), path, into))
  if (shown) replaceTab(shown.id, 'levelSequence', path)
  else dock.addPanel({ ...tabOf('levelSequence', path), ...(behind && { inactive: true }) })
  // Laid down for a sequence it did not show: an opening, but a visit's laid back behind.
  if (!behind) opened.emit({ kind: 'levelSequence', path })
  return id
}

/**
 * Goes down into `path`, a sub-sequence of the one the Sequence editor shows: in its place, the trail
 * grown by it. Asks nothing: the one left stays held with its unsaved work until the trail ends
 * (`sequenceEditorTrail.ts`).
 */
export function enterSequence(given: string): void {
  const path = normalizePath(given)
  whenReady(() => {
    if (api) showDocumentTab(openSequence(api, path, { into: true }))
  })
}

/** The Sequence editor's trail (`SequenceEditorTrail`); both lists empty while it shows no sequence. */
export const sequenceEditorTrail = (): SequenceEditorTrail => sequenceEditorWay.getState()

/** The sequence the Sequence editor shows, the last of its trail; null while it shows none. */
export const shownSequence = (): string | null => sequenceEditorWay.getState().trail.at(-1) ?? null

/** Hears the Sequence editor's trail move — the sequence shown with it —, as zustand's `subscribe`. */
export const followSequenceEditorTrail = (listener: () => void): (() => void) =>
  sequenceEditorWay.subscribe(listener)

/** The way down the Sequence editor shows, followed: what its title row's breadcrumb draws. */
export const useSequenceEditorTrail = (): readonly string[] => sequenceEditorWay(way => way.trail)

/** Whether a sequence's tab is on screen (`sequenceSeen`). */
export const sequenceTabSeen = (): boolean => sequenceSeen.getState().seen

/** `sequenceTabSeen`, followed. */
export const useSequenceTabSeen = (): boolean => sequenceSeen(state => state.seen)

/** Closes the sequence's tab, whatever it shows: what its trail held unsaved is its closer's to
 *  settle. */
const closeSequenceEditor = (): void => {
  if (api) sequencePanel(api)?.api.close()
}

/** `path` where `from` was, on the Sequence editor's trail: its file moved. */
function followOnTrail(from: string, to: string): void {
  const { trail, entered } = sequenceEditorWay.getState()
  if (!entered.includes(from)) return
  const moved = (path: string) => (path === from ? to : path)
  sequenceEditorWay.setState({ trail: trail.map(moved), entered: entered.map(moved) })
}

/**
 * The sequences of the trail whose files went to the trash taken off it — their unsaved work
 * dropped by whoever called (`documentFollow.ts`), nothing being left to save it to. The sequence
 * shown among them: the Sequence editor goes back up to the nearest one still on its trail, else to one
 * the trail went into, rather than close over work nobody was asked about; with none left, it
 * closes, nothing being left to settle.
 */
export function dropFromSequenceEditor(gone: (path: string) => boolean): void {
  const path = shownSequence()
  if (!path) return
  const { trail, entered } = sequenceEditorWay.getState()
  const kept = {
    trail: trail.filter(one => !gone(one)),
    entered: entered.filter(one => !gone(one)),
  }
  if (!gone(path)) return sequenceEditorWay.setState(kept)
  const next = kept.trail.at(-1) ?? kept.entered[0]
  if (!next) return closeSequenceEditor()
  sequenceEditorWay.setState(
    kept.trail.length > 0 ? kept : { trail: [next], entered: kept.entered },
  )
  replaceTab(documentId('levelSequence', path), 'levelSequence', next)
}

/** A viewport keeps its canvas while another tab is in front: the engine's world lives on — the
 *  scene's, a model's open as a scene, an avatar's —, and so does a sequence's view of the scene's. */
const rendererOf = (kind: DocumentKind): DockviewPanelRenderer =>
  kind === 'level' || kind === 'model' || kind === 'avatar' || kind === 'levelSequence'
    ? 'always'
    : 'onlyWhenVisible'

/**
 * A file's tab follows it to `path`: the same kind, title and place in its group, in front of it
 * when it was, its modified mark kept — what it holds having gone to `path` first. Dockview keeps
 * a panel's id for its life, and the id names the path: the tab is laid down again beside itself
 * under the new one, and the old one goes. The level's tab is the open scene's, and follows it.
 */
export function moveDocumentTab(id: string, path: string): void {
  const parts = documentIdParts(id)
  // Every sequence of the trail, shown or not: those above the one shown have no tab to follow.
  if (parts?.kind === 'levelSequence' && parts.path) followOnTrail(parts.path, normalizePath(path))
  if (parts && parts.kind !== 'level') replaceTab(id, parts.kind, path)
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
  if (!api.getPanel(next)) {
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

/** The tabs a close of every other tab closes, those `named` kept. */
export function otherTabs(named: readonly string[]): string[] {
  return openDocumentIds().filter(id => !named.includes(id))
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
