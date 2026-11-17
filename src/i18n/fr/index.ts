import actions from './actions.json'
import activity from './activity.json'
import audio from './audio.json'
import character from './character.json'
import code from './code.json'
import collection from './collection.json'
import common from './common.json'
import content from './content.json'
import dataTable from './dataTable.json'
import details from './details.json'
import documents from './documents.json'
import engineFields from './engineFields.json'
import explorer from './explorer.json'
import exporting from './export.json'
import foliage from './foliage.json'
import generation from './generation.json'
import gui from './gui.json'
import image from './image.json'
import imageView from './imageView.json'
import inspector from './inspector.json'
import landscape from './landscape.json'
import library from './library.json'
import material from './material.json'
import menus from './menus.json'
import panels from './panels.json'
import particles from './particles.json'
import physics from './physics.json'
import play from './play.json'
import project from './project.json'
import ragdoll from './ragdoll.json'
import sequenceEditor from './sequenceEditor.json'
import settings from './settings.json'
import shortcuts from './shortcuts.json'
import skybox from './skybox.json'
import sound from './sound.json'
import viewport from './viewport.json'

/**
 * The source bundle, split by surface — one JSON per panel or tool, as in AI Desktop Studio — so
 * that two branches working on different panels do not collide on one file.
 *
 * Merged back into one object on purpose: the editor has a single namespace, and every other
 * language is type-checked against this shape. Each root lives in ONE section, which is what
 * lets a plain spread merge them (`sections.test.ts` holds it).
 */
export const fr = {
  ...actions,
  ...activity,
  ...audio,
  ...character,
  ...code,
  ...collection,
  ...common,
  ...content,
  ...dataTable,
  ...details,
  ...documents,
  ...engineFields,
  ...explorer,
  ...exporting,
  ...foliage,
  ...generation,
  ...gui,
  ...image,
  ...imageView,
  ...inspector,
  ...landscape,
  ...library,
  ...material,
  ...menus,
  ...panels,
  ...particles,
  ...physics,
  ...play,
  ...project,
  ...ragdoll,
  ...sequenceEditor,
  ...settings,
  ...shortcuts,
  ...skybox,
  ...sound,
  ...viewport,
}

/** The shape every other language must have, in full. Named here because `fr` defines it. */
export type Translations = typeof fr
