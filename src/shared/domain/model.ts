/**
 * A cloud model's inputs are specific to each model and are discovered at runtime (Scenario:
 * `GET /models/{id}`). `FieldDescriptor` is their normalised shape, the only one a form reads.
 * Ported from AI Desktop Studio, generation only: no model runs on this machine.
 */
import type { ApiFailure } from './failure'

export type FieldKind =
  | 'text'
  | 'longText'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'choice'
  | 'image'
  /** A 3D file — `kind: '3d'` on the API. */
  | 'mesh'
  | 'color'
  | 'seed'
  | 'raw'
  /** An object whose top-level keys are known. `raw` is the one whose shape is not. */
  | 'record'
  /** A run the same service already finished, named by its id — never a file. */
  | 'task'

type FieldOption = {
  value: string
  label: string
}

export type FieldDescriptor = {
  key: string
  kind: FieldKind
  /** A list of `kind` rather than one. */
  repeated?: true
  label: string
  help?: string
  required: boolean
  default?: unknown
  min?: number
  max?: number
  step?: number
  options?: FieldOption[]
  group?: string
  /** The file input this one masks, when the model takes an inpainting mask. */
  maskFrom?: string
}

export type ModelFamily =
  | 'image'
  | 'video'
  | '3d'
  | 'audio'
  | 'texture'
  | 'skybox'
  /**
   * The tools retouching a picture that exists — upscaling, cutting out, vectorizing: the image
   * editor's model edits reach them (`image.prepareAiEdit`), the Generator's Family row does not.
   */
  | 'retouch'
  /** What the editor does not use: a model making text, or one publishing no capability. */
  | 'other'

/** What the generator makes something new in: what its Family row lists and its actions take. */
export const MODEL_FAMILIES: readonly ModelFamily[] = [
  'image',
  'video',
  '3d',
  'audio',
  'texture',
  'skybox',
]

/**
 * Every family an operation is chosen in: the Generator's, then the retouches the image editor's
 * AI menu reaches — what the generation actions take, and what a cloud serves.
 */
export const ROLE_FAMILIES: readonly ModelFamily[] = [...MODEL_FAMILIES, 'retouch']

/**
 * What marks a model as producing 360 panoramas — the only signal there is: these models answer
 * `txt2img`/`img2img` like any image model.
 */
export const SKYBOX_TAG = 'sc:skybox'

/**
 * What marks a model as making textures — Scenario's own tag, as `SKYBOX_TAG` is: its current
 * texture models (Scenario Texture, Ideogram V4 Tiling) answer `txt2img`/`img2img` like any image
 * model. Measured 2026-11-06: the models carrying the texture capabilities themselves are the
 * retired ones, which publish no inputs.
 */
export const TEXTURE_TAG = 'sc:texture'

/**
 * What only an author's tag tells of a model answering like an image one, and where it files it.
 * Upscaling, cutting out and vectorizing retouch a picture that exists: `retouch` keeps those tools
 * out of a generator that makes something new. Order is a priority: a model carrying two of these
 * tags gets the first family listed.
 */
type FamilyTag = { family: ModelFamily; tag: string }

/** The authors' tags of the three retouches — measured 2026-08-14: 13, 9 and 4 public models. */
const UPSCALE_TAG = 'image-upscale'
const CUTOUT_TAG = 'remove-background'
const VECTORIZE_TAG = 'vectorize'

export const FAMILY_TAGS: readonly FamilyTag[] = [
  { family: 'skybox', tag: 'skybox-upscale' },
  { family: 'retouch', tag: UPSCALE_TAG },
  { family: 'retouch', tag: CUTOUT_TAG },
  { family: 'retouch', tag: VECTORIZE_TAG },
]

export type ModelSummary = {
  id: string
  name: string
  family: ModelFamily
  /** The id of the cloud that serves it (`aiCloud.ts`). */
  runsOn: string
  capabilities: readonly string[]
  tags: readonly string[]
  thumbnail?: string
  /**
   * An example picture published by the model's owner, to stand in when `thumbnail` is unset.
   * Its URL is signed and short-lived, so it is resolved when the card is seen, never here.
   */
  previewAssetId?: string
  /** The plan grade the API refuses this model below — its `accessRestrictions`. */
  requiredPlanLevel?: number
}

export type ModelDescriptor = ModelSummary & {
  fields: FieldDescriptor[]
}

/**
 * Every capability a family has, and the one list a role may be composed from. Mostly the API's
 * own enum; what `STUDIO_CAPABILITIES` lists below is the studio's own words.
 * Order is a contract: `primaryRoleOf` takes the first.
 */
export const CAPABILITIES_BY_FAMILY: Record<ModelFamily, readonly string[]> = {
  image: ['txt2img', 'img2img', 'inpaint', 'outpaint', 'controlnet', 'reference'],
  video: ['txt2video', 'img2video', 'video2video'],
  '3d': ['txt23d', 'img23d', '3d23d', 'rig', 'motion'],
  audio: ['txt2audio', 'audio2audio', 'video2audio'],
  texture: ['txt2img_texture', 'img2img_texture', 'controlnet_texture', 'reference_texture'],
  skybox: ['txt2skybox', 'img2skybox'],
  retouch: ['upscale', 'cutout', 'vectorize'],
  other: [],
}

/**
 * A capability the studio names and the API's enum does not hold — or holds for its retired
 * endpoints only, as the texture ones — with what finds its models: the capability the models
 * actually answer, and author tags one of which a model must carry. The tags are authors' words,
 * so nothing makes them contractual — they are the only signal.
 */
type StudioCapability = {
  capability: string
  family: ModelFamily
  /** The API capability its models actually answer, when one narrows them. */
  answers?: string
  /** Author tags, one of which a model must carry. Matched case-insensitively. */
  tags?: readonly string[]
  /** Author tags that disqualify: a rigger is not a motion generator, and both carry `Animation`. */
  excludes?: readonly string[]
}

const STUDIO_CAPABILITIES: readonly StudioCapability[] = [
  { capability: 'txt2img_texture', family: 'texture', answers: 'txt2img' },
  { capability: 'img2img_texture', family: 'texture', answers: 'img2img' },
  { capability: 'controlnet_texture', family: 'texture', answers: 'controlnet' },
  { capability: 'reference_texture', family: 'texture', answers: 'reference' },
  { capability: 'txt2skybox', family: 'skybox', answers: 'txt2img' },
  { capability: 'img2skybox', family: 'skybox', answers: 'img2img' },
  { capability: 'rig', family: '3d', answers: '3d23d', tags: ['rigging'] },
  { capability: 'motion', family: '3d', tags: ['motion', 'animation'], excludes: ['rigging'] },
  // Each retouch is the tag that filed its model under `retouch`: one family, three employments.
  { capability: 'upscale', family: 'retouch', tags: [UPSCALE_TAG] },
  { capability: 'cutout', family: 'retouch', tags: [CUTOUT_TAG] },
  { capability: 'vectorize', family: 'retouch', tags: [VECTORIZE_TAG] },
]

/** The rule that finds a studio capability's models, or nothing when it names none. */
export function studioCapability(capability: string): StudioCapability | undefined {
  return STUDIO_CAPABILITIES.find(entry => entry.capability === capability)
}

function ownsTag(tags: readonly string[], wanted: readonly string[]): boolean {
  return tags.some(tag => wanted.includes(tag.toLowerCase()))
}

/** Whether a model of the right family serves this studio capability. */
export function servesStudioCapability(
  entry: StudioCapability,
  model: { capabilities: readonly string[]; tags: readonly string[] },
): boolean {
  if (entry.answers !== undefined && !model.capabilities.includes(entry.answers)) return false
  if (entry.excludes && ownsTag(model.tags, entry.excludes)) return false
  return entry.tags === undefined || ownsTag(model.tags, entry.tags)
}

export type ModelQuery = {
  family?: ModelFamily
  search?: string
  capabilities?: readonly string[]
  /** Opaque continuation handed back by the previous page; absent asks for the first one. */
  cursor?: string
  limit?: number
}

export type ModelPage = {
  items: ModelSummary[]
  /** `null` once the catalogue is exhausted, which is how the list knows to stop asking. */
  cursor: string | null
  /** Why the cloud half of the catalogue is missing from this page, when it is. */
  refused?: ApiFailure
}
