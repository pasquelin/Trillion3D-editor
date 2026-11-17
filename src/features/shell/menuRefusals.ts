import { isolating } from '@/engines/scene/isolation'
import { attachMoves } from '@/features/level/relativesActions'
import { isPlaying } from '@/features/play/play'
import { STAGE_IN_FRONT, stageRefusal } from '@/features/sequenceEditor/workingScene'
import { i18n } from '@/i18n/i18n'
import { actorById, isWithin } from '@/model/hierarchy'
import { childrenOfAll } from '@/model/relatives'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'

/**
 * Why a menu row waits, in the words of its tooltip: what to do first. Each one states what the
 * row's own action, or the code reading what it writes, needs (`actorsAsked`, `viewActions.ts`,
 * `viewport.ts`), so a row greyed here is one that would fail in the log or change nothing.
 */

const level = () => useLevelStore.getState().level
const selection = () => useLevelStore.getState().selection

/**
 * The one constructor of a refusal: null while `met`, else the sentence of what to do first.
 * Several waits are chained with `??`, so the first that is missing is the one said.
 */
export const needs = (met: boolean, sentence: string) => (met ? null : i18n.t(sentence))

/** An action writes `Nothing to …` to the log without one (`actorsAsked`). */
export const needsSelection = () => needs(selection().length > 0, 'common.needs.selectActor')

/** Isolating leaves an isolation with nothing selected (`toggledIsolation`). */
export const needsIsolationTarget = () =>
  isolating(useEditorStore.getState().isolation) ? null : needsSelection()

/** Piloting leaves the actor in hand with nothing selected (`viewport.pilot`). */
export const needsPilotTarget = () =>
  useEditorStore.getState().piloting !== null ? null : needsSelection()

export const needsGroup = () => {
  const open = level()
  const found = !!open && selection().some(id => actorById(open, id)?.kind === 'group')
  return needs(found, 'menus.needs.selectGroup')
}

/** Separating cuts a part of a model open as a scene, whose geometry the editor holds. */
export const needsPart = () => {
  const open = level()
  const found = selection().some(id => {
    const actor = open && actorById(open, id)
    return actor && actor.kind === 'mesh' && actor.geometry !== undefined
  })
  return needs(found, 'menus.needs.selectPart')
}

export const needsAttachment = () => {
  const open = level()
  const parent = selection().at(-1)
  if (!open || !parent) return i18n.t('menus.needs.attach')
  const moving = attachMoves(open, selection().slice(0, -1), parent)
  return needs(
    moving.length > 0 && !moving.some(id => isWithin(open, parent, id)),
    'menus.needs.attach',
  )
}

export const needsChildren = () => {
  const open = level()
  return needs(!!open && childrenOfAll(open, selection(), false).length > 0, 'menus.needs.children')
}

export const nothingSelected = () => needs(selection().length > 0, 'menus.needs.nothingSelected')

export const nothingHidden = () =>
  needs(isolating(useEditorStore.getState().isolation), 'menus.needs.nothingHidden')

export const noGame = () => needs(isPlaying(), 'menus.needs.noGame')

export const needsProject = () =>
  needs(useProjectStore.getState().project !== null, 'common.needs.openProject')

export const needsScene = () => needs(level() !== null, 'common.needs.openScene')

/**
 * The level's own commands reach no scene while the view they reach is a Level Sequence's own
 * stage: the scene they would edit is one it does not show (`noLevel`).
 */
export const needsSceneTab = () => needs(stageRefusal() === null, 'sequenceEditor.needs.sceneTab')

/** The Game View draws neither the grid nor the markers nor the boxes (`viewport.ts`, `applyAids`). */
export const needsEditorView = () =>
  needs(!useEditorStore.getState().gameView, 'menus.needs.editorView')

/** What the actions answer in English, for an agent, said to the person reading a greyed row. */
export const REFUSALS_IN_WORDS: Readonly<Record<string, string>> = {
  'No project is open': 'common.needs.openProject',
  'No scene is open': 'common.needs.openScene',
  'No scene is open; call level.open': 'common.needs.openScene',
  'No actor is selected': 'common.needs.selectActor',
  'Nothing copied yet: level.copy': 'menus.needs.copyFirst',
  [STAGE_IN_FRONT]: 'sequenceEditor.needs.sceneTab',
}

/** A refusal in the person's words, where it has any: the others are said as they come. */
export function refusalInWords(reason: string | null | undefined): string | null {
  if (!reason) return null
  const key = REFUSALS_IN_WORDS[reason]
  return key ? i18n.t(key) : reason
}
