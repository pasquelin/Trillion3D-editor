import type { Level } from '@/model/level'
import { SEQUENCE_EXTENSION, type Sequence } from '@/model/sequence'
import { createFromTemplate } from '@/project/createFromTemplate'
import { templateStem } from '@/features/library/templateWords'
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
 * A sequence written from a preset, for the scene `level`, and held so the Sequencer opens on it.
 * The file name is the one given, else the preset's own words (« Cinématique »), then -2… Its folder
 * and its name are claimed before `leave` is asked — the Sequencer settled for it —, so a name
 * taken or a folder refused leaves the Sequencer as it was; null when `leave` called it off.
 */
export async function createSequenceFile(options: {
  template: SequencePreset
  level: Level | null
  selection?: readonly string[]
  name?: string
  folder?: string
  leave?: () => Promise<boolean>
}): Promise<{ path: string; sequence: Sequence } | null> {
  const made = await createFromTemplate({
    role: 'sequences',
    extension: SEQUENCE_EXTENSION,
    stem: templateStem('levelSequence', options.template),
    name: options.name,
    folder: options.folder,
    value: templateSequence(options.template, options.level, options.selection),
    create: sequenceDocuments.create,
    leave: options.leave,
  })
  return made && { path: made.path, sequence: made.value }
}
