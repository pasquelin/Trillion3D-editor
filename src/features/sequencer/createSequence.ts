import type { Level } from '@/model/level'
import { SEQUENCE_EXTENSION, type Sequence } from '@/model/sequence'
import { templateStem } from '@/features/library/templateWords'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
import { sequenceDocuments } from './sequenceDocuments'
import { presetSequence, type SequencePreset } from './sequenceLibrary'

/**
 * What a preset of the library opens on, written for the scene it is made for: its cameras, its
 * id, and the actor selected alone as what it films or moves.
 */
export const templateSequence = (
  preset: SequencePreset,
  level: Level | null,
  selection: readonly string[] = [],
): Sequence => presetSequence(preset, { level, selection })

/**
 * A sequence written from a preset, for the scene `level`, and held so its tab opens on it. The
 * file name is the one given, else the preset's own words (« Cinématique »), then -2…
 */
export async function createSequenceFile(options: {
  template: SequencePreset
  level: Level | null
  selection?: readonly string[]
  name?: string
  folder?: string
}): Promise<{ path: string; sequence: Sequence }> {
  const files = projectFs()
  const path = await newDocumentPath({
    name: options.name,
    stem: templateStem('levelSequence', options.template),
    folder: await writeFolderFor('sequences', options.folder),
    extension: SEQUENCE_EXTENSION,
    files,
  })
  const sequence = await making(path, async () => {
    const made = templateSequence(options.template, options.level, options.selection)
    await sequenceDocuments.create(path, made)
    return made
  })
  return { path, sequence }
}
