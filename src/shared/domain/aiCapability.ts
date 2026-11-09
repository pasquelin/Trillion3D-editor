import { aiRoleId, type AiRoleId } from './aiRole'
import type { ModelFamily } from './model'

/**
 * What each employment consumes — ported from AI Desktop Studio (ADR-23).
 *
 * `CAPABILITIES_BY_FAMILY` names the employments; this says what they TAKE. Without it the panel
 * cannot know that a selected mesh makes `3d/3d23d` reachable and a selected picture does not,
 * and every surface would have to spell the answer again.
 *
 * 🛑 It is NOT the form. A model publishes its own inputs (`FieldDescriptor[]`, ADR-22) and those
 * remain the only thing a body is built from — this is coarser on purpose: which KINDS an
 * employment works from, and which of them it cannot do without.
 */

/** What an input is FOR, which is what lets a source be carried across a model switch. */
type CapabilityInputRole = 'prompt' | 'source' | 'mask' | 'reference'

/**
 * What a generation is made of. The cloud's vocabulary, not the editor's file kinds:
 * `generationInputs.ts` maps a project file onto it (a texture is an `image`, a model a `mesh`).
 */
export type CapabilityMedium = 'image' | 'mesh' | 'video' | 'audio'

/** What an input is MADE of: words, or one of the media above. */
type CapabilityInputKind = 'text' | CapabilityMedium

type CapabilityInput = {
  role: CapabilityInputRole
  kind: CapabilityInputKind
  /** Whether the employment is not itself without it — a mask is what makes an inpaint one. */
  required: boolean
}

export type CapabilityContract = {
  inputs: readonly CapabilityInput[]
}

const PROMPT: CapabilityInput = { role: 'prompt', kind: 'text', required: true }
const OPTIONAL_PROMPT: CapabilityInput = { role: 'prompt', kind: 'text', required: false }

function source(kind: CapabilityInputKind): CapabilityInput {
  return { role: 'source', kind, required: true }
}

function reference(kind: CapabilityInputKind): CapabilityInput {
  return { role: 'reference', kind, required: true }
}

/** The area to redo. What tells an inpaint from an image-to-image, so never optional. */
const MASK: CapabilityInput = { role: 'mask', kind: 'image', required: true }

type ContractEntry = CapabilityContract & { family: ModelFamily; capability: string }

/**
 * Every employment, with what it works from.
 *
 * Written out rather than derived from the capability NAME: `img23d` and `video2audio` would read
 * the same way, and `rig` and `motion` read as nothing at all. What each takes is a fact about the
 * employment, and a parser over `<in>2<out>` would invent the rest.
 *
 * `required` is what the employment cannot BE without, never what a given model demands — that
 * one is `FieldDescriptor.required`, published per model and asked of it. This is what decides
 * whether an operation is reachable at all from what is selected.
 */
const ENTRIES: readonly ContractEntry[] = [
  // Image. The prompt is required across the family: none of these employments composes without
  // words, and the two that start from a picture still need to be told what to make of it.
  { family: 'image', capability: 'txt2img', inputs: [PROMPT] },
  { family: 'image', capability: 'img2img', inputs: [PROMPT, source('image')] },
  {
    family: 'image',
    capability: 'inpaint',
    inputs: [PROMPT, source('image'), MASK],
  },
  {
    // Same three as an inpaint, and the mask is what says WHERE it grows: without one the
    // employment is an image-to-image, which is a different model choice.
    family: 'image',
    capability: 'outpaint',
    inputs: [PROMPT, source('image'), MASK],
  },
  {
    // The picture STEERS rather than starts: a depth map, a pose, an edge map. It is a source
    // all the same — one picture in, and the model reads it as a constraint.
    family: 'image',
    capability: 'controlnet',
    inputs: [PROMPT, source('image')],
  },
  {
    family: 'image',
    capability: 'reference',
    inputs: [PROMPT, reference('image')],
  },

  // Video.
  { family: 'video', capability: 'txt2video', inputs: [PROMPT] },
  { family: 'video', capability: 'img2video', inputs: [PROMPT, source('image')] },
  {
    family: 'video',
    capability: 'video2video',
    inputs: [PROMPT, source('video')],
  },

  // 3D. The prompt is optional wherever a mesh or a picture already says what to make.
  { family: '3d', capability: 'txt23d', inputs: [PROMPT] },
  {
    family: '3d',
    capability: 'img23d',
    inputs: [OPTIONAL_PROMPT, source('image')],
  },
  { family: '3d', capability: '3d23d', inputs: [OPTIONAL_PROMPT, source('mesh')] },
  // A skeleton put INTO a mesh: nothing is described, and the answer is the same mesh, rigged.
  { family: '3d', capability: 'rig', inputs: [source('mesh')] },
  // What a character is made to PLAY. The mesh is optional — a motion can be generated from
  // words alone and laid on a character afterwards, which is how the library's own are used.
  {
    family: '3d',
    capability: 'motion',
    inputs: [PROMPT, { role: 'source', kind: 'mesh', required: false }],
  },

  // Audio.
  { family: 'audio', capability: 'txt2audio', inputs: [PROMPT] },
  {
    family: 'audio',
    capability: 'audio2audio',
    inputs: [PROMPT, source('audio')],
  },
  // The sequence says what is happening; the words only colour it.
  {
    family: 'audio',
    capability: 'video2audio',
    inputs: [OPTIONAL_PROMPT, source('video')],
  },

  // Material. The same four employments as the image family: a model that draws one draws the
  // other, and only where the result is filed differs.
  { family: 'texture', capability: 'txt2img_texture', inputs: [PROMPT] },
  {
    family: 'texture',
    capability: 'img2img_texture',
    inputs: [PROMPT, source('image')],
  },
  {
    family: 'texture',
    capability: 'controlnet_texture',
    inputs: [PROMPT, source('image')],
  },
  {
    family: 'texture',
    capability: 'reference_texture',
    inputs: [PROMPT, reference('image')],
  },

  // Skybox.
  { family: 'skybox', capability: 'txt2skybox', inputs: [PROMPT] },
  {
    family: 'skybox',
    capability: 'img2skybox',
    inputs: [PROMPT, source('image')],
  },

  // Retouch: the three the image editor's AI menu reaches. No prompt: none of them is told what to
  // make, the picture is all they take.
  { family: 'retouch', capability: 'upscale', inputs: [source('image')] },
  { family: 'retouch', capability: 'cutout', inputs: [source('image')] },
  { family: 'retouch', capability: 'vectorize', inputs: [source('image')] },
]

/**
 * Built once, and `aiRoleId` is what validates it: a capability its family does not declare
 * throws here, at module load, rather than keying a contract nothing can reach.
 */
const BY_ROLE: ReadonlyMap<AiRoleId, CapabilityContract> = new Map(
  ENTRIES.map(({ family, capability, ...contract }) => [aiRoleId(family, capability), contract]),
)

/** What the employment works from. */
export function contractOf(role: AiRoleId): CapabilityContract | null {
  return BY_ROLE.get(role) ?? null
}

/** What the employment cannot start without, `text` included. */
function requiredInputsOf(contract: CapabilityContract): readonly CapabilityInput[] {
  return contract.inputs.filter(input => input.required)
}

/**
 * An asset the workspace can offer, and what it can stand for.
 *
 * The role is carried and NOT deduced from the kind, which is the whole subtlety: a mask and the
 * picture it masks are both `image`, so a bare list of kinds made a retouch look reachable from
 * one selected picture — and running it would have repainted the whole canvas.
 *
 * A `source` also answers a `reference`: they differ in what the model does with the picture,
 * never in where it came from.
 *
 * Only the image editor's model edits emit a `mask` — Regenerate's selection, Extend's new border
 * (`image.prepareAiEdit`) —, so a picked file never makes `inpaint` or `outpaint` reachable.
 */
export type AvailableInput = { role: 'source' | 'mask'; kind: CapabilityMedium }

/**
 * Whether what is at hand answers this one input.
 *
 * The words are never counted: a prompt is typed, not selected, so an employment that asks for
 * one is reachable from an empty workspace — which is where every session starts.
 */
export function fills(input: CapabilityInput, available: readonly AvailableInput[]): boolean {
  if (input.kind === 'text') return true
  if (input.role === 'mask') return available.some(one => one.role === 'mask')

  const kind = input.kind
  return available.some(one => one.role === 'source' && one.kind === kind)
}

/** Whether this employment can work from what is at hand, ignoring what is only optional. */
export function reachableFrom(
  contract: CapabilityContract,
  available: readonly AvailableInput[],
): boolean {
  return requiredInputsOf(contract).every(input => fills(input, available))
}
