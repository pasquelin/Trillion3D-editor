import {
  mdiCodeBraces,
  mdiChessAvatar,
  mdiCodeJson,
  mdiCreation,
  mdiCubeOutline,
  mdiCubeScan,
  mdiFileOutline,
  mdiGamepadVariantOutline,
  mdiImageOutline,
  mdiLayersTripleOutline,
  mdiHumanHandsup,
  mdiMovieOpenOutline,
  mdiPanoramaVariantOutline,
  mdiRun,
  mdiSprout,
  mdiTableLarge,
  mdiTextureBox,
  mdiTextBoxOutline,
  mdiVectorTriangle,
  mdiVideoOutline,
  mdiViewDashboardOutline,
  mdiVolumeHigh,
} from '@mdi/js'
import { FOLDER_ROLES, type FolderRole, type RoleFolders } from '@shared/domain/folderRole'
import { KIND_ROLES, type AssetKind } from '@/model/project'
import type { EntryKind } from './fileOps'

/**
 * The glyph of the folder that serves each kind — ADS's `roleIcon` on the editor's roles: levels
 * are its scenes, scripts its code, textures its images. Data, a role of the editor's own, keeps
 * the JSON braces; text and other are never a section, and only complete the table.
 */
export const KIND_ICON: Record<AssetKind, string> = {
  level: mdiCubeScan,
  script: mdiCodeBraces,
  texture: mdiImageOutline,
  model: mdiVectorTriangle,
  audio: mdiVolumeHigh,
  // ADS's video role.
  video: mdiVideoOutline,
  data: mdiCodeJson,
  text: mdiTextBoxOutline,
  gui: mdiViewDashboardOutline,
  // ADS's `input` role, and the runner its `animations` role shares with an animation asset.
  inputMap: mdiGamepadVariantOutline,
  animationGraph: mdiRun,
  // ADS's cinematic glyph (its « Cinématique » scene and its film render): a sequence starts as one.
  levelSequence: mdiMovieOpenOutline,
  // The Foliage mode's glyph: what the asset is for.
  foliageType: mdiSprout,
  // ADS's materials space glyph.
  material: mdiTextureBox,
  // The effect actor's glyph: what the system is played as.
  particleSystem: mdiCreation,
  // After `data`: the first kind of a role is the one its folder wears (`KIND_OF_ROLE`).
  dataTable: mdiTableLarge,
  // ADS's skyboxes role.
  skybox: mdiPanoramaVariantOutline,
  // Stacked layers: each layer builds the one above it, farther.
  hlodLayer: mdiLayersTripleOutline,
  physicsAsset: mdiHumanHandsup,
  // The piece a player moves on the board.
  avatar: mdiChessAvatar,
  other: mdiFileOutline,
}

/**
 * Its hue — ADS's `roleInk`, one per kind: where ADS's 3D yellow inked six kinds, a scene keeps it
 * and each other wears its own (`editor.css`). The folder, the file, the « Nouveau document »
 * window, the menus and the filters all read this table, so a kind wears one colour everywhere.
 */
export const KIND_INK: Record<AssetKind, string> = {
  level: 'text-domain-3d',
  script: 'text-domain-code',
  texture: 'text-domain-image',
  model: 'text-domain-model',
  audio: 'text-domain-audio',
  video: 'text-domain-video',
  data: 'text-domain-data',
  text: 'text-muted',
  gui: 'text-domain-gui',
  inputMap: 'text-domain-input',
  animationGraph: 'text-domain-animation',
  levelSequence: 'text-domain-sequences',
  foliageType: 'text-domain-foliage',
  material: 'text-domain-materials',
  particleSystem: 'text-domain-effects',
  dataTable: 'text-domain-data',
  skybox: 'text-domain-skyboxes',
  // The models' hue: a layer is the stand-in of the models it gathers.
  hlodLayer: 'text-domain-model',
  physicsAsset: 'text-domain-model',
  // The controls' hue: an avatar is what they drive.
  avatar: 'text-domain-input',
  other: 'text-muted',
}

/** The kind each role's folder serves: `KIND_ROLES` read backwards. */
const KIND_OF_ROLE = new Map<FolderRole, AssetKind>(
  FOLDER_ROLES.flatMap(role => {
    // `as`: `Object.keys` widens the keys to `string`, and the table is keyed by `AssetKind`.
    const kind = (Object.keys(KIND_ICON) as AssetKind[]).find(one => KIND_ROLES[one] === role)
    return kind ? [[role, kind]] : []
  }),
)

/**
 * The kind a folder serves, which inks its glyph: the role its marker gives it — ADS's
 * `useRoleOfFolder`, so a role's folder renamed in the Finder keeps its colour.
 */
export function sectionOf(folder: string, roles: RoleFolders): AssetKind | undefined {
  const role = FOLDER_ROLES.find(one => roles[one] === folder)
  return role && KIND_OF_ROLE.get(role)
}

/**
 * What opens as a document of its own, with the glyph of its space: ADS files a scene and an
 * interface under 3D, a script under Code. Everything else is a plain file.
 */
const DOCUMENT_FACES: Partial<Record<EntryKind, { icon: string }>> = {
  level: { icon: mdiCubeOutline },
  gui: { icon: mdiCubeOutline },
  script: { icon: mdiCodeBraces },
  // The Sequence editor's, in the glyph of its kind; a film file has its own.
  levelSequence: { icon: mdiMovieOpenOutline },
  // ADS's skyboxes space.
  skybox: { icon: mdiPanoramaVariantOutline },
}

export const documentFace = (kind: EntryKind) => DOCUMENT_FACES[kind]

/** Files of no section, which ADS's `domainInk` leaves uninked. Data has one: its role's. */
const UNINKED: ReadonlySet<AssetKind> = new Set(['text', 'other'])

/** A file's hue, a document's as a plain file's: its kind's, none for what is of no section. */
export const fileInk = (kind: EntryKind): string | undefined =>
  kind === 'folder' || UNINKED.has(kind) ? undefined : KIND_INK[kind]
