import type {
  AddPanelOptions,
  DockviewApi,
  DockviewPanelRenderer,
  IDockviewPanel,
} from 'dockview-react'
import { z } from 'zod'
import { create } from 'zustand'
import { FileViewId, fileViewOf } from '@shared/domain/fileView'
import { splitName } from '@/features/content/fileOps'
import { documentFace } from '@/features/content/kindStyle'
import { modelImageTitle } from '@/model/modelImage'
import { assetKindOf, documentExtensionOf, documentStemOf } from '@/model/project'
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
 * - `levelSequence`: a Level Sequence (`.seq.json`) in the Sequencer, id `levelSequence:<path>`:
 *   the level editor's panel under its viewport, so the preview is seen while it is worked — no tab
 *   of its own, one sequence at a time, seen while the level is (`laySequence`).
 * - `material`: a material or a material instance (`.mtlx`) in the material editor, id
 *   `material:<path>`.
 * - `particleSystem`: a particle system (`.particles.json`) in its editor, id
 *   `particleSystem:<path>`.
 * - `dataTable`: a data table (`.table.json`) in its editor, id `dataTable:<path>`.
 * - `skybox`: a sky (`.gltf` in the skyboxes role's folder) in ADS's sky space, id `skybox:<path>`.
 * - `hlodLayer`: an HLOD layer (`.hlod.json`) edited as a form, id `hlodLayer:<path>`.
 * - `physicsAsset`: a model's ragdoll (`.physics.json`) on its model, id `physicsAsset:<path>`.
 * - `audio`: a sound file (`.wav`, `.mp3`, `.ogg`…) in ADS's take editor, id `audio:<path>`.
 * - `model`: a glTF model opened by its source file as a scene of its own, its skeleton's joints
 *   bones among its actors, edited in the scene editor (`features/model/modelScene.ts`), id
 *   `model:<path>`.
 * - `pawn`: a pawn (`.pawn.json`), its actors edited in the scene editor as a model's are
 *   (`features/pawn/pawnScene.ts`), id `pawn:<path>`.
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
  'physicsAsset',
  'audio',
  'model',
  'pawn',
])
export type DocumentKind = z.infer<typeof DocumentKind>

export type DocumentParams = { path: string }

/**
 * The Sequencer's trail: the way down it shows (`trail`, outermost first, the sequence shown last
 * — its title row's breadcrumb), and every sequence it went into (`entered`), those gone back up
 * from included, kept with their unsaved work until the trail ends and settled together then
 * (`sequencerTrail.ts`).
 */
type SequencerTrail = { trail: readonly string[]; entered: readonly string[] }

const NO_TRAIL: SequencerTrail = { trail: [], entered: [] }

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
  // A centre laid afresh holds no Sequencer: the trail was the last one's.
  sequencerWay.setState(NO_TRAIL)
  if (!next) return
  bringTabsForwardOnClick()
  tellFront()
  next.onDidActivePanelChange(tellFront)
  next.onDidAddPanel(followSequencer)
  next.onDidRemovePanel(panel => {
    // The Sequencer goes with the level editor. Whoever closes the level settles its trail first
    // (`editor.closeDocument`); what any other way leaves unsaved is asked about as the project or
    // the page is left (`unsavedDocuments`).
    if (panel.id === 'level') closeSequencer()
    // Gone, not replaced — a replacement is laid down before the one it replaces goes: its trail
    // ends with it.
    if (isSequenceTab(panel.id) && !sequencerPanel(next)) sequencerWay.setState(NO_TRAIL)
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
 */
export function documentIdParts(
  id: string | null,
): { kind: DocumentKind; path: string | null } | null {
  if (!id) return null
  if (id === 'level') return { kind: 'level', path: null }
  const at = id.indexOf(':')
  if (at <= 0) return null
  const kind = DocumentKind.safeParse(id.slice(0, at))
  return kind.success ? { kind: kind.data, path: id.slice(at + 1) } : null
}

/** Whether tab `id` is the Sequencer's: it holds a Level Sequence, and has no tab of its own. */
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

/** Opens (or brings forward) a document tab, in the group in front. */
export function openDocument(kind: DocumentKind, given: string, title = fileTitleOf(given)): void {
  const path = normalizePath(given)
  whenReady(() => {
    if (!api) return
    if (kind === 'levelSequence' && !laySequence(api, path)) return
    const open = api.getPanel(documentId(kind, path))
    if (open) {
      // A sequence comes forward with the level above it (`showDocumentTab`).
      showDocumentTab(open.id)
      if (kind === 'level') open.api.updateParameters({ path })
      if (title && open.title !== title) open.api.setTitle(title)
      return
    }
    api.addPanel({ ...tabOf(kind, path, title), ...documentPlace(api) })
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
    // Laid behind, as a visit's tabs come back: never over the sequence an action showed meanwhile.
    if (kind === 'levelSequence') {
      if (shownSequence() === null) laySequence(api, path)
    } else api.addPanel({ ...tabOf(kind, path), inactive: true, ...documentPlace(api) })
  })
}

/**
 * Where a document opens: in the active group (no `position`), which is what ADS relies on — but
 * never the Sequencer's, whose tab row is hidden: beside the level's tab then. A reference to the
 * level's tab would throw with no level open, or its tab closed: there is no Sequencer then.
 */
function documentPlace(dock: DockviewApi): Partial<AddPanelOptions> {
  const level = dock.getPanel('level')
  const sequencer = sequencerPanel(dock)
  return level && sequencer && dock.activeGroup === sequencer.group
    ? { position: { referencePanel: level } }
    : {}
}

/** The open sequence's panel: the Sequencer holds one at a time. */
const sequencerPanel = (dock: DockviewApi): IDockviewPanel | undefined =>
  dock.panels.find(panel => isSequenceTab(panel.id))

/** The Sequencer's height once a person sized it: a sequence opened after a close opens at it. */
let sequencerHeight = 240

/**
 * The Sequencer's trail, beside it rather than in its tab: a file's tab is laid down again when its
 * file moves, and the sequences above the one shown have no tab to follow. A store, so its title
 * row follows a move or a trash of one of them (`useSequencerTrail`); `NO_TRAIL` once the
 * Sequencer is gone. Its last sequence is the one shown (`shownSequence`).
 */
const sequencerWay = create<SequencerTrail>(() => NO_TRAIL)

/**
 * Whether the Sequencer is on screen: hidden behind another document in front of the level, its
 * sequence stops playing (`SequenceDocument`) — no Stop is in reach there.
 */
const sequencerSeen = create<{ seen: boolean }>(() => ({ seen: true }))

/**
 * Where `path` takes the Sequencer from `now`: down `into` it, the trail grown by it; back up to
 * it when it is on the trail, what it went into below kept — a sub-sequence that plays one above
 * it, as a file written by hand can make it, cut back to as well, so a trail never names one twice;
 * else a trail of its own.
 */
function trailTo(now: SequencerTrail, path: string, into: boolean): SequencerTrail {
  const at = now.trail.indexOf(path)
  if (at >= 0) return { trail: now.trail.slice(0, at + 1), entered: now.entered }
  return into
    ? { trail: [...now.trail, path], entered: [...new Set([...now.entered, path])] }
    : { trail: [path], entered: [path] }
}

/**
 * Lays `path` down in the Sequencer, behind whatever is in front: the level editor's panel, in a
 * group of its own under the level's viewport, with no tab row (its title row is its own,
 * `SequenceDocument`) and taking no drop. One sequence at a time, as in the reference editor:
 * another one takes the place of the one shown — what that one held unsaved settled first by
 * whoever opens it when that ends the trail (`sequencerTrail.ts`), else held still
 * (`unsavedDocuments`). Its trail, the breadcrumb of its title row, goes on from the one shown
 * (`trailTo`). No level tab, no Sequencer: false.
 */
function laySequence(dock: DockviewApi, path: string, into = false): boolean {
  const level = dock.getPanel('level')
  if (!level) return false
  const id = documentId('levelSequence', path)
  const shown = sequencerPanel(dock)
  if (shown?.id === id) return true
  sequencerWay.setState(trailTo(sequencerWay.getState(), path, into))
  if (shown) {
    replaceTab(shown.id, 'levelSequence', path)
    return true
  }
  const { group } = dock.addPanel({
    ...tabOf('levelSequence', path),
    inactive: true,
    position: { referencePanel: level, direction: 'below' },
    initialHeight: sequencerHeight,
  })
  group.header.hidden = true
  group.locked = 'no-drop-target'
  return true
}

/**
 * The Sequencer is the level editor's: seen while the level's viewport is, hidden — not closed:
 * its sequence, its head and its preview kept — while another document is in front of the level.
 */
function fitSequencer(): void {
  const group = api && sequencerPanel(api)?.group
  const seen = api?.getPanel('level')?.api.isVisible === true
  if (group && group.api.isVisible !== seen) group.api.setVisible(seen)
  sequencerSeen.setState({ seen })
}

/** A panel laid in the centre, as the Sequencer follows it: the level's, and its own height. */
function followSequencer(panel: IDockviewPanel): void {
  if (panel.id === 'level') panel.api.onDidVisibilityChange(fitSequencer)
  if (!isSequenceTab(panel.id)) return
  panel.api.onDidDimensionsChange(({ height }) => {
    // A hidden group is laid out at nothing: that is no size a person gave it.
    if (height > 0) sequencerHeight = height
  })
  fitSequencer()
}

/**
 * Goes down into `path`, a sub-sequence of the one the Sequencer shows: in its place, the trail
 * grown by it. Asks nothing: the one left stays held with its unsaved work until the trail ends
 * (`sequencerTrail.ts`).
 */
export function enterSequence(given: string): void {
  const path = normalizePath(given)
  whenReady(() => {
    if (api && laySequence(api, path, true)) showDocumentTab(documentId('levelSequence', path))
  })
}

/** The Sequencer's trail (`SequencerTrail`); both lists empty while it shows no sequence. */
export const sequencerTrail = (): SequencerTrail => sequencerWay.getState()

/** The sequence the Sequencer shows, the last of its trail; null while it shows none. */
export const shownSequence = (): string | null => sequencerWay.getState().trail.at(-1) ?? null

/** The way down the Sequencer shows, followed: what its title row's breadcrumb draws. */
export const useSequencerTrail = (): readonly string[] => sequencerWay(way => way.trail)

/** Whether the Sequencer is on screen, followed (`sequencerSeen`). */
export const useSequencerSeen = (): boolean => sequencerSeen(state => state.seen)

/** Closes the Sequencer, whatever it shows: what its trail held unsaved is its closer's to settle. */
export const closeSequencer = (): void => {
  if (api) sequencerPanel(api)?.api.close()
}

/** `path` where `from` was, on the Sequencer's trail: its file moved. */
function followOnTrail(from: string, to: string): void {
  const { trail, entered } = sequencerWay.getState()
  if (!entered.includes(from)) return
  const moved = (path: string) => (path === from ? to : path)
  sequencerWay.setState({ trail: trail.map(moved), entered: entered.map(moved) })
}

/**
 * The sequences of the trail whose files went to the trash taken off it — their unsaved work
 * dropped by whoever called (`documentFollow.ts`), nothing being left to save it to. The sequence
 * shown among them: the Sequencer goes back up to the nearest one still on its trail, else to one
 * the trail went into, rather than close over work nobody was asked about; with none left, it
 * closes, nothing being left to settle.
 */
export function dropFromSequencer(gone: (path: string) => boolean): void {
  const path = shownSequence()
  if (!path) return
  const { trail, entered } = sequencerWay.getState()
  const kept = {
    trail: trail.filter(one => !gone(one)),
    entered: entered.filter(one => !gone(one)),
  }
  if (!gone(path)) return sequencerWay.setState(kept)
  const next = kept.trail.at(-1) ?? kept.entered[0]
  if (!next) return closeSequencer()
  sequencerWay.setState(kept.trail.length > 0 ? kept : { trail: [next], entered: kept.entered })
  replaceTab(documentId('levelSequence', path), 'levelSequence', next)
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
  // A sequence stays where the Sequencer is: the one it replaces was its group's whole, so the new
  // one comes forward there as it goes. Shown as a tab is, it would bring the level up unasked.
  const sequence = kind === 'levelSequence'
  if (front && !sequence) showDocumentTab(next)
  panel.api.close()
  if (focused && focused !== panel) focused.api.setActive()
  else if (sequence && focused === panel) api.getPanel(next)?.api.setActive()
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

/**
 * Brings this tab forward, as a click on it does: a path alone can name two views of one file. A
 * sequence previews in the level's viewport: the level comes to the front of its group first, so
 * the Sequencer is seen under the view it drives, never under a tab in front of it.
 */
export function showDocumentTab(id: string): void {
  if (isSequenceTab(id)) api?.getPanel('level')?.api.setActive()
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
