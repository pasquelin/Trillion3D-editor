import { differs, on } from '../conditions'

/**
 * The engine facts that many tables lean on, each said once: a table imports the name, so a
 * setting renamed or a rule corrected is changed here and nowhere else. A condition used by one
 * table stays in that table.
 */

/** Temporal anti-aliasing resolves the frame: what it blends, jitters or sharpens only exists then. */
export const TAA_ON = differs('temporalAntialiasing', 'off')

/** Indirect light bounces: its second pass, and what that pass reads. */
export const BOUNCE_ON = on('bounce')

/** The screen probes trace the scene itself, not only the screen. */
export const SCENE_TRACES_ON = on('screenProbeSceneTraces')

/** Ray tracing is on: the hardware path every ray-traced setting reads. */
export const RAY_TRACING_ON = on('rayTracingEnable')
