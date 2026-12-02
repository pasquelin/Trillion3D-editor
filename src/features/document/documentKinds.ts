import { uiPayload } from '@shared/domain/uiDocument'
import { messageOf } from '@shared/guards'
import { RefusalForPerson, type ActionSource } from '@/core/actions/registry'
import { moduleOffRefusal } from '@/features/modules/moduleOff'
import { animationGraphDocuments } from '@/features/animation/animationGraphDocuments'
import { audioEdits, useAudioEdits } from '@/features/audio/audioEdits'
import { saveAudio, savesBeside as soundSavesBeside } from '@/features/audio/saveAudio'
import { jumpCharacter } from '@/features/character/characterMapping'
import { profileEdits, useProfileEdits } from '@/features/character/profileEdits'
import {
  codeFileIsDirty,
  discardCodeFile,
  heldCodePaths,
  heldCodeText,
  moveCodeModel,
  onCodeModelsChange,
  rewriteCodeModel,
  saveCodeFile,
} from '@/features/code/codeModels'
import { dataTableDocuments } from '@/features/dataTable/dataTableDocuments'
import { hlodLayerDocuments } from '@/features/hlod/hlodLayerDocuments'
import { ragdollAssetDocuments } from '@/features/physics/ragdollAssetDocuments'
import { modelScenes } from '@/features/model/modelScene'
import { heldAvatar, avatarScenes } from '@/features/avatar/avatarScene'
import { rereadGui } from '@/features/gui/guiFiles'
import { handsOff } from '@/features/image/actionSupport'
import {
  besideReason,
  modelPicturesIn,
  movePicture,
  rereadPicture,
  type BesideReason,
} from '@/features/image/imageFiles'
import type { HistoryLike, StepTitles } from '@/features/history/historyLabels'
import { inputMapDocuments } from '@/features/input/inputMapDocuments'
import { materialDocuments } from '@/features/material/materialDocuments'
import { particleDocuments } from '@/features/particles/particleDocuments'
import { stopPlay } from '@/features/play/play'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { skyboxDocuments } from '@/features/skybox/skyboxDocuments'
import {
  DOCUMENT_KINDS,
  openDocument,
  openLoadedDocument,
  type DocumentKind,
  type HeldDocument,
} from '@/features/shell/documents'
import { followAll } from '@/features/shell/frontVerbs'
import { modelImageFile } from '@/model/modelImage'
import { assetKindOf, isFloatPicture, isPaintedPicture, type AssetKind } from '@/model/project'
import { documentOfText } from '@/runtime/assetRead'
import type { FileDocuments } from '@/stores/fileDocuments'
import {
  clearGuiHistory,
  forgetGui,
  guiEntryOf,
  isGuiDirty,
  jumpGui,
  moveGui,
  rewriteGui,
  useGuis,
} from '@/stores/gui'
import { parseLevel, type Level } from '@/model/level'
import { isSavingLevel, readLevelFile } from '@/project/levelFiles'
import {
  closeLevel,
  editLevelDocument,
  isDocumentDirty,
  isLevelDirty,
  levelDocumentState,
  moveLevelDocument,
  openLevel,
  openPiecePaths,
  avatarDocumentKey,
  revertLevelDocument,
  SCENE_DOCUMENT,
  scenePathOf,
  useLevelStore,
} from '@/stores/level'
import { canvasSteps, forgetCanvas, isCanvasDirty, useCanvases } from '@/stores/canvases'
import { writeLog, type EditorMode } from '@/stores/editor'
import { onFileChange, onProjectChange } from '@/stores/project'
import type { CreatableKind } from './creatable'

/**
 * What each document kind is, said once — ADS's `IO_BY_KIND`: the files it opens, how it holds
 * one, saves it, lets it go, follows it when it moves, reads it again when it changes from outside,
 * and the undo history it keeps. A double-click, a drop beside the tabs, a close's question, the
 * unsaved list, a move, Play's reads, the References and the Undo History all read this table, so
 * a kind cannot be in one of them and missing from another.
 */

/** Documents by path, each with its own undo history. */
type Histories = { entries: Readonly<Record<string, { history: HistoryLike }>> }

/** The store that holds them, as zustand hands it. */
type HistoryStore = {
  getState(): Histories
  subscribe(listener: (state: Histories, previous: Histories) => void): () => void
}

/**
 * The undo history a kind keeps per file: the store, the Undo History panel's two moves, and the
 * titles of the steps of its own that no action names, beside those every history shares.
 */
export type DocumentHistory = {
  store: HistoryStore
  jump(path: string, applied: number): void
  clear(path: string): void
  /**
   * Waits for a gesture by hand in the document's tab to be over, refused past a while: a jump run
   * over a stroke under way had the stroke lay its press-time pixels back over what it undid.
   */
  handsOff?(path: string): Promise<void>
  titles?: StepTitles
}

export type DocumentKindSpec = {
  /** The files a double-click or a drop beside the tabs opens as this kind. */
  opens?: readonly AssetKind[]
  /**
   * The engine module its documents are of (`projectModules.ts`): while the project switches it
   * off, none opens — a person is offered the Modules window, an agent told — and the open ones
   * close (`modules.set`); their files stay listed and kept.
   */
  module?: string
  /** What the New window offers first while this kind's tab is in front. */
  creates?: CreatableKind
  /**
   * The action that saves it, handed `{ path }`: what ⌘S and a close's Save run. One that writes
   * the document elsewhere and moves it there answers the new `path` (`image.save`).
   */
  action?: string
  /**
   * A save of its own, where no action exists, run for `source` as the action would be: resolves
   * once written, rejects with why it could not be. Neither: there is nothing to save.
   */
  save?(path: string, source: ActionSource): Promise<void>
  /**
   * Whether `path` is a file it writes, for a kind that opens some files only to show them — a
   * picture is painted and saved, a film beside it is not. Absent: every file it opens.
   */
  saves?(path: string): boolean
  /**
   * Why a save of `path` writes a new file beside it rather than over it, so what names the file
   * (a game exported) keeps the original: its format is not written back — a compressed sound, a
   * picture that is not a PNG —, or it was read reduced and its file holds it whole. Null: over it.
   */
  savesBeside?(path: string): BesideReason | null
  /** Its edits thrown away: the file is read again the next time it is opened. */
  discard?(path: string): void
  /** What closing the tab of `path` takes down besides the tab. */
  closed?(path: string): void
  /** The files it holds a document for, a tab open on it or not (an agent edits without one). */
  held?(): readonly string[]
  /**
   * Whether what it holds of `path` is work its file does not have (`is`) — what a close asks
   * about —, and `watch`, which calls `listener` whenever that may have changed, answering what
   * stops it: what a tab's mark follows, its view drawn or not (`useUnsavedMark`).
   */
  dirty?: { is(path: string): boolean; watch(listener: () => void): () => void }
  /** What the document of `path` says now, read as its file would be; undefined when none is held. */
  read?(path: string): unknown
  /** What a game reads of `path`, held from then on; `read` where it is absent. */
  readHolding?(path: string): Promise<unknown>
  /** What it holds of `from`, edits and history, taken to `to`, its file having moved. */
  move?(from: string, to: string): void
  /**
   * The paths its document stores, followed as its file's were on disk (`follow`, the format's
   * codec): one undo step, still saved when it was and `written` says its file took the same one.
   */
  rewrite?(path: string, follow: <T>(held: T) => T, written: boolean): void
  /** Its file written from outside — an agent's `files.write`: read again when nothing is unsaved. */
  reread?(path: string): Promise<void>
  /**
   * The documents it holds under paths of their own whose content `file` keeps — the images a
   * model carries —, read again with it (`reread`) when it is written from outside.
   */
  heldIn?(file: string): readonly string[]
  /**
   * The project file a document is held in, when its path names no file of its own — an image a
   * model carries is in its model (`Models/Car.glb#images/2.png`): it follows that file when it
   * moves or goes to the trash, reopens while it stands, and its tab is neither renamed nor
   * deleted, the file being another's (`documentFileOf`). Itself for any other document.
   */
  fileOf?(path: string): string
  history?: DocumentHistory
  /**
   * A history its tab keeps for one mode beside the level's: in that mode ⌘Z and the Undo History
   * work on it — a model's retarget corrections, in its Animation mode.
   */
  modeHistory?: { mode: EditorMode; history: DocumentHistory }
}

/**
 * A kind held as forms by `createFileDocuments`, named as its files and its actions are: it opens
 * and makes its own kind of file, and `<kind>.save` saves it, as ⌘S in its tab does
 * (`useFileDocument`'s keys, `fileFamily.historyActions`).
 */
function fileFamilyKind<T>(
  kind: DocumentKind & AssetKind & CreatableKind,
  documents: FileDocuments<T>,
  extra: Pick<DocumentKindSpec, 'readHolding'> = {},
): DocumentKindSpec {
  return { ...madeFamilyKind(kind, documents, extra), creates: kind }
}

/**
 * A kind held as forms that no « New » makes: made from another file of the project, as a model's
 * ragdoll asset is made from the model.
 */
function madeFamilyKind<T>(
  kind: DocumentKind & AssetKind,
  documents: FileDocuments<T>,
  extra: Pick<DocumentKindSpec, 'readHolding'> = {},
): DocumentKindSpec {
  const entries = () => documents.useEntries.getState().entries
  return {
    opens: [kind],
    action: `${kind}.save`,
    discard: path => documents.forget(path),
    held: () => Object.keys(entries()),
    dirty: {
      is: path => {
        const entry = documents.entryOf(path)
        return entry !== null && documents.isDirty(entry)
      },
      watch: listener => documents.useEntries.subscribe(listener),
    },
    read: path => documents.entryOf(path)?.value,
    move: (from, to) => documents.move(from, to),
    rewrite: (path, follow, written) => documents.rewrite(path, follow, written),
    reread: path => documents.reread(path),
    history: {
      store: documents.useEntries,
      jump: (path, applied) => documents.jump(path, applied),
      clear: path => documents.clearHistory(path),
    },
    ...extra,
  }
}

/** A script's held text read as its file: a data file's JSON parsed, a script's as it is. */
function heldCode(path: string): unknown {
  const text = heldCodeText(path)
  if (text === undefined) return undefined
  try {
    return documentOfText(text, path)
  } catch {
    // JSON being typed and not valid yet: what is read is the file.
    return undefined
  }
}

/** Whether the open scene is `path` and holds nothing its file lacks: one written from outside is read again. */
function rereadable(path: string): boolean {
  const scene = levelDocumentState(SCENE_DOCUMENT)
  return scene?.path === path && !isLevelDirty(scene) && !isSavingLevel(path)
}

/**
 * The paths level document `key` stores — the scene's, an avatar's —, followed as its file's were
 * (`follow`, its format's codec): one undo step, still saved when it was and `written` says its
 * file took the same rewrite.
 */
function rewriteLevelDocument(
  key: string,
  path: string,
  follow: <T>(held: T) => T,
  written: boolean,
): void {
  // Edited, or waiting behind another document's tab.
  const held = levelDocumentState(key)
  if (!held?.level || held.path !== path) return
  const next = follow(held.level)
  const parsed = next === held.level ? null : parseLevel(next)
  if (parsed?.ok) editLevelDocument(key, 'files.move', () => parsed.level, written)
}

export const DOCUMENT_KIND_SPECS: Record<DocumentKind, DocumentKindSpec> = {
  // The level's tab IS the open level: closing it closes the level, as a scene goes with its tab
  // in ADS — a game running in it first.
  level: {
    opens: ['level'],
    creates: 'level',
    action: 'level.save',
    // The scene stays open on what its file holds: nothing unsaved, a reload is not refused again.
    // The scene's own document, edited or waiting behind a model open as a scene.
    discard: path => {
      if (scenePathOf(useLevelStore.getState()) === path) revertLevelDocument(SCENE_DOCUMENT)
    },
    closed: () => {
      stopPlay()
      closeLevel()
    },
    held: () => {
      const path = scenePathOf(useLevelStore.getState())
      return path ? [path] : []
    },
    dirty: {
      is: path =>
        scenePathOf(useLevelStore.getState()) === path &&
        isDocumentDirty(useLevelStore.getState(), SCENE_DOCUMENT),
      watch: listener => useLevelStore.subscribe(listener),
    },
    read: path => {
      const scene = levelDocumentState(SCENE_DOCUMENT)
      return scene?.path === path && scene.level ? scene.level : undefined
    },
    move: (from, to) => {
      if (scenePathOf(useLevelStore.getState()) === from) moveLevelDocument(SCENE_DOCUMENT, to)
    },
    rewrite: (path, follow, written) => rewriteLevelDocument(SCENE_DOCUMENT, path, follow, written),
    reread: async path => {
      if (!rereadable(path)) return
      let level: Level
      try {
        level = await readLevelFile(path)
      } catch {
        // Broken or gone from outside: the scene stays as it is shown.
        return
      }
      if (rereadable(path)) openLevel(path, level)
    },
  },
  // Its tab rereads its file itself (`useCodeEditor`): without one, a script is held only unsaved.
  code: {
    opens: ['script', 'data', 'text'],
    creates: 'script',
    save: saveCodeFile,
    discard: discardCodeFile,
    held: heldCodePaths,
    dirty: { is: codeFileIsDirty, watch: onCodeModelsChange },
    read: heldCode,
    move: moveCodeModel,
    rewrite: (path, follow, written) => rewriteCodeModel(path, follow, written),
  },
  // A picture is painted in its tab (`ImageEditor`) and written back by `image.save` — a JPEG as
  // a PNG beside it, where its tab goes, a `.hdr` or `.exr` over itself, in floats; a film is
  // shown in a player, a KTX2 in the viewer (`ImageDocument`), and they hold nothing. A picture
  // is held while its tab is open; when its file moves, the stack, history, view and engine
  // follow it there.
  image: {
    opens: ['texture', 'video'],
    action: 'image.save',
    saves: isPaintedPicture,
    savesBeside: besideReason,
    discard: forgetCanvas,
    held: () => Object.keys(useCanvases.getState().entries),
    dirty: {
      is: path => isCanvasDirty(useCanvases.getState(), path),
      watch: listener => useCanvases.subscribe(listener),
    },
    move: movePicture,
    // Only a picture held for painting is read again (`rereadPicture`): a film holds nothing.
    reread: rereadPicture,
    heldIn: modelPicturesIn,
    fileOf: modelImageFile,
    history: {
      store: useCanvases,
      jump: canvasSteps.jump,
      handsOff,
      // What the steps held on the GPU goes with them (`canvasHosts.ts`).
      clear: path => canvasSteps.clear(path),
      // Its steps no action runs (`engines/canvas/commands.ts`): a stroke, a layer drawn on the
      // canvas, dragged or typed in, a guide pulled. Their ids name the operation after the kind,
      // `layer:add:<id>`; any other `layer:…` is a layer's edit.
      titles: {
        pixels: 'undoHistory.kinds.pixels',
        layer: 'undoHistory.kinds.layer',
        'layer:add': 'undoHistory.kinds.layerAdd',
        'layer:drag': 'undoHistory.kinds.layerMove',
        'layer:translate': 'undoHistory.kinds.layerMove',
        'layer:move': 'undoHistory.kinds.layerMove',
        'layer:text': 'undoHistory.kinds.layerText',
        'layer:caption-box': 'undoHistory.kinds.layerBox',
        guide: 'undoHistory.kinds.guide',
      },
    },
  },
  // A model open as a scene, and the retarget corrections its Animation mode makes to its
  // skeleton's profile: unsaved work of its tab both, written by its ⌘S (`model.save`); its tab
  // closed, its document and geometry go.
  model: {
    opens: ['model'],
    action: 'model.save',
    discard: path => {
      modelScenes.discard(path)
      profileEdits.forget(path)
    },
    move: (from, to) => {
      modelScenes.move(from, to)
      profileEdits.move(from, to)
    },
    reread: modelScenes.reread,
    closed: modelScenes.close,
    held: () => [
      ...new Set([...openPiecePaths('model'), ...Object.keys(useProfileEdits.getState().entries)]),
    ],
    dirty: {
      is: path => modelScenes.isDirty(path) || profileEdits.isDirty(path),
      watch: listener => followAll([useLevelStore, useProfileEdits], listener),
    },
    modeHistory: {
      mode: 'animation',
      history: {
        store: useProfileEdits,
        jump: jumpCharacter,
        clear: path => profileEdits.clearHistory(path),
      },
    },
  },
  // An avatar, its actors edited in the scene editor as a model's are, written back by `avatar.save`;
  // its tab closed, its document goes. What a game reads of it is its document, unsaved edits
  // included: Play spawns the avatar as it is shown.
  avatar: {
    opens: ['avatar'],
    creates: 'avatar',
    action: 'avatar.save',
    discard: avatarScenes.discard,
    closed: avatarScenes.close,
    held: () => openPiecePaths('avatar'),
    dirty: {
      is: avatarScenes.isDirty,
      watch: listener => useLevelStore.subscribe(listener),
    },
    read: heldAvatar,
    move: avatarScenes.move,
    rewrite: (path, follow, written) =>
      rewriteLevelDocument(avatarDocumentKey(path), path, follow, written),
    reread: avatarScenes.reread,
  },
  gui: {
    opens: ['gui'],
    creates: 'gui',
    action: 'gui.save',
    discard: forgetGui,
    held: () => Object.keys(useGuis.getState().entries),
    dirty: {
      is: path => isGuiDirty(useGuis.getState(), path),
      watch: listener => useGuis.subscribe(listener),
    },
    // One that did not open holds nothing of its file: what is read is the file.
    read: path => {
      const entry = guiEntryOf(path)
      return entry && !entry.trouble ? uiPayload(entry.state.document) : undefined
    },
    move: moveGui,
    rewrite: (path, follow, written) => rewriteGui(path, follow, written),
    reread: rereadGui,
    history: { store: useGuis, jump: jumpGui, clear: clearGuiHistory },
  },
  inputMap: fileFamilyKind('inputMap', inputMapDocuments),
  // What a model plays, by its graph (the engine's `animation.graph`), and a Level Sequence (its
  // `animation.sequence`): the animation's alone.
  animationGraph: {
    ...fileFamilyKind('animationGraph', animationGraphDocuments),
    module: 'animation',
  },
  levelSequence: { ...fileFamilyKind('levelSequence', sequenceDocuments), module: 'animation' },
  material: fileFamilyKind('material', materialDocuments, {
    // Held as it is read: an edit of it, or of a parent, then builds again what wears it
    // (`materialLive.ts`).
    readHolding: async path => (await materialDocuments.ensure(path)).value,
  }),
  // A particle system, edited and played in its tab: the particles' alone.
  particleSystem: { ...fileFamilyKind('particleSystem', particleDocuments), module: 'particles' },
  dataTable: fileFamilyKind('dataTable', dataTableDocuments),
  // A sky to hang behind a scene, the sky module's backdrop: the sky's alone.
  skybox: { ...fileFamilyKind('skybox', skyboxDocuments), module: 'sky' },
  hlodLayer: fileFamilyKind('hlodLayer', hlodLayerDocuments),
  // A model's ragdoll, edited and simulated in its tab: the physics' alone.
  ragdollAsset: { ...madeFamilyKind('ragdollAsset', ragdollAssetDocuments), module: 'physics' },
  // A sound's edits are written by « Appliquer », or as a new file where the source cannot be. A
  // take stores no path, and no game reads it: what is heard is the file. Its tab plays the sound:
  // the audio's alone, the file listed and kept without it.
  audio: {
    module: 'audio',
    opens: ['audio'],
    save: saveAudio,
    savesBeside: path => (soundSavesBeside(path) ? 'format' : null),
    discard: path => audioEdits.forget(path),
    held: () => audioEdits.paths(),
    dirty: {
      is: path => audioEdits.isDirty(path),
      watch: listener => useAudioEdits.subscribe(listener),
    },
    move: (from, to) => audioEdits.move(from, to),
    history: {
      store: useAudioEdits,
      jump: (path, applied) => audioEdits.jump(path, applied),
      clear: path => audioEdits.clearHistory(path),
    },
  },
}

/** The project file a document of `kind` at `path` is held in: itself, unless its kind says another. */
export const documentFileOf = (kind: DocumentKind, path: string): string =>
  DOCUMENT_KIND_SPECS[kind].fileOf?.(path) ?? path

/** Whether a document holds work its file lacks, as its kind tells: what a close asks about. */
export const holdsUnsavedWork = ({ kind, path }: HeldDocument): boolean =>
  DOCUMENT_KIND_SPECS[kind].dirty?.is(path) === true

/**
 * Whether a document is held in another file (an image a model carries): it has no file of its
 * own to rename or to trash, that file being another's.
 */
export const isHeldElsewhere = (kind: DocumentKind, path: string): boolean =>
  documentFileOf(kind, path) !== path

/** The kind a file of the project opens as, or null for one no tab opens. */
function kindOfFile(path: string): DocumentKind | null {
  // A `.exr` is no texture to the project (`isSkyPicture`), yet the image editor paints it.
  if (isFloatPicture(path)) return 'image'
  const asset = assetKindOf(path)
  return DOCUMENT_KINDS.find(kind => DOCUMENT_KIND_SPECS[kind].opens?.includes(asset)) ?? null
}

/** What a drop beside the tabs can open: the files a kind has a tab for. */
export const OPENABLE: readonly AssetKind[] = DOCUMENT_KINDS.flatMap(
  kind => DOCUMENT_KIND_SPECS[kind].opens ?? [],
)

/** The engine module the tab `path` opens in is of; undefined for one of none, or no tab. */
export function fileModuleOf(path: string): string | undefined {
  const kind = kindOfFile(path)
  return kind ? DOCUMENT_KIND_SPECS[kind].module : undefined
}

/**
 * What a double-click on a file of the Content Browser opens: its tab, in front, answered by its
 * kind (null when no tab opens it). A level replaces the open one through `level.open`, which
 * settles its unsaved work first: it never opens here. Refused, saying where it is switched back
 * on, for a file of a module the project switched off.
 */
export function openFile(path: string): Exclude<DocumentKind, 'level'> | null {
  const kind = kindOfFile(path)
  if (!kind || kind === 'level') return null
  const off = moduleOffRefusal(DOCUMENT_KIND_SPECS[kind].module)
  if (off) throw new RefusalForPerson(off.error, off.toPerson)
  const scenes = kind === 'model' ? modelScenes : kind === 'avatar' ? avatarScenes : null
  // A model or an avatar is opened as `model.open` and `avatar.open` open it, its reading the one
  // its tab asks for (`sceneDocument` shares it): told an opening once read. Not waited for: one
  // that cannot be read says so in its tab and in the log, as before.
  if (scenes) void openLoadedDocument(kind, path, () => scenes.open(path)).catch(() => undefined)
  else openDocument(kind, path)
  return kind
}

/**
 * What a game reads of `path` while the editor holds it, unsaved edits included — what Play runs
 * and the viewport shows (`editorAssets.read`); undefined when nothing holds it.
 */
export async function heldDocument(path: string): Promise<unknown> {
  const kind = kindOfFile(path)
  if (!kind) return undefined
  const { read, readHolding } = DOCUMENT_KIND_SPECS[kind]
  return readHolding ? readHolding(path) : read?.(path)
}

/** A file some kind holds a document for, with that kind and its description. */
type HeldPath = { kind: DocumentKind; path: string; spec: DocumentKindSpec }

/**
 * Every file the editor holds a document for, kind by kind, a tab open on it or not: what the
 * unsaved list, a move, the References and another project's opening walk.
 */
export function heldPaths(): HeldPath[] {
  return DOCUMENT_KINDS.flatMap(kind => {
    const spec = DOCUMENT_KIND_SPECS[kind]
    return (spec.held?.() ?? []).map(path => ({ kind, path, spec }))
  })
}

/**
 * Every document the editor holds, by path, as it holds it: what the References read before the
 * files — a held document is its file, or newer.
 */
export function heldDocuments(): ReadonlyMap<string, unknown> {
  const found = new Map<string, unknown>()
  for (const { path, spec } of heldPaths()) {
    const value = spec.read?.(path)
    if (value !== undefined) found.set(path, value)
  }
  return found
}

let started = false

/** The rereads under way, by path: what an action that wrote a held file waits for. */
const rereading = new Map<string, Promise<void>>()

/** Once what holds `path` has read again the file just written — at once when nothing does. */
export const rereadSettled = (path: string): Promise<void> =>
  rereading.get(path) ?? Promise.resolve()

/**
 * `rereadSettled(path)` waits for `reread` too, beside what it waits for already. The file is
 * written by then: a reader that fails is told to the log, and fails no write.
 */
export function holdReread(path: string, reread: Promise<void>): void {
  const told = reread.catch(error => writeLog('warning', 'files', `${path}: ${messageOf(error)}`))
  const settled = Promise.all([rereading.get(path), told]).then(() => undefined)
  rereading.set(path, settled)
  void settled.then(() => {
    if (rereading.get(path) === settled) rereading.delete(path)
  })
}

/**
 * What holds documents across tabs, wired once: a file written from outside is read again in
 * whatever holds it, its tab mounted or not, and another project lets go of the last one's.
 */
export function startDocumentKinds(): void {
  if (started) return
  started = true
  onFileChange(({ kind, path }) => {
    if (kind !== 'write') return
    const opens = kindOfFile(path)
    // Each `reread` lets go at once of a file it does not hold.
    const reread = opens ? DOCUMENT_KIND_SPECS[opens].reread?.(path) : undefined
    if (reread) holdReread(path, reread)
    for (const kind of DOCUMENT_KINDS) {
      const { heldIn, reread: again } = DOCUMENT_KIND_SPECS[kind]
      for (const held of heldIn?.(path) ?? []) if (again) holdReread(held, again(held))
    }
  })
  onProjectChange(() => {
    for (const { path, spec } of heldPaths()) spec.discard?.(path)
  })
}
