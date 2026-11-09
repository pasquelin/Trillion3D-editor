import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import { isFinished, type Job } from '@shared/domain/job'
import { messageOf } from '@shared/guards'
import { commandId, composed } from '@/core/history'
import { addLayer } from '@/engines/canvas/commands'
import { resampleKeeping } from '@/engines/canvas/commandsSurfaces'
import { sameSize, type Size } from '@/engines/core/geometry'
import { freePathAmong } from '@/features/content/fileOps'
import { i18n } from '@/i18n/i18n'
import { isDecodedPicture } from '@/model/project'
import { onDisk } from '@/project/fileOps'
import { projectPathsOf } from '@/services/provider/assetInputs'
import { canvasPathOf } from '@/stores/canvases'
import { writeLog } from '@/stores/editor'
import { useJobs } from '@/stores/jobs'
import { projectFs } from '@/stores/project'
import { extname } from '@/vfs/types'
import { editing } from './actionSupport'
import { AI_EDITS, type AiEdit } from './aiEdits'
import { resizeRefusal } from './layerRules'
import { standingOffer } from './pictureOffer'
import { placedLayer } from './placeActions'
import { pictureSizeOf } from './pictureSize'

/**
 * A generation a picture handed its pixels to comes back into it — ADS's `generationLanding`, for
 * the canvas: every picture it made becomes a new layer above the active one, never pixels written
 * over, each one undo step. A picture closed since keeps nothing: the files stay where the
 * generation filed them, and the Output Log says so.
 */

/** What a job was sent from: the picture's reading, and what made it — an edit, or an operation. */
type Claim = { generation: number; edit: AiEdit | null; role: AiRoleId }

/**
 * Which picture each running generation was sent from. Session state, as in ADS: a claim restored
 * tomorrow would drop a result into a picture its author has long moved on from.
 */
const claims = new Map<string, Claim>()

/**
 * Claims job `jobId` for the picture whose offer `body` sends (`pictureOffer.ts`), as the Generator
 * sends it with role `role`: its result lands back there. A body that sends nothing of a picture
 * claims nothing — its files only land in the project, as every generation's.
 */
export function claimForPicture(
  jobId: string,
  body: Record<string, unknown>,
  role: AiRoleId,
): void {
  const offer = standingOffer()
  if (!offer || !projectPathsOf(body).has(offer.image)) return
  claims.set(jobId, { generation: offer.generation, edit: offer.edit, role })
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
function layerNameOf({ edit, role }: Claim): string {
  if (edit) return i18n.t(LAYER_NAMES[edit])
  const capability = partsOfRole(role)?.capability
  return capability ? i18n.t(`capabilities.${capability}`) : role
}

const isVector = (path: string): boolean => extname(path).toLowerCase() === '.svg'

/** What of a job's files can land in a picture: the pictures the page decodes, and a vector drawing. */
const landable = (path: string): boolean => isDecodedPicture(path) || isVector(path)

/**
 * A vectorized drawing brought back as pixels — the image editor paints pixels — at the size of the
 * picture it was drawn from: written beside it as a PNG under a name no file holds yet.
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
    const canvas = new OffscreenCanvas(size.width, size.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The drawing could not be laid in pixels')
    context.drawImage(drawing, 0, 0, size.width, size.height)
    const png = await canvas.convertToBlob({ type: 'image/png' })
    const target = await freePathAmong(onDisk(files), svg.replace(/\.svg$/i, '.png'), new Set())
    await files.write(target, new Uint8Array(await png.arrayBuffer()))
    return target
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Lands the picture `path` in the picture held at `at` as a new layer named `name`, one undo step.
 * `grows`: the picture first resampled to the result's size when the result is larger — an
 * upscale, whose pixels would otherwise be shrunk back — in that same step.
 */
async function landResult(at: string, path: string, name: string, grows: boolean) {
  const work = await editing(at)
  const now = work.stack()
  const source = isVector(path) ? await rasterized(path, now) : path
  const size = pictureSizeOf(await projectFs().read(source))
  const larger =
    grows &&
    size !== null &&
    !sameSize(size, now) &&
    size.width >= now.width &&
    size.height >= now.height &&
    resizeRefusal(now, size) === null
  const layer = placedLayer(source, name)
  work.step(
    () =>
      larger && size
        ? composed(commandId('ai:upscale', [layer.id]), [
            resampleKeeping(size.width, size.height, work.port),
            addLayer(layer),
          ])
        : addLayer(layer),
    `${source} could not be placed in ${work.at()}`,
  )
  return layer.id
}

/** A finished job's pictures, each a layer of the picture that claimed it, in order. */
async function land(claim: Claim, paths: readonly string[]): Promise<void> {
  const pictures = paths.filter(landable)
  if (pictures.length === 0) return
  const name = layerNameOf(claim)
  for (const [index, path] of pictures.entries()) {
    // Read at each landing: the picture may close, or move, between two of them.
    const at = canvasPathOf(claim.generation)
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
      await landResult(at, path, numbered, claim.edit !== null && AI_EDITS[claim.edit].grows)
    } catch (error) {
      writeLog('error', 'generator', i18n.t('imageAi.landFailed', { file: path, picture: at }), {
        detail: messageOf(error),
      })
    }
  }
}

/**
 * Follows the jobs a picture claimed, and lands each one that succeeds. A claim goes once its job
 * is finished, whatever the outcome: a failed or cancelled one has nothing to land. Answers the way
 * to stop, which drops every claim with it.
 */
export function connectPictureLanding(): () => void {
  const follow = ({ jobs }: { jobs: readonly Job[] }) => {
    for (const job of jobs) {
      const claim = claims.get(job.id)
      if (!claim || !isFinished(job.status)) continue
      claims.delete(job.id)
      if (job.status === 'succeeded') void land(claim, job.assetIds)
    }
  }
  follow(useJobs.getState())
  const stop = useJobs.subscribe(follow)
  return () => {
    stop()
    claims.clear()
  }
}
