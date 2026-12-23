import { create } from 'zustand'
import { z } from 'zod'
import { messageOf } from '@shared/guards'
import { defineAction, isPersonSource, type ActionDef } from '@/core/actions/registry'
import { takeReference } from '@/engine/referenceShot'
import type { ViewportEvents } from '@/engine/viewport'
import { requireViewport } from '@/engine/viewportRegistry'
import { previewedLevel } from '@/features/avatar/avatarPreview'
import { freePath } from '@/features/content/fileOps'
import { onSkyChange } from '@/features/skybox/onSkyChange'
import { i18n } from '@/i18n/i18n'
import { CALL_WAIT_SECONDS } from '@/mcp/protocol'
import { safeFileName } from '@/model/project'
import { onDisk } from '@/project/fileOps'
import { folderFor } from '@/project/roleFolders'
import { nothing } from '@/runtime/actors'
import { useEditorStore, writeLog } from '@/stores/editor'
import { requireLevel, SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { PAINTED_SKIES } from '@/stores/livePictures'
import {
  aimAtProject,
  onProjectChange,
  openGameMode,
  useProjectStore,
  writableWhileOpen,
} from '@/stores/project'
import { startTask, useTasks, waitForTask } from '@/stores/tasks'
import { joinPath } from '@/vfs/types'
import { editorAssets } from '@/vfs/projectUrls'
import { noViewportEdit } from './viewActions'

/**
 * The reference image of the view in front, as a task: the status line shows how far it is and
 * stops it (`task.cancelLocalTask`), as the view's own button does.
 */

/** The task of the reference image under way, for the button that starts and stops it. */
export const useReferenceTask = create<{ taskId: string | null }>()(() => ({ taskId: null }))

/** A view nobody clicks nor looks at: it hears no hand, and tells nothing. */
const UNWATCHED: Omit<ViewportEvents, 'document'> = {
  onPick: nothing,
  onMove: nothing,
  heldAxes: () => [],
  onMarquee: nothing,
  onMarqueeSelect: nothing,
  onDuplicateDrag: nothing,
  watchSky: onSkyChange,
  paintedSkies: PAINTED_SKIES,
  watchFiles: () => nothing,
  avatar: false,
  model: false,
}

/** The shortest and the longest side of a picture, in pixels. */
const SHORTEST = 64
const LONGEST = 4096
const SIDE = z.number().int().min(SHORTEST).max(LONGEST)

/**
 * The size asked, or the view's own: one side asked alone keeps the view's shape. A side out of
 * bounds brings the other with it, so the framing holds; only a shape longer than the bounds
 * themselves (64 to 1) is cut.
 */
function sizeFor(
  view: { width: number; height: number },
  { width, height }: { width?: number; height?: number },
): { width: number; height: number } {
  if (width && height) return { width, height }
  const shape = view.width / Math.max(1, view.height) || 16 / 9
  const wide = width ?? (height ? height * shape : view.width || LONGEST)
  const tall = wide / shape
  const grown = Math.max(1, SHORTEST / Math.min(wide, tall))
  const factor = Math.min(grown, LONGEST / Math.max(wide, tall))
  const held = (side: number) => Math.max(SHORTEST, Math.round(side * factor))
  return { width: held(wide), height: held(tall) }
}

export const REFERENCE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'viewport.referenceImage',
    title: 'actions.viewport.referenceImage',
    description: `Draws the reference image of the view in front and saves it as a PNG in the project's image folder: each pixel the mean of samples² whole frames (samples 8: 64), the engine's approximations off (render scale 1, no temporal antialiasing, shadows at full detail). Slow, up to several minutes: what a rendering setting is compared with. It shows the level as it opens, seen from the view's camera at its lens: particles and animations at their start, no grid, handle nor selection. width, height: ${SHORTEST} to ${LONGEST}, the view's own by default; one alone keeps the view's shape, the size scaled whole where a side would pass the bounds. Refused by the engine, with its reason, when the view never settles, the shadows' memory runs short or a planar mirror is in view. Answers { path, width, height, samples, samplesPerPixel (samples²) }, or { taskId } when it lasts past ${CALL_WAIT_SECONDS} s: task.wait follows it, task.cancelLocalTask, or a project opened (the same one again included), stops it. One at a time.`,
    input: z.object({
      width: SIDE.optional(),
      height: SIDE.optional(),
      samples: z
        .union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)])
        .default(8)
        .describe('Samples per pixel and axis'),
    }),
    risk: 'files',
    unavailable: noViewportEdit,
    run: async ({ width, height, samples }, source) => {
      const underWay = () => {
        const { taskId } = useReferenceTask.getState()
        if (taskId)
          throw new Error(
            `A reference image is already being drawn (task ${taskId}): wait for it with task.wait, or stop it with task.cancelLocalTask`,
          )
      }
      underWay()
      const view = await requireViewport()
      // Asked again, the view waited for meanwhile.
      underWay()
      const level = previewedLevel(requireLevel(), openGameMode())
      const { document } = useLevelStore.getState()
      const size = sizeFor(view.size(), { width, height })
      const shot = {
        ...size,
        level,
        project: useProjectStore.getState().project,
        studio: document !== SCENE_DOCUMENT,
        look: view.cameraPose(),
        lens: view.lens(),
        projection: useEditorStore.getState().projection,
        factor: samples,
      }
      // The project it is drawn for: another opened meanwhile gets no picture of this one.
      const out = writableWhileOpen(aimAtProject())
      const name = level.name
      const task = startTask(i18n.t('viewport.reference.task', { name }), async watch => {
        const picture = await takeReference(shot, editorAssets, { ...UNWATCHED, document }, watch)
        const bytes = new Uint8Array(await picture.arrayBuffer())
        const file = `${safeFileName(name)} ${i18n.t('viewport.reference.file')}.png`
        const path = await freePath(onDisk(out), joinPath(await folderFor('image', out), file))
        watch.signal?.throwIfAborted()
        await out.write(path, bytes)
        return { path, ...size, samples, samplesPerPixel: samples * samples }
      })
      useReferenceTask.setState({ taskId: task.id })
      // A project opened, the same one again included, lets go of the materials every world wears:
      // the picture would miss them.
      const unwatch = onProjectChange(() => useTasks.getState().cancelTask(task.id))
      const answer = task.done
        .then(
          saved => {
            if (!saved) return { cancelled: true }
            writeLog('info', 'viewport', i18n.t('viewport.reference.saved', { path: saved.path }), {
              reveal: saved.path,
              announce: isPersonSource(source),
            })
            return saved
          },
          (error: unknown) => {
            if (!isPersonSource(source)) throw error
            // Minutes after the press: said where they look, with the engine's own reason.
            writeLog('error', 'viewport', i18n.t('viewport.reference.failed', { name }), {
              detail: messageOf(error),
            })
            return { failed: messageOf(error) }
          },
        )
        .finally(() => {
          unwatch()
          useReferenceTask.setState({ taskId: null })
        })
      // Past the wait an agent hears of a failure from `task.wait`, not from this answer.
      void answer.catch(() => {})
      const standing = await waitForTask(task.id, CALL_WAIT_SECONDS * 1000)
      return standing.state === 'running' ? { taskId: task.id } : answer
    },
  }),
]
