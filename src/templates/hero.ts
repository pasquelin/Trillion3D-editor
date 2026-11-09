import { ANIMATION_GRAPH_EXTENSION } from '@shared/domain/animationGraph'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { compiledManifestPath } from '@/model/compiledModel'

/**
 * AI Desktop Studio's mascot, Hero: the skinned character a player module wears, and the shipped
 * clips its `character` animation graph plays. The app serves them compiled (`public/`); a
 * template copies them into the new project, as ADS installs the bundled character in its own.
 */

/**
 * A folder the app serves (under its base URL) copied into the project; `files.json` lists it.
 * `whole`, one of its files, is written last: there, the copy was not cut short.
 */
export type TemplateAsset = { from: string; to: string; whole: string }

/** ADS ships Hero at four densities and installs `medium` (`DEFAULT_CHARACTER_LEVEL`). The
 *  folder is the compiler's cache (`scripts/build-hero.ts`): its manifest sits two folders down. */
export const HERO_FOLDER = `${DEFAULT_ROLE_PATHS.models}/Hero`
export const HERO_MANIFEST = compiledManifestPath(HERO_FOLDER)

export const HERO_ASSETS: TemplateAsset[] = [
  { from: 'characters/Hero', to: HERO_FOLDER, whole: compiledManifestPath('') },
]

/** ADS's graph file: `Animations/character.anim.json` (`ANIMATION_GRAPH_EXTENSION`). */
export const CHARACTER_GRAPH = `${DEFAULT_ROLE_PATHS.animations}/character${ANIMATION_GRAPH_EXTENSION}`
