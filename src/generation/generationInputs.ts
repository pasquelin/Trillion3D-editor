import type { CapabilityMedium } from '@shared/domain/aiCapability'
import type { AssetKind } from '@/model/project'

/**
 * Where an input was taken from, which is also how it is taken back: deselected in the Content
 * Browser, or — for the last result — not at all. ADS also reads a selected mesh of its scene;
 * a level actor of the editor is a compiled model, not a file a cloud takes.
 */
type InputOrigin = 'explorer' | 'result'

export type GenerationInput = {
  role: 'source' | 'mask'
  kind: CapabilityMedium
  /** The project path, the editor's asset identity. */
  path: string
  label: string
  origin: InputOrigin
}

export type WithdrawableInput = GenerationInput & { origin: 'explorer' }

export function isWithdrawable(input: GenerationInput): input is WithdrawableInput {
  return input.origin === 'explorer'
}

/** The cloud's medium of a project file, or `null` for one no generation takes. */
export function mediumOfKind(kind: AssetKind): CapabilityMedium | null {
  if (kind === 'texture') return 'image'
  if (kind === 'model') return 'mesh'
  if (kind === 'audio') return 'audio'
  if (kind === 'video') return 'video'
  return null
}

/** What is at hand: the files picked in the Content Browser, then what the last generation made. */
type FilesAtHand = {
  selectedFiles: readonly { path: string; name: string; kind: AssetKind }[]
  results: readonly { path: string; name: string; kind: AssetKind }[]
}

/**
 * What the generator can take from what is at hand, in the order it was picked — ported from AI
 * Desktop Studio's `generationInputs.ts`. A file both picked and just produced is offered once.
 */
export function availableInputsOf(content: FilesAtHand): readonly GenerationInput[] {
  const inputs: GenerationInput[] = []
  const seen = new Set<string>()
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
