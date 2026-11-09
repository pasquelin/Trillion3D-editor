import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { compiledManifestIn } from '@/model/compiledModel'
import { assetKindOf } from '@/model/project'
import { noProject, projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { openProjectUrl } from '@/vfs/projectUrls'

/** What the Content Browser's tile shows for a file, for an agent: the picture's path. */
async function thumbnailFor(asked: string) {
  const fs = projectFs()
  const path = normalizePath(asked)
  const entry = await fs.stat(path)
  if (!entry) throw new Error(`No file or folder at ${path}. Call files.list to see what exists.`)
  // A compiled model is its folder to a reader, its manifest to the renderer.
  const manifest = entry.kind === 'folder' ? await compiledManifestIn(fs, path) : null
  if (entry.kind === 'folder' && !manifest)
    throw new Error(`${path} is a folder: it has no thumbnail`)
  const source = manifest?.path ?? path
  // An image is its own thumbnail, as its tile draws it.
  if (assetKindOf(source) === 'texture') return { path: source, thumbnail: source, kind: 'image' }
  // The renderers come with the first picture asked for, as the Content Browser's own do.
  const { thumbnailKindOf, thumbnailOf } = await import('./thumbnails')
  const kind = thumbnailKindOf(source)
  if (!kind)
    throw new Error(
      `A ${assetKindOf(source)} file keeps its glyph in the Content Browser: no thumbnail is drawn for ${source}`,
    )
  const thumbnail = await thumbnailOf(source)
  if (!thumbnail)
    throw new Error(
      `${source} could not be drawn (a material that is no surface, a model the engine cannot load, a sound or a video the page cannot decode, or no GPU)`,
    )
  return { path: source, thumbnail, kind, url: openProjectUrl(thumbnail) }
}

export const THUMBNAIL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'content.thumbnail',
    title: 'content.thumbnailAction',
    description:
      "The picture the Content Browser's grid shows for a file, drawn now when none is cached: a sound's waveform, a video's first frame, a surface material on a sphere, a compiled model (its folder or its manifest) or a foliage type's mesh rendered, an image as itself. Pictures are 208 px PNGs cached in .index/thumbnails/, keyed by the file's path, size and date, so a changed file is drawn again. Returns { path, thumbnail, kind, url }: files.read { path: thumbnail } gives the PNG's bytes. Refused for a folder, a kind that keeps its glyph (scenes, scripts, particle systems…) or a file that cannot be drawn.",
    input: z.object({
      path: z.string().min(1).describe('Project path of the file, or of a compiled model folder'),
    }),
    // It writes the picture into the project's machine folder, nothing the user made.
    risk: 'files',
    unavailable: noProject,
    run: ({ path }) => thumbnailFor(path),
  }),
]
