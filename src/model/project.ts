import { z } from 'zod'
import { ANIMATION_GRAPH_EXTENSION } from '@shared/domain/animationGraph'
import type { PathChange } from '@shared/domain/fileOp'
import { isUnder } from '@shared/domain/folder'
import { DEFAULT_ROLE_PATHS, type FolderRole } from '@shared/domain/folderRole'
import { INPUT_MAP_EXTENSION } from '@/runtime/inputMap'
import { basename, extname, joinPath, normalizePath, type FileSystem } from '@/vfs/types'
import { isCompiledManifest, isKeptOriginal } from './compiledModel'
import { DATA_TABLE_EXTENSION } from './dataTable'
import { FOLIAGE_TYPE_EXTENSION } from './foliageAsset'
import { GameMode } from './gameMode'
import { HLOD_LAYER_EXTENSION } from './hlodLayer'
import { PAWN_EXTENSION } from './pawn'
import { PHYSICS_ASSET_EXTENSION } from './physicsAsset'
import { MATERIAL_EXTENSION } from './materialAsset'
import { PARTICLE_SYSTEM_EXTENSION } from './particleSystem'
import { EngineSettings, JsonValue } from './level'
import { SEQUENCE_EXTENSION } from './sequence'
import { ProjectAudio } from './sound'
import { FLOAT_PICTURE_EXTENSIONS } from '@shared/domain/floatPicture'

/**
 * A project is a folder, laid out as AI Desktop Studio lays one: `.project.json` at the root and,
 * beside it, one folder per role — `Scenes`, `Scripts`, `Images`, `Models`… — each carrying the
 * marker that says what it is for (`shared/domain/folderRole.ts`), so a folder renamed or moved
 * in the Finder goes on serving. The same folder is what the zip export carries and what a folder
 * on disk holds, so a project moves between OPFS, a disk folder, a zip and ADS unchanged.
 */

/**
 * The project's manifest, with ADS's name (`MANIFEST_FILE`): dotted, so no listing shows it and no
 * gesture moves it — it says what the folder is, and is not the user's to arrange.
 */
export const PROJECT_FILE = '.project.json'

/** What projects made before carry (ADS's `LEGACY_MANIFEST_FILE`): read, then moved to the above. */
export const LEGACY_PROJECT_FILE = 'project.json'

/** Where the project in `fs` keeps its manifest: ADS's name, else the name it had before. */
export async function manifestPathIn(fs: FileSystem): Promise<string | null> {
  if (await fs.stat(PROJECT_FILE)) return PROJECT_FILE
  return (await fs.stat(LEGACY_PROJECT_FILE)) ? LEGACY_PROJECT_FILE : null
}

export const TRASH = '.trash'

/** A game interface, as AI Desktop Studio names one: `HUD.ui.json`. */
export const GUI_EXTENSION = '.ui.json'

/** A scene: `Main.scene.json`. */
export const SCENE_EXTENSION = '.scene.json'

/**
 * A sky: `Dusk.gltf`, in the folder of the skyboxes role. ADS's own format, which a model's file
 * shares: only the folder tells them apart here (`assetKindOf`).
 */
export const SKYBOX_EXTENSION = '.gltf'

/**
 * The editor's documents, each a two-dot extension: cut at the last dot, a copy of
 * `character.input.json` came out `character.input 2.json`, which reads as data.
 */
export const DOCUMENT_EXTENSIONS: readonly string[] = [
  SCENE_EXTENSION,
  GUI_EXTENSION,
  INPUT_MAP_EXTENSION,
  ANIMATION_GRAPH_EXTENSION,
  FOLIAGE_TYPE_EXTENSION,
  PARTICLE_SYSTEM_EXTENSION,
  DATA_TABLE_EXTENSION,
  HLOD_LAYER_EXTENSION,
  PHYSICS_ASSET_EXTENSION,
  PAWN_EXTENSION,
]

/** Where game data (`.json`) starts: the editor's `data` role, which ADS has no place for. */
export const DATA_FOLDER = DEFAULT_ROLE_PATHS.data

/**
 * The role folders every project holds, each marked: laid when it is made, and laid again where
 * one is missing when it opens (`layProjectRoles`), so no kind waits for its first file to have a
 * folder to be looked for in. ADS's `video` is not among them: the editor has no montage — its
 * sequences have a role of their own — and it is laid at the first video imported or generated.
 */
export const PROJECT_ROLES: readonly FolderRole[] = [
  'scenes',
  'models',
  'image',
  'materials',
  'skyboxes',
  'animations',
  'audio',
  'gui',
  'input',
  'code',
  'sequences',
  'effects',
  'terrain',
  'data',
  'hlod',
]

export const Project = z.object({
  format: z.literal('t3d-project'),
  version: z.literal(1),
  id: z.string(),
  name: z.string().min(1),
  description: z.string(),
  /** The scene the game starts on. The key keeps its name: it is the file format. */
  startLevel: z.string(),
  /** The Game mode panel's project part: what every scene plays with unless it says otherwise. */
  game: GameMode.optional(),
  created: z.number(),
  /** The template it was made from, for the record. */
  template: z.string(),
  /** Project Settings > Engine: the world settings every scene starts from. */
  engine: EngineSettings.optional(),
  /** Project Settings > Compiler: default options of the model compiler (`COMPILER_OPTIONS_SCHEMA`). */
  compiler: z.record(z.string(), JsonValue).optional(),
  /** Project Settings > Editor. */
  editor: z
    .object({
      autosaveSeconds: z.number().min(0).optional(),
      /** The scene the editor opens the project on; absent, the last one opened in this browser. */
      startLevel: z.string().optional(),
    })
    .optional(),
  /** Project Settings > Audio: the sound classes, applied in the editor, in play and in the game. */
  audio: ProjectAudio.optional(),
})
export type Project = z.infer<typeof Project>

export type AssetKind =
  | 'level'
  | 'script'
  | 'texture'
  | 'model'
  | 'audio'
  /** A film (`.mp4`, `.webm`…), ADS's `video` type: shown in a player, or hung in a sky. */
  | 'video'
  | 'data'
  | 'text'
  | 'gui'
  /** A control map (`.input.json`), ADS's `inputMap` file view. */
  | 'inputMap'
  /** An animation graph (`.anim.json`), ADS's `animationGraph` file view. */
  | 'animationGraph'
  /** A Level Sequence (`.otio`), the Sequencer's cinematic: ADS's montage format. */
  | 'levelSequence'
  /** A FoliageType asset (`.foliage.json`): a foliage type every scene's palette can hold. */
  | 'foliageType'
  /** A material or a material instance (`.mtlx`, MaterialX): what a mesh wears. */
  | 'material'
  /** A particle system (`.particles.json`): its emitters, which an effect actor plays. */
  | 'particleSystem'
  /** A data table (`.table.json`): named rows and typed columns, which scripts read. */
  | 'dataTable'
  /** A sky (`.gltf` in the skyboxes role's folder): its picture, its sun and its grading. */
  | 'skybox'
  /** An HLOD layer (`.hlod.json`): the recipe of the stand-in far objects become. */
  | 'hlodLayer'
  /** A physics asset (`.physics.json`): a skinned model's ragdoll, a capsule and a joint a bone. */
  | 'physicsAsset'
  /** A pawn (`.pawn.json`): what the player plays, its actors edited as a scene of their own. */
  | 'pawn'
  | 'other'

/**
 * The role whose folder files each kind — ADS's roles, and the editor's own. Text and loose files
 * have none: they go to the project root.
 */
export const KIND_ROLES: Partial<Record<AssetKind, FolderRole>> = {
  level: 'scenes',
  script: 'code',
  texture: 'image',
  model: 'models',
  audio: 'audio',
  video: 'video',
  data: 'data',
  gui: 'gui',
  inputMap: 'input',
  animationGraph: 'animations',
  // ADS's `.otio`, in a role of its own: ADS's video role holds its films and montages, and here
  // the films alone.
  levelSequence: 'sequences',
  // Beside the models it draws: a foliage type is kept by its mesh.
  foliageType: 'models',
  // ADS's materials role, whose documents are `.mtlx` too.
  material: 'materials',
  particleSystem: 'effects',
  dataTable: 'data',
  skybox: 'skyboxes',
  hlodLayer: 'hlod',
  // Beside the models it is the ragdoll of, as a skeletal mesh's physics asset is.
  physicsAsset: 'models',
  pawn: 'pawns',
}

/**
 * The one list of each kind's file formats: what the importer files, the pickers offer, the
 * Content Browser shows and filters, the export ships and the compiler takes all read these.
 */
/** The pictures a page decodes — what an `<img>` shows and the image editor paints. */
export const DECODED_PICTURE_EXTENSIONS: readonly string[] = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
]
/**
 * Whether a file is one of those: its own picture in the Content Browser, painted by the image
 * editor. A film or a KTX2 is shown, not edited.
 */
export const isDecodedPicture = (path: string): boolean =>
  DECODED_PICTURE_EXTENSIONS.includes(extname(path))
/**
 * Whether a file is a picture of floats — a `.hdr` or a `.exr` sky — which the image editor paints
 * in floats (`CanvasState.depth`) and saves back as it was. Not a picture the page decodes: its
 * thumbnail is drawn, and an `.exr` is no texture to the rest of the project (`isSkyPicture`).
 */
export const isFloatPicture = (path: string): boolean =>
  FLOAT_PICTURE_EXTENSIONS.includes(extname(path))
/** Whether the image editor paints a file: a picture the page decodes, or one of floats. */
export const isPaintedPicture = (path: string): boolean =>
  isDecodedPicture(path) || isFloatPicture(path)
const IMAGE_EXTENSIONS = [...DECODED_PICTURE_EXTENSIONS, '.ktx2', '.hdr']
/** What the model compiler reads (docs/compiler/input-formats.md of the engine). */
export const MODEL_EXTENSIONS = [
  '.gltf',
  '.glb',
  '.fbx',
  '.obj',
  '.usd',
  '.usda',
  '.usdc',
  '.usdz',
  '.abc',
  '.blend',
  '.ma',
  '.unity',
  '.prefab',
  '.unitypackage',
  '.zip',
]
/** What the browser decodes into a sound. */
export const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.ogg', '.m4a', '.flac', '.aac', '.opus']
/** ADS's `video` extensions (`fileRole.ts`): `.webm` is a film there, whatever it may hold. */
export const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v']
const SCRIPT_EXTENSIONS = ['.ts', '.js']
const TEXT_EXTENSIONS = ['.md', '.txt', '.html', '.css', '.csv']

/** Where the open project keeps its skies: a `.gltf` under it is a sky, any other one a model. */
let skyboxFolder = DEFAULT_ROLE_PATHS.skyboxes

/**
 * The role's folder as the project store has found it, marker and all: this module reads no store,
 * and the folder may be renamed or moved in the Finder and go on serving.
 */
export function followSkyboxFolder(folder: string): void {
  skyboxFolder = folder
}

/**
 * Where a move has just taken that folder, ahead of the roles being read again: what follows a move
 * reads kinds in between, and a sky of the moved folder has to read as one there.
 */
export function moveSkyboxFolder(changes: readonly PathChange[]): void {
  const moved = changes.find(
    ({ from }) => from && (skyboxFolder === from || isUnder(skyboxFolder, from)),
  )
  if (moved?.to && !isUnder(moved.to, TRASH))
    skyboxFolder = `${moved.to}${skyboxFolder.slice(moved.from.length)}`
}

/** Whether a project path names a scene. */
export const isScenePath = (path: string): boolean => assetKindOf(path) === 'level'

/** What a file is, read from its name: the Content Browser's icon, what a double-click opens. */
export function assetKindOf(path: string): AssetKind {
  const lower = path.toLowerCase()
  if (lower.endsWith(SCENE_EXTENSION)) return 'level'
  if (lower.endsWith(GUI_EXTENSION)) return 'gui'
  if (lower.endsWith(INPUT_MAP_EXTENSION)) return 'inputMap'
  if (lower.endsWith(ANIMATION_GRAPH_EXTENSION)) return 'animationGraph'
  if (lower.endsWith(SEQUENCE_EXTENSION)) return 'levelSequence'
  if (lower.endsWith(FOLIAGE_TYPE_EXTENSION)) return 'foliageType'
  if (lower.endsWith(MATERIAL_EXTENSION)) return 'material'
  if (lower.endsWith(PARTICLE_SYSTEM_EXTENSION)) return 'particleSystem'
  if (lower.endsWith(DATA_TABLE_EXTENSION)) return 'dataTable'
  if (lower.endsWith(HLOD_LAYER_EXTENSION)) return 'hlodLayer'
  if (lower.endsWith(PHYSICS_ASSET_EXTENSION)) return 'physicsAsset'
  if (lower.endsWith(PAWN_EXTENSION)) return 'pawn'
  if (isCompiledManifest(lower)) return 'model'
  const ext = extname(lower)
  if (ext === SKYBOX_EXTENSION && isUnder(path, skyboxFolder)) return 'skybox'
  if (SCRIPT_EXTENSIONS.includes(ext)) return 'script'
  if (IMAGE_EXTENSIONS.includes(ext)) return 'texture'
  if (MODEL_EXTENSIONS.includes(ext)) return 'model'
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio'
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video'
  if (ext === '.json') return 'data'
  if (TEXT_EXTENSIONS.includes(ext)) return 'text'
  return 'other'
}

/**
 * A file the model compiler reads: a model's source, never what it made of one, never a sky, never
 * the copy a model keeps of its source.
 */
export const isModelSource = (path: string): boolean =>
  MODEL_EXTENSIONS.includes(extname(path)) &&
  assetKindOf(path) !== 'skybox' &&
  !isKeptOriginal(path)

/**
 * A file a sound can be read from when something names it. A `.webm` reads as a film, as ADS reads
 * it, but one holding only sound goes on playing where a script or an Ambient Sound already names it.
 */
export const isSoundPath = (path: string): boolean =>
  assetKindOf(path) === 'audio' || extname(path) === '.webm'

/** A script the game runs: a declaration file (`.d.ts`) is code to read, never to run. */
export const isScriptPath = (path: string): boolean =>
  assetKindOf(path) === 'script' && !path.toLowerCase().endsWith('.d.ts')

/** A file name a user or an agent typed, made safe for every store: no separators, no dots first. */
export function safeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/^\.+/, '')
  return cleaned || 'Untitled'
}

/** The name a compile gives the model of `source`, its folder's: `Lamp` for `Models/Lamp.glb`. */
export const sourceModelName = (source: string): string =>
  safeFileName(basename(source).replace(/\.[^.]+$/, ''))

/** The document extension `name` ends with, as it is spelt there — `.ui.json` — or null. */
export function documentExtensionOf(name: string): string | null {
  const lower = name.toLowerCase()
  const found = DOCUMENT_EXTENSIONS.find(one => lower.endsWith(one) && name.length > one.length)
  return found ? name.slice(-found.length) : null
}

/** `character` for `Controls/character.input.json`: what a document is called, and its id. */
export function documentStemOf(path: string): string {
  const name = basename(path)
  const extension = documentExtensionOf(name)
  return extension ? name.slice(0, -extension.length) : name
}

// An empty suffix is no suffix: `slice(0, -0)` would cut the whole text, as a folder's name asks.
const withoutSuffix = (text: string, suffix: string): string =>
  suffix && text.toLowerCase().endsWith(suffix) ? text.slice(0, -suffix.length) : text

/** Where a document named `name` goes in `folder`: its name made safe, its extension once. */
export function documentPathFor(name: string, folder: string, extension: string): string {
  const stem = withoutSuffix(withoutSuffix(safeFileName(name), extension), '.json')
  return joinPath(normalizePath(folder), `${stem}${extension}`)
}
