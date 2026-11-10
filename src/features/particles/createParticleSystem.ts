import { PARTICLE_SYSTEM_EXTENSION, type ParticleSystem } from '@/model/particleSystem'
import { particleTemplate, type ParticleTemplate } from '@/model/particleTemplates'
import { createFromTemplate } from '@/features/library/createFromTemplate'
import { templateStem } from '@/features/library/templateWords'
import { particleDocuments } from './particleDocuments'

/**
 * A system written from a template into the folder of the `effects` role (`Effects/`, laid with
 * its marker if missing) or into `folder`, then held as its tab will show it.
 */
export async function createParticleSystemFile(options: {
  template: ParticleTemplate
  name?: string
  folder?: string
}): Promise<{ path: string; system: ParticleSystem }> {
  const { path, value } = await createFromTemplate({
    role: 'effects',
    extension: PARTICLE_SYSTEM_EXTENSION,
    stem: templateStem('particleSystem', options.template),
    name: options.name,
    folder: options.folder,
    value: particleTemplate(options.template),
    create: particleDocuments.create,
  })
  return { path, system: value }
}
