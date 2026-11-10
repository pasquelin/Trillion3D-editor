import type { CommandId } from '@shared/domain/command'
import { ANIMATION_GRAPH_EXTENSION } from '@shared/domain/animationGraph'
import type { FolderRole } from '@shared/domain/folderRole'
import { INPUT_MAP_EXTENSION } from '@shared/domain/inputMap'
import { DEFAULT_UI_TEMPLATE } from '@shared/domain/uiTemplates'
import { DATA_TABLE_EXTENSION } from '@/model/dataTable'
import { FOLIAGE_TYPE_EXTENSION } from '@/model/foliageAsset'
import { HLOD_LAYER_EXTENSION } from '@/model/hlodLayer'
import { idsOf } from '@/model/templateFamily'
import { MATERIAL_EXTENSION } from '@/model/materialAsset'
import { PAWN_EXTENSION } from '@/model/pawn'
import { PARTICLE_SYSTEM_EXTENSION } from '@/model/particleSystem'
import { GUI_EXTENSION, SCENE_EXTENSION, SKYBOX_EXTENSION } from '@/model/project'
import { SEQUENCE_EXTENSION } from '@/model/sequence'
import { DEFAULT_SCRIPT_TEMPLATE } from '@/templates/scripts'

/**
 * What the editor can make in an open project — ADS's `CREATABLES`, on the editor's kinds. A
 * control map and an animation graph are ADS's two file views, which ADS makes from its starting
 * points (`createInputMapFromPreset`, `seedTemplateFiles`); here they are made where every other
 * document is.
 */
export type CreatableKind =
  | 'level'
  | 'gui'
  | 'inputMap'
  | 'animationGraph'
  | 'levelSequence'
  | 'foliageType'
  | 'skybox'
  | 'texture'
  | 'material'
  | 'particleSystem'
  | 'dataTable'
  | 'hlodLayer'
  | 'pawn'
  | 'script'

/**
 * What the « Nouveau document » window makes: a document of the project, or the project itself —
 * which ADS makes from the button pinned over the column, and the editor from a form in the pane.
 */
export type NewKind = CreatableKind | 'project'

/**
 * What a new scene or project opens on when nobody picks — ADS's `DEFAULT_SCENE_TEMPLATE`: lit,
 * floored and framed, where `empty` would open on a scene one has to furnish before seeing it.
 */
const DEFAULT_SCENE_TEMPLATE = 'basic'

/**
 * The action a kind is made by — the very call an agent makes —, the input field its starting
 * point goes in, and the one it opens on when nobody picks.
 */
type Creation = {
  action: string
  field: 'template' | 'preset'
  start: string
  /** The file names what the game reads it as: left unnamed, it takes its starting point's id. */
  namedByTemplate?: true
}

type KindFacts = {
  /** What the file name ends in, drawn beside the name field. */
  extension: string
  /** The role whose folder the picker opens on when nothing was pointed at. */
  role: FolderRole
  /** Its files are of this kind only under that folder: a `.gltf` is a model anywhere else. */
  staysInRole?: true
  /** The keyboard command File › New file ▸ carries for it, whose help is the row's tooltip. */
  command: CommandId
  create: Creation
}

/**
 * The kinds table. Its ORDER is ADS's rail: the 3D space's scene and interface, then its control
 * maps and animations (the `input` and `animations` roles serve that space too), then code.
 */
const KINDS: Record<CreatableKind, KindFacts> = {
  level: {
    extension: SCENE_EXTENSION,
    role: 'scenes',
    command: 'level.new',
    create: { action: 'level.create', field: 'template', start: DEFAULT_SCENE_TEMPLATE },
  },
  gui: {
    extension: GUI_EXTENSION,
    role: 'gui',
    command: 'gui.new',
    create: { action: 'gui.create', field: 'template', start: DEFAULT_UI_TEMPLATE },
  },
  // The character's: ADS's first PLAYED context, and what a template lays down most often.
  inputMap: {
    extension: INPUT_MAP_EXTENSION,
    role: 'input',
    command: 'inputMap.new',
    create: {
      action: 'inputMap.create',
      field: 'preset',
      start: 'character',
      namedByTemplate: true,
    },
  },
  animationGraph: {
    extension: ANIMATION_GRAPH_EXTENSION,
    role: 'animations',
    command: 'animationGraph.new',
    create: { action: 'animationGraph.create', field: 'preset', start: 'character' },
  },
  // ADS's montage format, `.otio`, in the editor's own role: ADS's video role holds its montages.
  levelSequence: {
    extension: SEQUENCE_EXTENSION,
    role: 'sequences',
    command: 'levelSequence.new',
    create: { action: 'levelSequence.create', field: 'template', start: 'cinematic' },
  },
  // A foliage type, the asset the Foliage mode's palette holds.
  foliageType: {
    extension: FOLIAGE_TYPE_EXTENSION,
    role: 'models',
    command: 'foliageType.new',
    create: { action: 'foliage.createTypeAsset', field: 'template', start: 'default' },
  },
  // ADS's skyboxes role and format. Made from nothing, as ADS's: no starting point to pick.
  skybox: {
    extension: SKYBOX_EXTENSION,
    role: 'skyboxes',
    staysInRole: true,
    command: 'skybox.new',
    create: { action: 'skybox.create', field: 'template', start: '' },
  },
  // A picture to paint — a texture, a sky's panorama, a map a material reads —, opened in the
  // image editor. Its file is a PNG, under the pictures' role.
  texture: {
    extension: '.png',
    role: 'image',
    command: 'image.new',
    create: { action: 'image.create', field: 'template', start: 'texture' },
  },
  // ADS's materials role and format: a material, or a material instance.
  material: {
    extension: MATERIAL_EXTENSION,
    role: 'materials',
    command: 'material.new',
    create: { action: 'material.create', field: 'template', start: 'default' },
  },
  // A particle system: the effects of the 3D space, in the editor's own `effects` role.
  particleSystem: {
    extension: PARTICLE_SYSTEM_EXTENSION,
    role: 'effects',
    command: 'particleSystem.new',
    create: { action: 'particleSystem.create', field: 'template', start: 'fire' },
  },
  // A data table: named rows and typed columns, in the editor's own `data` role.
  dataTable: {
    extension: DATA_TABLE_EXTENSION,
    role: 'data',
    command: 'dataTable.new',
    create: { action: 'dataTable.create', field: 'template', start: 'empty' },
  },
  // An HLOD layer: the recipe of the stand-in far objects become, in the editor's own `hlod` role.
  hlodLayer: {
    extension: HLOD_LAYER_EXTENSION,
    role: 'hlod',
    command: 'hlodLayer.new',
    create: { action: 'hlodLayer.create', field: 'template', start: 'merged' },
  },
  // A pawn, what the player plays, in the editor's own `pawns` role. Made empty — a root, its arm
  // and camera —, or from an actor of the scene by `pawn.create`: no starting point to pick.
  pawn: {
    extension: PAWN_EXTENSION,
    role: 'pawns',
    command: 'pawn.new',
    create: { action: 'pawn.create', field: 'template', start: '' },
  },
  script: {
    extension: '.ts',
    role: 'code',
    command: 'script.new',
    create: { action: 'script.create', field: 'template', start: DEFAULT_SCRIPT_TEMPLATE },
  },
}

/** Derived from the table, never relisted: a kind added there is offered everywhere at once. */
export const CREATABLES: readonly CreatableKind[] = idsOf(KINDS)

export const kindFacts = (kind: CreatableKind): KindFacts => KINDS[kind]

/**
 * What a folder of `role` is for, read off the kinds table: a folder of no role takes them all,
 * so nothing is out of reach, and a role of files only brought in (sounds, films) takes none.
 */
export const creatablesOfRole = (role: FolderRole | null): readonly CreatableKind[] =>
  role === null ? CREATABLES : CREATABLES.filter(kind => KINDS[kind].role === role)

/** How a project is made: on a scene template, as a level is. */
const PROJECT_CREATION: Creation = {
  action: 'project.create',
  field: 'template',
  start: DEFAULT_SCENE_TEMPLATE,
}

export const creationOf = (kind: NewKind): Creation =>
  kind === 'project' ? PROJECT_CREATION : KINDS[kind].create

/**
 * What to offer from where one stands, likeliest first: the kind of the document in front, then
 * the rest in the table's order. All of them, always — the order is a courtesy, never a filter.
 */
export function creatablesFor(surface: CreatableKind | null): readonly CreatableKind[] {
  if (surface === null) return CREATABLES
  return [surface, ...CREATABLES.filter(kind => kind !== surface)]
}

/** What the window is opened on: everything it is handed, read fresh at each opening. */
export type NewDocumentAsk = {
  /** The kind a caller named — a row of File › New file ▸ — or `null` for the likeliest one. */
  kind: NewKind | null
  /** The kind of the document in front, which orders the column. */
  surface: CreatableKind | null
  /** The folder the Content Browser pointed at, or `null` to open on the kind's own. */
  picked: string | null
}
