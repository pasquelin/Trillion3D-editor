import { z } from 'zod'

/**
 * Every kind a project file is read as (`assetKindOf` in `project.ts`), in the order a list of them
 * shows. A module of its own so `project.ts` and `dataTable.ts`, which `project.ts` imports, both
 * read the one list without a cycle.
 */
export const AssetKind = z.enum([
  'level',
  'script',
  'texture',
  'model',
  'audio',
  // A film (`.mp4`, `.webm`…), ADS's `video` type: shown in a player, or hung in a sky.
  'video',
  'data',
  'text',
  'gui',
  // A control map (`.input.json`), ADS's `inputMap` file view.
  'inputMap',
  // An animation graph (`.anim.json`), ADS's `animationGraph` file view.
  'animationGraph',
  // A Level Sequence (`.otio`), the Sequencer's cinematic: ADS's montage format.
  'levelSequence',
  // A FoliageType asset (`.foliage.json`): a foliage type every scene's palette can hold.
  'foliageType',
  // A material or a material instance (`.mtlx`, MaterialX): what a mesh wears.
  'material',
  // A particle system (`.particles.json`): its emitters, which an effect actor plays.
  'particleSystem',
  // A data table (`.table.json`): named rows and typed columns, which scripts read.
  'dataTable',
  // A sky (`.gltf` in the skyboxes role's folder): its picture, its sun and its grading.
  'skybox',
  // An HLOD layer (`.hlod.json`): the recipe of the stand-in far objects become.
  'hlodLayer',
  // A physics asset (`.physics.json`): a skinned model's ragdoll, a capsule and a joint a bone.
  'physicsAsset',
  // A pawn (`.pawn.json`): what the player plays, its actors edited as a scene of their own.
  'pawn',
  'other',
])
export type AssetKind = z.infer<typeof AssetKind>
