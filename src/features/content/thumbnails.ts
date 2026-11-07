import { useCallback, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { isUnder } from '@shared/domain/folder'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { orElse } from '@shared/promises'
import { cachedToken } from '@/engines/core/palette'
import { FILES_BURST_MS } from '@/hooks/useFilesSettled'
import { isCompiledManifest, isInCompiledCache } from '@/model/compiledModel'
import { parseFoliageTypeAsset } from '@/model/foliageAsset'
import { assetKindOf } from '@/model/project'
import { THUMBNAIL_GROUND } from '@/engine/thumbnailGround'
import { createThumbnailCache, type ThumbnailCache } from '@/project/thumbnailCache'
import { currentProject, fileRevision, onFileChange, useProjectStore } from '@/stores/project'
import { documentStrings } from '@/project/references'
import { isPathLike } from '@/project/storedPaths'
import { projectUrl } from '@/vfs/projectUrls'
import { extname, normalizePath, readText, type FileEntry, type FileSystem } from '@/vfs/types'

/**
 * Which files the Content Browser draws a picture of, and how — one renderer per kind: a
 * sound wave's waveform, a film's first frame, a material on its sphere, a model rendered, a foliage
 * type as its mesh, a particle system at one moment of its play. An image is its own picture
 * (`pictureOf`).
 */
type ThumbnailKind = 'sound' | 'video' | 'material' | 'model' | 'foliageType' | 'particleSystem'

/** The renderer a file is drawn by, or null for one that keeps its glyph. */
export function thumbnailKindOf(path: string): ThumbnailKind | null {
  switch (assetKindOf(path)) {
    case 'audio':
      return 'sound'
    case 'video':
      return 'video'
    case 'material':
      return 'material'
    // Only what the compiler made: a source format (.fbx, .blend) is read by no loader of the page.
    case 'model':
      return isCompiledManifest(path) ? 'model' : null
    case 'foliageType':
      return 'foliageType'
    case 'particleSystem':
      return 'particleSystem'
    default:
      return null
  }
}

/**
 * The kinds whose picture is the subject alone, nothing drawn around it (`assetThumbnails.ts`). A
 * sound's waveform keeps its ground, and so does an effect: an added glow over nothing would
 * vanish from a picture whose alpha says « nothing here ».
 */
const CLEAR: ReadonlySet<ThumbnailKind> = new Set(['material', 'model', 'foliageType'])

/** Whether a file's picture is its subject alone on a transparent ground — a tile shows it uncut. */
export function isClearThumbnail(path: string): boolean {
  const kind = thumbnailKindOf(path)
  return kind !== null && CLEAR.has(kind)
}

/**
 * Bumped when a renderer draws differently, so the pictures it drew before are drawn again rather
 * than served as they were. 7: a material and a model are drawn alone, over black: a glass no
 * longer has a ground taken out of it.
 */
const RENDER_VERSION = '7'

/** A film too large to read for a tile: it keeps its glyph, and plays where it is opened. */
const VIDEO_THUMBNAIL_MAX_BYTES = 512 * 1024 * 1024

/** The audio section's hue, as the theme in force paints it. */
const audioInk = (): string => cachedToken('--color-domain-audio') || '#37be37'

/** How many parents deep a material's chain is followed for what it is drawn with. */
const CHAIN_DEPTH = 4

/**
 * The files each material cites, read once per version of it: a burst of `looks` asks every
 * material shown again, and only the sizes and times of what they cite can have moved.
 */
const citations = new Map<string, { fs: FileSystem; stamp: string; cited: Promise<string[]> }>()

/** The files a material cites — its parent, its images — as its text names them. */
function citedBy(fs: FileSystem, path: string): Promise<string[]> {
  // Its writes, and coming back to a picked folder: what can change the text behind the cache.
  const stamp = `${fileRevision(path)}|${useThumbnails.getState().returns}`
  const held = citations.get(path)
  if (held?.fs === fs && held.stamp === stamp) return held.cited
  const cited = orElse(readText(fs, path), '').then(text => [
    ...new Set(documentStrings(path, text).filter(isPathLike)),
  ])
  citations.set(path, { fs, stamp, cited })
  return cited
}

/**
 * What a material is drawn with besides its own file: the files it cites — its parent, through
 * its parent's own, and its images — each by size and time, so an instance is drawn again when
 * the material it derives from changes, its own file untouched.
 */
async function citedStamps(
  fs: FileSystem,
  path: string,
  depth: number = CHAIN_DEPTH,
): Promise<string[]> {
  const cited = await citedBy(fs, path)
  const stamps = await Promise.all(
    cited.map(async one => {
      const entry = await orElse(fs.stat(one), null)
      if (entry?.kind !== 'file') return []
      const deeper =
        depth > 0 && thumbnailKindOf(one) === 'material'
          ? await citedStamps(fs, one, depth - 1)
          : []
      return [`${one}:${entry.size}:${entry.modified}`, ...deeper]
    }),
  )
  return stamps.flat()
}

/**
 * What the picture of a file is drawn with, beyond the file: the version, the ink of a sound,
 * the chain of a material.
 */
async function lookOf(path: string): Promise<string> {
  const kind = thumbnailKindOf(path)
  if (kind === 'sound') return `${RENDER_VERSION}:${audioInk()}`
  const files = currentProject()?.files
  if (kind !== 'material' || !files) return RENDER_VERSION
  return [RENDER_VERSION, ...(await citedStamps(files, path))].join('|')
}

/**
 * The picture of a file, drawn by its kind's renderer: null for a kind or a file none draws. The
 * renderers come with their first picture: the engine's material builder and the sound decoder
 * are no part of a browser that has nothing to draw yet. `size` is the file's, as the cache read it.
 */
async function renderThumbnail(
  fs: FileSystem,
  path: string,
  size: number,
): Promise<Uint8Array | null> {
  const kind = thumbnailKindOf(path)
  if (kind === 'sound') {
    const { soundThumbnail } = await import('@/engines/audio/waveTile')
    return soundThumbnail(await fs.read(path), audioInk(), THUMBNAIL_GROUND)
  }
  if (kind === 'video') {
    // Refused unread: a film past the limit was read whole, hundreds of megabytes, to be let go.
    if (size > VIDEO_THUMBNAIL_MAX_BYTES) return null
    const { videoThumbnail } = await import('@/engines/video/videoFile')
    return videoThumbnail(await fs.read(path))
  }
  // A foliage type has no picture of its own: `thumbnailOf` answers with its mesh's.
  if (kind === null || kind === 'foliageType') return null
  const shots = await import('@/engine/assetThumbnails')
  if (kind === 'material') return shots.materialThumbnail(path)
  if (kind === 'particleSystem') return shots.particleThumbnail(path)
  return shots.modelThumbnail(path)
}

/**
 * Two at a time, as ADS's pool runs its previews: a sound decodes while a model renders, and the
 * engine shoots one after the other anyway (`assetThumbnails.ts`).
 */
const cache: ThumbnailCache = createThumbnailCache({
  // Told apart from another project by its record's id.
  project: () => {
    const open = currentProject()
    return open && { fs: open.files, root: open.aim.id }
  },
  render: async (path, size) => {
    const files = currentProject()?.files
    return files ? renderThumbnail(files, path, size) : null
  },
  look: lookOf,
  concurrency: () => 2,
})

/**
 * The project path of a file's thumbnail, drawn now if the cache holds none; null for none. A
 * foliage type is pictured by its mesh, the one shot both tiles share.
 */
export async function thumbnailOf(path: string): Promise<string | null> {
  if (thumbnailKindOf(path) !== 'foliageType') return cache.of(path)
  const files = currentProject()?.files
  if (!files) return null
  const { mesh } = parseFoliageTypeAsset(await readText(files, path))
  return mesh ? cache.of(mesh) : null
}

type Thumbnails = {
  /**
   * The last picture drawn of each file this visit: the cached picture's path, or null for none.
   * Still shown while a newer stamp is asked, so a tile never blinks back to its glyph.
   */
  drawn: Readonly<Record<string, string | null>>
  /**
   * The time each image was seen at once a picked folder changed it behind the editor's back: on
   * its URL (`pictureUrlOf`), so every surface fetches it again, once.
   */
  moved: Readonly<Record<string, number>>
  /** How many bursts of writes have touched what a material can be drawn with. */
  looks: number
  /** How many times a picked folder was come back to: it may have changed behind the editor's back. */
  returns: number
}

export const useThumbnails = create<Thumbnails>(() => ({
  drawn: {},
  moved: {},
  looks: 0,
  returns: 0,
}))

/** Whether the open project is a picked folder, which can change behind the editor's back. */
const inPickedFolder = (): boolean => useProjectStore.getState().record?.storage === 'folder'

/**
 * When a file's picture is asked again: once the editor writes the file, once a picked folder is
 * come back to, and for a material once `looks` says what it is drawn with may have moved, since that
 * lives in other files too. The cache answers from its key whether anything did. One stamp for
 * every surface: a film the browser and a sky slot both show, asked under two, had each ask
 * overtake the other's.
 */
const thumbnailStamp = (path: string, { looks, returns }: Thumbnails): string =>
  `${path}|${fileRevision(path)}|${returns}${thumbnailKindOf(path) === 'material' ? `|${looks}` : ''}`

/** The stamp last asked of each file: a file is one entry, however many times it is written. */
const asked = new Map<string, string>()

/**
 * Reads what a file's picture needs once per stamp, and tells the answer. Safe from a render: it
 * starts a read and writes a store only once answered, never on the way in. `read` never fails.
 */
function ask<T>(
  path: string,
  stamp: string,
  read: () => Promise<T>,
  tell: (answer: T) => void,
): void {
  if (asked.get(path) === stamp) return
  asked.set(path, stamp)
  const project = useProjectStore.getState().record?.id
  void read().then(answer => {
    // Read for a project closed since, or overtaken by a newer stamp, whose answer is the one to show.
    if (useProjectStore.getState().record?.id === project && asked.get(path) === stamp) tell(answer)
  })
}

/**
 * Each image's last known time on disk, and the editor's revision of it then (`fileRevision`): a
 * time that moves at the same revision moved behind the editor's back (`moved`); one that moves
 * with a write is told by the revision already, and its URL changes once.
 */
const known = new Map<string, { revision: number; modified: number }>()

/** An image's time read, kept: answered back when it moved behind the editor's back. */
function movedTime(path: string, modified: number, revision: number): number | undefined {
  const held = known.get(path)
  known.set(path, { revision, modified })
  return held?.revision === revision && held.modified !== modified ? modified : undefined
}

/**
 * What landed since the last frame, told together: each picture landing on its own copied `drawn`
 * and redrew every list that shows it, forty times for forty tiles read from the cache; each
 * image's time read on coming back to a picked folder did as much with `moved`.
 */
const landed = new Map<string, string | null>()
const seenMoved = new Map<string, number>()

const nextFrame = (run: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
  else setTimeout(run, 0)
}

/** Asks for the frame that tells what lands, unless one is already asked for. */
function tellSoon(): void {
  if (landed.size === 0 && seenMoved.size === 0) nextFrame(tellLanded)
}

function land(path: string, thumbnail: string | null): void {
  tellSoon()
  landed.set(path, thumbnail)
}

function landMoved(path: string, modified: number): void {
  tellSoon()
  seenMoved.set(path, modified)
}

function tellLanded(): void {
  const pictures = [...landed]
  const times = Object.fromEntries(seenMoved)
  landed.clear()
  seenMoved.clear()
  useThumbnails.setState(state => {
    // The same picture changes no tile: a batch of those tells nobody.
    const changed = pictures.filter(([path, thumbnail]) => state.drawn[path] !== thumbnail)
    const next: Partial<Thumbnails> = {}
    if (changed.length > 0) next.drawn = { ...state.drawn, ...Object.fromEntries(changed) }
    if (Object.keys(times).length > 0) next.moved = { ...state.moved, ...times }
    return Object.keys(next).length > 0 ? next : state
  })
}

/** The pictures an `<img>` decodes: a KTX2 or HDR texture keeps its glyph. */
const DECODED = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'])

/** Whether a file is its own picture: an image the page decodes. */
const isOwnPicture = (path: string): boolean =>
  assetKindOf(path) === 'texture' && DECODED.has(extname(path))

/**
 * The project file whose picture stands for the file at `path`, wherever one is shown — a tile of
 * the browser, a slot, the picker: an image the page decodes is its own, a kind a renderer draws is
 * its thumbnail once drawn, anything else has none. The thumbnail is asked for here, so only what
 * is shown is drawn. Safe from a render; the caller is drawn again by `usePictureInputs`.
 */
function pictureOf(path: string): string | null {
  const state = useThumbnails.getState()
  if (isOwnPicture(path)) {
    // A picked folder can change an image unseen: its time is read once per stamp, to compare.
    const revision = fileRevision(path)
    if (inPickedFolder())
      ask(
        path,
        thumbnailStamp(path, state),
        () => orElse(currentProject()?.files.stat(path), null),
        entry => {
          const moved =
            entry?.kind === 'file' ? movedTime(path, entry.modified, revision) : undefined
          if (moved !== undefined) landMoved(path, moved)
        },
      )
    return path
  }
  if (!thumbnailKindOf(path)) return null
  ask(
    path,
    thumbnailStamp(path, state),
    () => orElse(thumbnailOf(path), null),
    thumbnail => land(path, thumbnail),
  )
  return state.drawn[path] ?? null
}

/**
 * The times a listing of the Content Browser read, for the images in it: one it lists is read no
 * more until the page is come back to. `since` is `returns` when the listing was asked for: one
 * read across a return may predate what changed there, and the reads after the return tell it.
 */
export function noteListed(entries: readonly FileEntry[], since: number): void {
  const state = useThumbnails.getState()
  if (state.returns !== since || !inPickedFolder()) return
  const moved: Record<string, number> = {}
  for (const { path, kind, modified } of entries) {
    if (kind !== 'file' || !isOwnPicture(path)) continue
    asked.set(path, thumbnailStamp(path, state))
    const time = movedTime(path, modified, fileRevision(path))
    if (time !== undefined) moved[path] = time
  }
  // Told at once, in one change: a listing holds every time it read.
  if (Object.keys(moved).length > 0)
    useThumbnails.setState(held => ({ moved: { ...held.moved, ...moved } }))
}

/**
 * The URL a file's picture is shown at, one for every surface — a tile of the browser, a slot, a
 * row of a menu, a tile of the picker — so the picture is fetched and decoded once: a thumbnail is
 * named by its key, so a picture drawn again is another file; an image is its own picture, stamped
 * with the editor's writes (`projectUrl`) and, once a picked folder changed it behind the editor's
 * back, with the time it was seen at (`moved`). Undefined for a file with none. Safe from a
 * render, as `pictureOf`; the caller checks that the worker serving project files runs.
 */
export function pictureUrlOf(path: string): string | undefined {
  const picture = pictureOf(path)
  if (!picture) return undefined
  const moved = useThumbnails.getState().moved[picture]
  return moved === undefined ? projectUrl(picture) : `${projectUrl(picture)}&m=${moved}`
}

/** What an empty path subscribes to: nothing. */
const FOLLOW_NOTHING = (): void => undefined

/**
 * What of the pictures' state a surface follows: all of it for a list; for one file its own
 * picture and time, the returns, and what a material is drawn with, as one stamp.
 */
function pictureInputsOf(
  state: Thumbnails,
  path: string | undefined,
  material: boolean,
): Thumbnails | string {
  if (path === undefined) return state
  return JSON.stringify([
    state.drawn[path] ?? null,
    state.moved[path] ?? null,
    state.returns,
    material ? state.looks : null,
  ])
}

/**
 * Draws a surface again when what `pictureUrlOf` reads moves. Given a path, that file's alone: its
 * picture landing or its image moved on disk, the file written, coming back to a picked folder,
 * and for a material alone what it is drawn with — an image is not drawn again for every material
 * written; an empty path shows nothing and follows nothing. Given none, every picture, for a list
 * whose rows ask theirs as they are drawn; it follows writes through its own listing.
 */
export function usePictureInputs(path?: string): void {
  // One subscription per store at most, none for an empty path: a menu of two hundred rows held a
  // thousand, each run on every change.
  const shown = path !== ''
  const material = path !== undefined && thumbnailKindOf(path) === 'material'
  useSyncExternalStore(
    useCallback(
      (listener: () => void) => (shown ? useThumbnails.subscribe(listener) : FOLLOW_NOTHING),
      [shown],
    ),
    () => (shown ? pictureInputsOf(useThumbnails.getState(), path, material) : ''),
  )
  // Told the file's own writes alone, rather than read again on every write of the project.
  useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        if (!path) return FOLLOW_NOTHING
        const file = normalizePath(path)
        return onFileChange(change => {
          if (change.path === file) listener()
        })
      },
      [path],
    ),
    () => (path ? fileRevision(path) : 0),
  )
}

let looksTimer: ReturnType<typeof setTimeout> | undefined

// A material is drawn with its own file, its parents' and its images: nothing else written moves
// its picture, and a burst of them (a folder imported) has its tiles ask once.
onFileChange(({ path, kind }) => {
  // A compiled model's cache is no material's and no image's: a compile pruning its pages asks none.
  if (isUnder(path, THUMBNAILS_FOLDER) || isInCompiledCache(path) || kind === 'mkdir') return
  const asset = assetKindOf(path)
  // A folder taken away may hold any of them.
  if (kind === 'write' && asset !== 'material' && asset !== 'texture') return
  clearTimeout(looksTimer)
  looksTimer = setTimeout(
    () => useThumbnails.setState(state => ({ looks: state.looks + 1 })),
    FILES_BURST_MS,
  )
})

// A picked folder can change behind the editor's back, where no stamp sees it: coming back to the
// page asks each picture shown again, once — the cache, keyed by size and date, says if a drawn
// one moved, a read of its time if an image did. The browser's own storage changes through the
// editor alone.
if (typeof window !== 'undefined')
  window.addEventListener('focus', () => {
    if (inPickedFolder()) useThumbnails.setState(state => ({ returns: state.returns + 1 }))
  })

// Another project's stamps name other files: what was drawn for them is forgotten.
let shownProject = useProjectStore.getState().record?.id
useProjectStore.subscribe(state => {
  if (state.record?.id === shownProject) return
  shownProject = state.record?.id
  asked.clear()
  landed.clear()
  seenMoved.clear()
  citations.clear()
  known.clear()
  useThumbnails.setState({ drawn: {}, moved: {} })
})
