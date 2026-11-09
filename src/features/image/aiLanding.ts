import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import { AI_FOLDER } from '@shared/domain/project'
import { isFinished, type Job } from '@shared/domain/job'
import { messageOf } from '@shared/guards'
import { commandId, composed } from '@/core/history'
import { addLayer } from '@/engines/canvas/commands'
import { addMaskKeeping, resampleKeeping } from '@/engines/canvas/commandsSurfaces'
import type { PixelLayer } from '@/engines/canvas/canvasState'
import { translateSelection } from '@/engines/canvas/selectionOps'
import { sameSize, type Point, type Size } from '@/engines/core/geometry'
import { freePathAmong } from '@/features/content/fileOps'
import { drawingOf, pngOf } from '@/helpers/pictureEncoding'
import { i18n } from '@/i18n/i18n'
import { isDecodedPicture } from '@/model/project'
import { onDisk } from '@/project/fileOps'
import { canvasPathOf } from '@/stores/canvases'
import { writeLog } from '@/stores/editor'
import { useJobs } from '@/stores/jobs'
import { onProjectChange, projectFs, useProjectStore } from '@/stores/project'
import { extname, type FileSystem } from '@/vfs/types'
import { editing } from './actionSupport'
import { AI_EDITS, type AiEdit } from './aiEdits'
import { fittedSize, MAX_PICTURE_SIDE } from './imageFiles'
import { resizeRefusal } from './layerRules'
import { setPictureOffer, usePictureOffer, type PictureOffer } from './pictureOffer'
import { placedLayer } from './placeActions'
import { pictureSizeOf } from './pictureSize'

/**
 * A generation a picture handed its pixels to comes back into it — ADS's `generationLanding`, for
 * the canvas: every picture it made becomes a new layer above the active one, never pixels written
 * over, each one undo step. A picture closed since keeps nothing: the files stay where the
 * generation filed them, and the Output Log says so.
 */

/**
 * What a job was sent from: the offer it took — the picture's reading, an edit or a plain source,
 * its files —, the operation that made it, and the project those files are in.
 */
type Claim = { offer: PictureOffer; role: AiRoleId; files: FileSystem }

/**
 * Which picture each running generation was sent from. Session state, as in ADS: a claim restored
 * tomorrow would drop a result into a picture its author has long moved on from.
 */
const claims = new Map<string, Claim>()

/**
 * Claims job `jobId` for the picture whose offer it was sent with (`refreshOffer`, read before the
 * send), with role `role`: its result lands back there, and an edit's files go once it is over.
 */
export function claimForPicture(jobId: string, offer: PictureOffer, role: AiRoleId): void {
  claims.set(jobId, { offer, role, files: projectFs() })
}

/** Each edit's layer, written out: a key built from the edit is one no search finds. */
const LAYER_NAMES: Readonly<Record<AiEdit, string>> = {
  regenerate: 'imageAi.layerRegenerate',
  extend: 'imageAi.layerExtend',
  cutout: 'imageAi.layerCutout',
  upscale: 'imageAi.layerUpscale',
  vectorize: 'imageAi.layerVectorize',
}

/** What a claim's layers are called: its edit, else its operation, in the person's language. */
function layerNameOf({ offer: { edit }, role }: Claim): string {
  if (edit) return i18n.t(LAYER_NAMES[edit])
  const capability = partsOfRole(role)?.capability
  return capability ? i18n.t(`capabilities.${capability}`) : role
}

const isVector = (path: string): boolean => extname(path).toLowerCase() === '.svg'

/** What of a job's files can land in a picture: the pictures the page decodes, and a vector drawing. */
const landable = (path: string): boolean => isDecodedPicture(path) || isVector(path)

/**
 * A vectorized drawing brought back as pixels — the image editor paints pixels — at `size`, the
 * size it lands at, so that it is neither squashed nor stretched there: written beside it as a PNG
 * under a name no file holds yet.
 */
async function rasterized(svg: string, size: Size): Promise<string> {
  const files = projectFs()
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(await files.read(svg))], { type: 'image/svg+xml' }),
  )
  try {
    const drawing = new Image()
    drawing.src = url
    await drawing.decode()
    const { canvas, context } = drawingOf(size.width, size.height)
    context.drawImage(drawing, 0, 0, size.width, size.height)
    const target = await freePathAmong(onDisk(files), svg.replace(/\.svg$/i, '.png'), new Set())
    await files.write(target, await pngOf(canvas))
    return target
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Where an edit's result lands in the picture as it now stands, and how far its prepared frame
 * moved: over the whole of it while it keeps the frame it was prepared on (`fill`); else at the
 * prepared size and place, unstretched by what changed — where the frame stood before the edit
 * grew it, Extend undone; at the top-left corner otherwise, a crop's offset being known to no one
 * here. A plain generation's is laid as Place lays a picture.
 */
function landingOf(
  offer: PictureOffer,
  now: Size,
): { fit: PixelLayer['fit']; moved: Point | null } {
  if (offer.edit === null) return { fit: undefined, moved: null }
  const { prepared } = offer
  if (!prepared || sameSize(now, prepared.frame)) return { fit: 'fill', moved: null }
  const { frame, before } = prepared
  const at = sameSize(now, before) ? { x: frame.x, y: frame.y } : { x: 0, y: 0 }
  return { fit: { ...at, width: frame.width, height: frame.height }, moved: at }
}

/**
 * The size an upscale's result grows the picture `now` to: the result's own `size`, reduced to the
 * largest that fits a picture (`fittedSize`) — a model may hand back more pixels than a picture
 * holds. Null for another edit, a result no larger in either direction, or no change.
 */
function grownTo(offer: PictureOffer, fit: PixelLayer['fit'], size: Size | null, now: Size) {
  if (fit !== 'fill' || offer.edit === null || !AI_EDITS[offer.edit].grows || !size) return null
  const fitted = fittedSize(size)
  if (fitted.width < now.width || fitted.height < now.height) return null
  return resizeRefusal(now, fitted) === null ? fitted : null
}

/**
 * Lands the picture `path` in the picture held at `at` as a new layer named `name`, one undo step.
 * An edit's result covers the picture exactly, whatever size the model gave it (`fit: 'fill'`) —
 * an upscale's after the picture is resampled to the result's size (`grownTo`), in that same step,
 * its pixels otherwise shrunk back, a result past the largest side said in the log; regenerate's
 * is masked by the selection it was prepared with, so the model's drift outside it does not show.
 * The picture changed since the edit was prepared, the result and its mask land where the
 * prepared frame stands (`landingOf`). A plain generation's is placed as Place lays a picture.
 * Answers whether it landed moved.
 */
async function landResult(at: string, path: string, name: string, offer: PictureOffer) {
  const work = await editing(at)
  const now = work.stack()
  const { fit, moved } = landingOf(offer, now)
  // A drawing is laid in pixels at the size it lands at: the prepared frame's, or the picture's.
  const source = isVector(path) ? await rasterized(path, typeof fit === 'object' ? fit : now) : path
  const size = pictureSizeOf(await projectFs().read(source))
  const grown = grownTo(offer, fit, size, now)
  const layer = placedLayer(source, name, { fit })
  const selection =
    offer.selection && translateSelection(offer.selection, moved?.x ?? 0, moved?.y ?? 0)
  const parts = [
    ...(grown ? [resampleKeeping(grown.width, grown.height, work.port)] : []),
    addLayer(layer),
    ...(selection ? [addMaskKeeping(layer.id, selection, work.port)] : []),
  ]
  const [only] = parts
  work.step(
    () => (parts.length === 1 && only ? only : composed(commandId('ai:land', [layer.id]), parts)),
    `${source} could not be placed in ${work.at()}`,
  )
  if (grown && size && !sameSize(grown, size))
    writeLog(
      'info',
      'generator',
      i18n.t('imageAi.landedFitted', {
        name,
        width: size.width,
        height: size.height,
        max: MAX_PICTURE_SIDE,
        grownWidth: grown.width,
        grownHeight: grown.height,
      }),
    )
  return moved !== null
}

/**
 * A finished job's pictures, each a layer of the picture that claimed it, in order — said once in
 * the log when the picture changed since its edit was prepared, which they are not stretched over.
 */
async function land(claim: Claim, paths: readonly string[]): Promise<void> {
  const pictures = paths.filter(landable)
  if (pictures.length === 0) return
  const name = layerNameOf(claim)
  let said = false
  for (const [index, path] of pictures.entries()) {
    // Read at each landing: the picture may close, or move, between two of them.
    const at = canvasPathOf(claim.offer.generation)
    if (!at) {
      writeLog(
        'info',
        'generator',
        i18n.t('imageAi.landedAside', { name, files: pictures.slice(index).join(', ') }),
      )
      return
    }
    const numbered = pictures.length > 1 ? `${name} ${index + 1}` : name
    try {
      const moved = await landResult(at, path, numbered, claim.offer)
      if (moved && !said)
        writeLog('info', 'generator', i18n.t('imageAi.landedMoved', { name, picture: at }))
      said ||= moved
    } catch (error) {
      writeLog('error', 'generator', i18n.t('imageAi.landFailed', { file: path, picture: at }), {
        detail: messageOf(error),
      })
    }
  }
}

/**
 * A finished job's results landed, if it succeeded — a failure past each picture's own said to the
 * person, the files staying in the project —, then its edit's files let go of, whatever came.
 */
async function landAndLetGo(claim: Claim, job: Job): Promise<void> {
  try {
    if (job.status === 'succeeded') await land(claim, job.assetIds)
  } catch (error) {
    writeLog('error', 'generator', i18n.t('imageAi.notLanded', { name: layerNameOf(claim) }), {
      detail: messageOf(error),
    })
  } finally {
    await letGo(claim)
  }
}

/** The files an offer hands a model. */
const filesOf = (offer: PictureOffer): string[] => [
  offer.image,
  ...(offer.mask ? [offer.mask] : []),
]

/**
 * An offer's files, removed from `files`, the project they were written in, unless the offer
 * standing or a job still out names them — each offer's files are its own (`offerFile`), so only
 * that offer can.
 */
async function removeUnnamed(offer: PictureOffer, files: FileSystem): Promise<void> {
  // Another project open since: its folder is not this one's to touch.
  if (useProjectStore.getState().fs !== files) return
  const standing = usePictureOffer.getState().offer
  const named = new Set([
    ...(standing ? filesOf(standing) : []),
    ...[...claims.values()].flatMap(claim => filesOf(claim.offer)),
  ])
  for (const path of filesOf(offer))
    if (!named.has(path)) await files.remove(path).catch(() => undefined)
}

/**
 * An offer's files, once its job has landed, failed or been cancelled — an edit's or a plain
 * source's alike —, unless the offer standing or another job still out names them
 * (`removeUnnamed`). An edit's own offer, standing still, goes with them: the Generator would list
 * files no longer there. A plain source standing keeps its file, taken again at the next send; one
 * replaced since goes, as every replaced offer's files do (`connectPictureLanding`).
 */
async function letGo({ offer, files }: Claim): Promise<void> {
  if (offer.edit !== null && usePictureOffer.getState().offer === offer) setPictureOffer(null)
  await removeUnnamed(offer, files)
}

/** How old a file of the AI folder may grow before an opening sweeps it: no edit waits a day. */
const SWEPT_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * The files of the AI folder older than a day, removed from `files` — what an edit prepared and
 * never sent leaves there, and a plain source no longer handed over. Answers how many went.
 */
export async function sweepAiFolder(files: FileSystem, now = Date.now()): Promise<number> {
  const entries = await files.list(AI_FOLDER).catch(() => [])
  const stale = entries.filter(
    entry => entry.kind === 'file' && now - entry.modified > SWEPT_AFTER_MS,
  )
  await Promise.all(stale.map(entry => files.remove(entry.path).catch(() => undefined)))
  return stale.length
}

/**
 * Follows the jobs a picture claimed, and lands each one that succeeds. A claim goes once its job
 * is finished, whatever the outcome — a failed or cancelled one has nothing to land —, and its
 * offer's files with it (`letGo`). An offer replaced or taken back has its files removed at once,
 * unless a job still out was sent with them: the AI folder holds what is in use, not a session's
 * worth of edits. Each project opened has its AI folder swept. Answers the way to stop, which
 * drops every claim with it.
 */
export function connectPictureLanding(): () => void {
  const follow = ({ jobs }: { jobs: readonly Job[] }) => {
    for (const job of jobs) {
      const claim = claims.get(job.id)
      if (!claim || !isFinished(job.status)) continue
      claims.delete(job.id)
      void landAndLetGo(claim, job)
    }
  }
  const sweep = () => {
    const { fs } = useProjectStore.getState()
    if (fs) void sweepAiFolder(fs)
  }
  follow(useJobs.getState())
  sweep()
  const replaced = (
    now: { offer: PictureOffer | null },
    before: { offer: PictureOffer | null },
  ) => {
    const { fs } = useProjectStore.getState()
    if (before.offer && before.offer !== now.offer && fs) void removeUnnamed(before.offer, fs)
  }
  const stops = [
    useJobs.subscribe(follow),
    onProjectChange(sweep),
    usePictureOffer.subscribe(replaced),
  ]
  return () => {
    for (const stop of stops) stop()
    claims.clear()
  }
}
