import type { Translations } from '../fr'
import type * as frActions from '../fr/actions.json'
import type * as frActivity from '../fr/activity.json'
import type * as frAudio from '../fr/audio.json'
import type * as frCharacter from '../fr/character.json'
import type * as frCode from '../fr/code.json'
import type * as frCollection from '../fr/collection.json'
import type * as frCommon from '../fr/common.json'
import type * as frContent from '../fr/content.json'
import type * as frDataTable from '../fr/dataTable.json'
import type * as frDetails from '../fr/details.json'
import type * as frDocuments from '../fr/documents.json'
import type * as frEngineFields from '../fr/engineFields.json'
import type * as frExplorer from '../fr/explorer.json'
import type * as frExport from '../fr/export.json'
import type * as frFoliage from '../fr/foliage.json'
import type * as frGeneration from '../fr/generation.json'
import type * as frGui from '../fr/gui.json'
import type * as frImage from '../fr/image.json'
import type * as frImageView from '../fr/imageView.json'
import type * as frInspector from '../fr/inspector.json'
import type * as frLandscape from '../fr/landscape.json'
import type * as frLibrary from '../fr/library.json'
import type * as frMaterial from '../fr/material.json'
import type * as frMenus from '../fr/menus.json'
import type * as frPanels from '../fr/panels.json'
import type * as frParticles from '../fr/particles.json'
import type * as frPhysics from '../fr/physics.json'
import type * as frPlay from '../fr/play.json'
import type * as frProject from '../fr/project.json'
import type * as frRagdoll from '../fr/ragdoll.json'
import type * as frSequenceEditor from '../fr/sequenceEditor.json'
import type * as frSettings from '../fr/settings.json'
import type * as frShortcuts from '../fr/shortcuts.json'
import type * as frSkybox from '../fr/skybox.json'
import type * as frSound from '../fr/sound.json'
import type * as frViewport from '../fr/viewport.json'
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

/** The roots a section is responsible for, read off its French twin rather than listed here. */
type Section<Roots extends keyof Translations> = Pick<Translations, Roots>

/**
 * Each section is checked against its French twin as it is merged, so a forgotten key is named
 * with the section it was forgotten in. The roots come from the French files: a list written by
 * hand goes stale the day a root is added to a French section.
 */
export const de = {
  ...(actions satisfies Section<keyof typeof frActions>),
  ...(activity satisfies Section<keyof typeof frActivity>),
  ...(audio satisfies Section<keyof typeof frAudio>),
  ...(character satisfies Section<keyof typeof frCharacter>),
  ...(code satisfies Section<keyof typeof frCode>),
  ...(collection satisfies Section<keyof typeof frCollection>),
  ...(common satisfies Section<keyof typeof frCommon>),
  ...(content satisfies Section<keyof typeof frContent>),
  ...(dataTable satisfies Section<keyof typeof frDataTable>),
  ...(details satisfies Section<keyof typeof frDetails>),
  ...(documents satisfies Section<keyof typeof frDocuments>),
  ...(engineFields satisfies Section<keyof typeof frEngineFields>),
  ...(explorer satisfies Section<keyof typeof frExplorer>),
  ...(exporting satisfies Section<keyof typeof frExport>),
  ...(foliage satisfies Section<keyof typeof frFoliage>),
  ...(generation satisfies Section<keyof typeof frGeneration>),
  ...(gui satisfies Section<keyof typeof frGui>),
  ...(image satisfies Section<keyof typeof frImage>),
  ...(imageView satisfies Section<keyof typeof frImageView>),
  ...(inspector satisfies Section<keyof typeof frInspector>),
  ...(landscape satisfies Section<keyof typeof frLandscape>),
  ...(library satisfies Section<keyof typeof frLibrary>),
  ...(material satisfies Section<keyof typeof frMaterial>),
  ...(menus satisfies Section<keyof typeof frMenus>),
  ...(panels satisfies Section<keyof typeof frPanels>),
  ...(particles satisfies Section<keyof typeof frParticles>),
  ...(physics satisfies Section<keyof typeof frPhysics>),
  ...(play satisfies Section<keyof typeof frPlay>),
  ...(project satisfies Section<keyof typeof frProject>),
  ...(ragdoll satisfies Section<keyof typeof frRagdoll>),
  ...(sequenceEditor satisfies Section<keyof typeof frSequenceEditor>),
  ...(settings satisfies Section<keyof typeof frSettings>),
  ...(shortcuts satisfies Section<keyof typeof frShortcuts>),
  ...(skybox satisfies Section<keyof typeof frSkybox>),
  ...(sound satisfies Section<keyof typeof frSound>),
  ...(viewport satisfies Section<keyof typeof frViewport>),
}
