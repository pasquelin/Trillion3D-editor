import { z } from 'zod'

/**
 * The show flags the viewport can honour: what of the editor's own
 * drawing, and of the picture's effects, the view shows. The grid and the engine's statistics
 * keep their own switches (`scene.grid`, `scene.stats`). Collision and Navigation are left out:
 * the engine draws neither a body nor a navigation mesh, and a switch that changes nothing is not
 * offered.
 */
export const ShowFlagsInput = z.object({
  icons: z
    .boolean()
    .optional()
    .describe(
      'Icons: the bodies the editor draws for lamps, cameras, player starts, sounds, effects and joints',
    ),
  volumes: z
    .boolean()
    .optional()
    .describe(
      'Volumes: the boxes of the trigger and audio volume actors, the circles of the fog spheres, the frames of the mirrors, the volumes of the cube captures and the boxes of the water exclusions',
    ),
  bounds: z
    .boolean()
    .optional()
    .describe('Bounds: the box around every shown actor that has something to draw'),
  fog: z.boolean().optional().describe("Fog: the sky's height fog, in the editor's view"),
  postProcess: z
    .boolean()
    .optional()
    .describe(
      "Post processing: the level's bloom, depth of field, vignette, tone mapping and post-process materials",
    ),
  axes: z
    .boolean()
    .optional()
    .describe(
      "Axes: in the bottom-right corner of each view, the world's axes as that view sees them, and its camera's position, yaw and pitch",
    ),
})

/** Spelt once, as the action's fields: the menu rows and the defaults follow them in order. */
export const SHOW_FLAGS = ShowFlagsInput.keyof().options
export type ShowFlag = (typeof SHOW_FLAGS)[number]

export type ShowFlags = Record<ShowFlag, boolean>

/**
 * The engine module a flag shows a part of (`projectModules.ts`): not offered while the project
 * switches it off — the fog is the sky's height fog.
 */
export const SHOW_FLAG_MODULES: Readonly<Partial<Record<ShowFlag, string>>> = { fog: 'sky' }

/** The defaults: everything shown but the bounds. */
export const DEFAULT_SHOW_FLAGS: ShowFlags = {
  icons: true,
  volumes: true,
  bounds: false,
  fog: true,
  postProcess: true,
  axes: true,
}

/** Actor kinds whose marker is a VOLUME rather than an icon: the box is all they are seen by. */
export const VOLUME_KINDS: ReadonlySet<string> = new Set([
  'trigger',
  'audioVolume',
  'fogSphere',
  'planarReflection',
  'cubeCapture',
  'waterExclusion',
])
