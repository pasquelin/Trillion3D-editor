import { PARTICLE_SYSTEM_EXTENSION, type ParticleSystem } from '@/model/particleSystem'
import { particleTemplate, type ParticleTemplate } from '@/model/particleTemplates'
import { templateStem } from '@/features/library/templateWords'
import { making, newDocumentPath } from '@/project/documentPaths'
import { writeFolderFor } from '@/project/roleFolders'
import { projectFs } from '@/stores/project'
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
  const files = projectFs()
  const path = await newDocumentPath({
    name: options.name,
    stem: templateStem('particleSystem', options.template),
    folder: await writeFolderFor('effects', options.folder),
    extension: PARTICLE_SYSTEM_EXTENSION,
    files,
  })
  const system = particleTemplate(options.template)
  await making(path, () => particleDocuments.create(path, system))
  return { path, system }
}
