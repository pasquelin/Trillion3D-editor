import type { CapabilityMedium } from '@shared/domain/aiCapability'
import type { FieldDescriptor } from '@shared/domain/model'
import type { FormValues } from '@/helpers/dynamicForm'
import type { AssetKind } from '@/model/project'
import { projectFileValue } from '@/services/provider/assetInputs'

/**
 * Where an input was taken from, which is also how it is taken back: deselected in the Content
 * Browser, handed back by the picture in front (its pixels, a model edit's mask), or — for the
 * last result — not at all. ADS also reads a selected mesh of its scene; a level actor of the
 * editor is a compiled model, not a file a cloud takes.
 */
type InputOrigin = 'explorer' | 'picture' | 'result'

/** Every origin, in the order the panel offers them: what a translated word is read for. */
export const INPUT_ORIGINS: readonly InputOrigin[] = ['explorer', 'picture', 'result']

export type GenerationInput = {
  role: 'source' | 'mask'
  kind: CapabilityMedium
  /** The project path, the editor's asset identity. */
  path: string
  label: string
  origin: InputOrigin
}

export type WithdrawableInput = GenerationInput & { origin: 'explorer' | 'picture' }

export function isWithdrawable(input: GenerationInput): input is WithdrawableInput {
  return input.origin !== 'result'
}

/** The cloud's medium of a project file, or `null` for one no generation takes. */
export function mediumOfKind(kind: AssetKind): CapabilityMedium | null {
  if (kind === 'texture') return 'image'
  if (kind === 'model') return 'mesh'
  if (kind === 'audio') return 'audio'
  if (kind === 'video') return 'video'
  return null
}

/**
 * What is at hand: what the picture in front hands over (`pictureOffer.ts`), the files picked in
 * the Content Browser, then what the last generation made.
 */
type FilesAtHand = {
  offered?: readonly GenerationInput[]
  selectedFiles: readonly { path: string; name: string; kind: AssetKind }[]
  results: readonly { path: string; name: string; kind: AssetKind }[]
}

/**
 * What the generator can take from what is at hand, in the order it was picked — ported from AI
 * Desktop Studio's `generationInputs.ts`: the picture in front first, which the person asked for
 * by name. A file offered twice is offered once.
 */
export function availableInputsOf(content: FilesAtHand): readonly GenerationInput[] {
  const inputs: GenerationInput[] = [...(content.offered ?? [])]
  const seen = new Set<string>(inputs.map(input => input.path))
  const offer = (
    file: { path: string; name: string; kind: AssetKind },
    origin: InputOrigin,
  ): void => {
    const kind = mediumOfKind(file.kind)
    if (kind === null || seen.has(file.path)) return
    seen.add(file.path)
    inputs.push({ role: 'source', kind, path: file.path, label: file.name, origin })
  }
  for (const file of content.selectedFiles) offer(file, 'explorer')
  for (const result of content.results) offer(result, 'result')
  return inputs
}

/**
 * The inputs at hand, poured into the model's own picture and mesh fields, first fit first — ADS's
 * `fillSourceFields`: a source fills the first image or mesh field left, never a mask, so a picked
 * picture folded out of sight never runs on a photo as one; a mask fills the field that declares
 * what it masks (`maskFrom`), and that field's picture is filled first, so the mask and its picture
 * go together. A repeated field takes a list.
 */
export function sourcesFor(
  fields: readonly FieldDescriptor[],
  inputs: readonly GenerationInput[],
): FormValues {
  const values: FormValues = {}
  const left = [...inputs]
  const masked = new Set(fields.flatMap(field => field.maskFrom ?? []))
  const ordered = [
    ...fields.filter(field => masked.has(field.key)),
    ...fields.filter(field => !masked.has(field.key)),
  ]
  for (const field of ordered) {
    const medium = field.kind === 'image' ? 'image' : field.kind === 'mesh' ? 'mesh' : null
    if (medium === null) continue
    const role = field.maskFrom === undefined ? 'source' : 'mask'
    const index = left.findIndex(input => input.kind === medium && input.role === role)
    const [taken] = index < 0 ? [] : left.splice(index, 1)
    if (!taken) continue
    const value = projectFileValue(taken.path)
    values[field.key] = field.repeated ? [value] : value
  }
  return values
}
