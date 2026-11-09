import { z } from 'zod'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { removeEntry, setEntry } from '@/engines/canvas/commands'
import type { Rect, Slice } from '@/engines/canvas/canvasState'
import { cropRect, keptInside } from '@/engines/canvas/crop'
import type { Size } from '@/engines/core/geometry'
import { newId } from '@/helpers/ids'
import { i18n } from '@/i18n/i18n'
import { safeFileName } from '@/model/project'
import { useCanvasViews } from '@/stores/canvasViews'
import { writeLog } from '@/stores/editor'
import { noProject, projectFs } from '@/stores/project'
import { basename, dirname, encoder, joinPath, normalizePath } from '@/vfs/types'
import {
  COORDINATE,
  editing,
  entryOf,
  engineOf,
  openPathOf,
  report,
  SIDE,
  stackOf,
  withPath,
} from './actionSupport'
import { numberedName } from './components/layerWords'
import { stemOf } from './imageFiles'
import { cleared } from './layerRules'

/**
 * The picture's slices as agents drive them — the frame group's slice tool: named rectangles, in
 * whole pixels inside the picture, saved with its layers, and cut out on export each as its own
 * PNG with a JSON atlas naming where each one lies — a sprite sheet cut the way a game reads it.
 * Each edit is ONE undo step; choosing the active slice is not, and the export writes files only.
 */

const SLICE_ID = z
  .string()
  .optional()
  .describe('A slice’s id (image.get lists slices). Default: the active slice (activeSlice)')

/** A slice's name, which names the file it is exported to. */
const NAME = z
  .string()
  .min(1)
  .max(120)
  .describe('Its name, which names its file on export: unique among the picture’s slices')

/** A box as a slice holds one: whole pixels, inside the picture — refused when none is left. */
function boxIn(rect: Rect, size: Size, path: string): Rect {
  const box = cropRect(
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    size,
    false,
  )
  if (!box)
    throw new Error(
      `That box is outside ${path} (${size.width} × ${size.height}): a slice is cut from inside it`,
    )
  return box
}

/**
 * The file a slice's name is exported to, as two names are told apart: what `safeFileName` keeps
 * of it, in any case — « a/b » and « a:b » are one file, and so are « Coin » and « coin » on a
 * folder that ignores case.
 */
const fileKey = (name: string): string => safeFileName(name).toLowerCase()

/** Refuses a name that would export to the file of another slice of the picture. */
function throwTaken(slices: readonly Slice[], name: string, self?: string): void {
  const taken = slices.find(one => one.id !== self && fileKey(one.name) === fileKey(name))
  if (taken)
    throw new Error(
      `${taken.name === name ? 'Another slice is named' : `The slice ${taken.name} exports to the file of`} ${name}: each names the file it is exported to`,
    )
}

/** Two slices of `slices` that export to one file — read from a file, they were never checked. */
function sharedFile(slices: readonly Slice[]): [Slice, Slice] | null {
  const seen = new Map<string, Slice>()
  for (const slice of slices) {
    const other = seen.get(fileKey(slice.name))
    if (other) return [other, slice]
    seen.set(fileKey(slice.name), slice)
  }
  return null
}

/** What a slice is written as in the atlas: where it lies in the picture, and its own file. */
type AtlasEntry = Rect & { file: string }

/**
 * The slices of a picture written as PNG files — `<picture>-<slice>.png`, over the files a former
 * export of the same names wrote — and the atlas `<picture>.slices.json` beside them, into `folder`
 * or beside the picture. Each slice is cut by the engine from the picture as its tab shows it.
 */
async function exportSlices(path: string | undefined, folder: string | undefined) {
  const { host, at } = await engineOf(path)
  const source = at()
  const state = cleared('exportSlices', source, stackOf(source)).state
  const shared = sharedFile(state.slices)
  if (shared)
    throw new Error(
      `The slices ${shared[0].name} and ${shared[1].name} would be written to one file: rename one first (image.setSlice name). Nothing was exported`,
    )
  const where = folder === undefined ? dirname(source) : normalizePath(folder)
  const stem = stemOf(source)
  const slices: Record<string, AtlasEntry> = {}
  const files: string[] = []
  for (const slice of state.slices) {
    const bytes = await host.flattenRegion(slice)
    if (!bytes) throw new Error(`${source} has not finished opening: nothing was exported`)
    const file = joinPath(where, `${stem}-${safeFileName(slice.name)}.png`)
    await projectFs().write(file, bytes)
    files.push(file)
    const { x, y, width, height } = slice
    slices[slice.name] = { x, y, width, height, file: basename(file) }
  }
  const atlas = joinPath(where, `${stem}.slices.json`)
  const sheet = { image: source, width: state.width, height: state.height, slices }
  await projectFs().write(atlas, encoder.encode(`${JSON.stringify(sheet, null, 2)}\n`))
  writeLog('info', 'image', i18n.t('image.slicesExported', { count: files.length, path: atlas }))
  return { atlas, files }
}

export const SLICE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.addSlice',
    title: 'actions.image.addSlice',
    description:
      'Adds a slice to a picture — a named rectangle (x, y, width, height in picture pixels, held to whole pixels inside the picture) that image.exportSlices cuts out as its own PNG, as a sprite of a sheet — and makes it the active slice. Default name « Slice n ». Saved with the picture’s layers (.ora). One undo step. Returns its id.',
    input: withPath({
      x: COORDINATE,
      y: COORDINATE,
      width: SIDE,
      height: SIDE,
      name: NAME.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, ...rect }) => {
      const edit = await editing(path)
      const state = edit.stack()
      const box = boxIn(rect, state, edit.at())
      const named = name ?? numberedName('imageTools.sliceName', state.slices)
      throwTaken(state.slices, named)
      const id = newId()
      edit.step(
        () => setEntry('slices', { id, name: named, ...box }),
        'The slice could not be added',
      )
      useCanvasViews.getState().setActive(edit.at(), 'slices', id)
      return { sliceId: id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.setSlice',
    title: 'actions.image.setSlice',
    description:
      'Sets a slice of a picture (default the active one): its name, and its box — x, y, width, height in picture pixels, held inside the picture: moved past an edge it keeps its size, resized it is cut there. What is left out is kept. One undo step.',
    input: withPath({
      sliceId: SLICE_ID,
      name: NAME.optional(),
      x: COORDINATE.optional(),
      y: COORDINATE.optional(),
      width: SIDE.optional(),
      height: SIDE.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sliceId, name, ...given }) => {
      const edit = await editing(path)
      const state = edit.stack()
      const held = entryOf('slices', edit.at(), sliceId)
      if (name !== undefined) throwTaken(state.slices, name, held.id)
      const asked = { ...held, ...defined(given) }
      // A slice only moved keeps its size, carried inside the picture; one resized is cut to it.
      const resized = given.width !== undefined || given.height !== undefined
      const box = resized ? boxIn(asked, state, edit.at()) : keptInside(asked, state)
      const next = { ...held, ...box, ...defined({ name }) }
      if (JSON.stringify(next) !== JSON.stringify(held))
        edit.step(() => setEntry('slices', next), `${held.name} did not change`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.removeSlice',
    title: 'actions.image.removeSlice',
    description:
      'Deletes a slice of a picture (default the active one); files it was exported to stay. One undo step.',
    input: withPath({ sliceId: SLICE_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sliceId }) => {
      const edit = await editing(path)
      const held = entryOf('slices', edit.at(), sliceId)
      edit.step(() => removeEntry('slices', held.id), `${held.name} could not be deleted`)
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.selectSlice',
    title: 'actions.image.selectSlice',
    description:
      'Makes a slice of a picture the active one — what the slice tool’s grips pull and Details sets — or, sliceId null, none. Session state: not an undo step.',
    input: withPath({
      sliceId: z.string().nullable().describe('A slice’s id (image.get lists slices), or null'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: ({ path, sliceId }) => {
      const chosen = openPathOf(path)
      if (sliceId !== null) entryOf('slices', chosen, sliceId)
      useCanvasViews.getState().setActive(chosen, 'slices', sliceId)
      return report(chosen)
    },
  }),
  defineAction({
    name: 'image.exportSlices',
    title: 'actions.image.exportSlices',
    description:
      'Exports the slices of a picture (default the picture in front) as a game reads a sprite sheet: each slice cut from the picture as its tab shows it into its own PNG, <picture>-<slice>.png, and an atlas <picture>.slices.json — { image, width, height, slices: { <name>: { x, y, width, height, file } } } — beside the picture, or in folder. Files a former export of the same names wrote are written over; the picture and its save are left as they are. Refused with no slice. Returns the atlas’s path and the files written.',
    input: withPath({
      folder: z.string().optional().describe('Where to write them. Default: beside the picture'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: ({ path, folder }) => exportSlices(path, folder),
  }),
]
