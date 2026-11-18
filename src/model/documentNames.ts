import type { z } from 'zod'
import { AnimationGraphFile, ANIMATION_GRAPH_EXTENSION } from '@shared/domain/animationGraph'
import { InputMapFile } from '@shared/domain/inputMap'
import { uiDocumentSchema } from '@shared/domain/uiSchema'
import { currentNames } from '@shared/legacyNames'
import { INPUT_MAP_EXTENSION } from '@/runtime/inputMap'
import { basename, readText, type FileSystem } from '@/vfs/types'
import { AVATAR_EXTENSION, AvatarFile, LEGACY_AVATAR_EXTENSION } from './avatar'
import { MODEL_SETTINGS_FILE, ModelSettingsFile } from './compiledModel'
import { DATA_TABLE_EXTENSION, DataTable } from './dataTable'
import { FOLIAGE_TYPE_EXTENSION, FoliageTypeAsset } from './foliageAsset'
import { HLOD_LAYER_EXTENSION, HlodLayerFile } from './hlodLayer'
import { Level } from './level'
import { PARTICLE_SYSTEM_EXTENSION, ParticleSystem } from './particleSystem'
import { RAGDOLL_ASSET_EXTENSION, RagdollAssetFile } from './ragdollAsset'
import {
  GUI_EXTENSION,
  LEGACY_PROJECT_FILE,
  Project,
  PROJECT_FILE,
  SCENE_EXTENSION,
} from './project'
import { Sequence, SEQUENCE_EXTENSION } from './sequence'

/**
 * Where a project's documents are read under the names the engine and the editor hold now
 * (`currentNames`): once, as each file is read — by the editor (`readDocument`), by an exported
 * game and the editor's own reads of a game's files (`runtime/assetRead.ts`) —, by the schema of
 * its kind, so a key or a word is renamed only where that schema names it so. A material is
 * MaterialX, read where its text is (`materialMtlx.ts`).
 */

/** Each document's schema, by the extension its file ends with. */
const BY_EXTENSION: readonly (readonly [extension: string, schema: z.core.$ZodType])[] = [
  [SCENE_EXTENSION, Level],
  [GUI_EXTENSION, uiDocumentSchema],
  [INPUT_MAP_EXTENSION, InputMapFile],
  [ANIMATION_GRAPH_EXTENSION, AnimationGraphFile],
  [FOLIAGE_TYPE_EXTENSION, FoliageTypeAsset],
  [PARTICLE_SYSTEM_EXTENSION, ParticleSystem],
  [DATA_TABLE_EXTENSION, DataTable],
  [HLOD_LAYER_EXTENSION, HlodLayerFile],
  [RAGDOLL_ASSET_EXTENSION, RagdollAssetFile],
  [AVATAR_EXTENSION, AvatarFile],
  [LEGACY_AVATAR_EXTENSION, AvatarFile],
  [SEQUENCE_EXTENSION, Sequence],
]

/** The schema the document at `path` is read by; none for a file that is no document: a user's
 *  data, a compiled model's, the editor's own lists. The manifest is the project's at its root, or
 *  an exported game's (`project.json`, the name it had before); a model's settings are its
 *  folder's, by their name alone. */
export function documentSchemaOf(path: string): z.core.$ZodType | undefined {
  if (path === PROJECT_FILE || path === LEGACY_PROJECT_FILE) return Project
  if (basename(path) === MODEL_SETTINGS_FILE) return ModelSettingsFile
  const lower = path.toLowerCase()
  return BY_EXTENSION.find(([extension]) => lower.endsWith(extension))?.[1]
}

/** `raw`, the JSON of the file at `path`, under the names its kind holds now; as it was for a file
 *  that is no document. */
export function namedDocument(path: string, raw: unknown): unknown {
  const schema = documentSchemaOf(path)
  return schema ? currentNames(schema, raw) : raw
}

/** A project's JSON file, read under the names its kind holds now (`namedDocument`). */
export async function readDocument(fs: FileSystem, path: string): Promise<unknown> {
  return namedDocument(path, JSON.parse(await readText(fs, path)))
}
