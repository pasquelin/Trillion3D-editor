import { THUMBNAILS_FOLDER, THUMBNAILS_MAX_BYTES } from '@shared/domain/project'
import { orElse } from '@shared/promises'
import { boundedPool } from '@/helpers/boundedPool'
import { joinPath, normalizePath, type FileSystem } from '@/vfs/types'

/**
 * AI Desktop Studio's `main/project/thumbnailCache.ts`, on the project's own file system: the
 * page has no `node:fs`, and an OPFS file keeps no time a reader can set.
 */
export type ThumbnailCacheDeps = {
  /** The open project's files and what tells it apart from another project, or null for none. */
  project: () => { fs: FileSystem; root: string } | null
  /**
   * Renders a small picture of a file, or `null` for one the page cannot preview. Injected
   * because the renderers need a GPU and a sound decoder, which no test has. The file's size comes
   * along, as the cache read it: a renderer refuses a file too large before reading it.
   */
  render: (relative: string, size: number) => Promise<Uint8Array | null>
  /**
   * What the picture is drawn WITH, beyond the file — a hue read off the theme: a preview drawn
   * in the other theme's ink is another picture, under another key.
   */
  look?: (relative: string) => string | Promise<string>
  concurrency: () => number
  /** Overridden by the tests alone, which would otherwise have to write two hundred megabytes. */
  maxBytes?: number
  /** When an entry was last useful. Injected so a test can order three reads within one tick. */
  now?: () => number
}

export type ThumbnailCache = {
  /**
   * The project path of the PNG standing for the file at this path, or `null` when there is none
   * to draw — a folder, a file outside the project, a kind the page cannot preview.
   */
  of: (relative: string) => Promise<string | null>
}

/**
 * Keyed by what the file IS rather than by its name alone: a picture overwritten in place keeps
 * its path, and a preview keyed on the path only would answer with the picture that is gone. The
 * project is in it too — two projects hold `Images/facade.jpg` and they are not one file.
 */
async function keyOf(
  root: string,
  relative: string,
  size: number,
  modified: number,
  look: string,
): Promise<string> {
  const text = new TextEncoder().encode(`${root}:${relative}:${size}:${modified}:${look}`)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', text))
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The path a caller names, or null when it walks out of the project. */
function insideProject(relative: string): string | null {
  try {
    return normalizePath(relative)
  } catch {
    return null
  }
}

/**
 * Previews of the files a project holds, rendered once and kept under `.index/`. ADS touches an
 * entry on every read so its eviction drops the unlooked-at; a file here keeps the time it was
 * written, so the reads are remembered for the visit instead, over the written time.
 */
export function createThumbnailCache(deps: ThumbnailCacheDeps): ThumbnailCache {
  const pool = boundedPool(deps.concurrency)
  const ceiling = deps.maxBytes ?? THUMBNAILS_MAX_BYTES
  const now = deps.now ?? Date.now
  /** Keys nothing could draw. Bounded by the project's files, and dropped with the page. */
  const undrawable = new Set<string>()
  /** When each preview was last served, by its path. */
  const read = new Map<string, number>()
  /** Written since the folder was last measured — measuring it is a listing. */
  let sinceSweep = 0

  const evict = async (fs: FileSystem, written: number): Promise<void> => {
    sinceSweep += written
    if (sinceSweep < ceiling / 20) return
    sinceSweep = 0

    const held = (await orElse(fs.list(THUMBNAILS_FOLDER), []))
      .filter(entry => entry.kind === 'file')
      .map(entry => ({ ...entry, at: read.get(entry.path) ?? entry.modified }))
      .sort((one, other) => one.at - other.at)
    let total = held.reduce((sum, one) => sum + one.size, 0)

    for (const one of held) {
      if (total <= ceiling) return
      await fs.remove(one.path)
      read.delete(one.path)
      total -= one.size
    }
  }

  return {
    of: async asked => {
      const project = deps.project()
      const relative = insideProject(asked)
      if (!project || relative === null) return null
      const { fs, root } = project

      // Together: what a material is drawn with is a read of its own, the source's size another.
      const [source, look] = await Promise.all([
        orElse(fs.stat(relative), null),
        orElse((async () => (await deps.look?.(relative)) ?? '')(), ''),
      ])
      if (source?.kind !== 'file') return null

      const key = await keyOf(root, relative, source.size, source.modified, look)
      const cached = joinPath(THUMBNAILS_FOLDER, `${key}.png`)

      if ((await orElse(fs.stat(cached), null))?.kind === 'file') {
        read.set(cached, now())
        return cached
      }

      // Remember failures by content key so scrolling does not retry an unchanged file.
      if (undrawable.has(key)) return null

      const rendered = await pool.run(async () => orElse(deps.render(relative, source.size), null))
      if (!rendered) {
        undrawable.add(key)
        return null
      }

      // A full store costs this preview, not the whole listing.
      try {
        await fs.write(cached, rendered)
        read.set(cached, now())
      } catch {
        return null
      }

      try {
        await evict(fs, rendered.byteLength)
      } catch {
        // A sweep that could not run leaves the folder bigger than its budget, never without
        // the thumbnail that was just written.
      }

      return cached
    },
  }
}
