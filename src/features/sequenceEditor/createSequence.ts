import { i18n } from '@/i18n/i18n'
import { addActors } from '@/model/edits'
import type { Level } from '@/model/level'
import { sequencePlayerFor, type SequencePlayerSettings } from '@/model/sequencePlayer'
import { SEQUENCE_EXTENSION, type Sequence } from '@/model/sequence'
import { createFromTemplate } from '@/project/createFromTemplate'
import { templateStem } from '@/features/library/templateWords'
import { writeLog } from '@/stores/editor'
import { openProjectId } from '@/stores/project'
import {
  documentIn,
  editLevelDocument,
  levelDocumentState,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { sequenceDocuments } from './sequenceDocuments'
import { presetSequence, type SequencePreset } from './sequenceLibrary'
import { stageReached } from './workingScene'

/** Why a preset's Sequence Player was placed in no scene. */
type Unplaced = 'noScene' | 'otherScene' | 'noLink' | 'sceneClosed'

/**
 * What an agent reads of it, before the call that places one (`agent`), and what the Output Log
 * says of it: why, and how to place one (`log`).
 */
const UNPLACED: Record<Unplaced, { agent: string; log: string }> = {
  noScene: { agent: 'no scene was open', log: 'sequenceEditor.log.playerNoScene' },
  otherScene: {
    agent: 'another scene was opened while it was made',
    log: 'sequenceEditor.log.playerOtherScene',
  },
  noLink: { agent: 'it works with no scene', log: 'sequenceEditor.log.playerNoLink' },
  sceneClosed: {
    agent: 'the scene it works with is not the one open',
    log: 'sequenceEditor.log.playerSceneClosed',
  },
}

/**
 * Which scene is open: which opening of it, its file — null for one never saved —, the scene it is
 * (its id) and the project it is of.
 */
type SceneOpen = {
  opening: number
  path: string | null
  levelId: string
  project: string | undefined
}

/**
 * The scene a sequence is made for — what it holds, the actors picked in it — and which it is
 * (`open`), null with no scene open. A model or an avatar edited in front of it leaves it the scene:
 * their actors and their selection are none of its. Its own selection counts while it is shown,
 * never behind a Level Sequence's own stage, which hides it (`stageReached`).
 */
function sceneAsked() {
  const state = useLevelStore.getState()
  const scene = documentIn(state, SCENE_DOCUMENT)
  const edited = state.document === SCENE_DOCUMENT && stageReached() === null
  return {
    level: scene?.level ?? null,
    selection: edited ? state.selection : [],
    open: scene?.level
      ? {
          opening: scene.opening,
          path: scene.path,
          levelId: scene.level.id,
          project: openProjectId(),
        }
      : null,
  }
}

/**
 * A sequence written from a preset for the scene it works with — the open scene unless told
 * (`scene`): edited, or behind a model or an avatar edited in front of it —, and held so the
 * Sequence editor opens on it. The file name is the one given, else the preset's own words
 * (« Cinématique »), then -2… Its folder and its name are claimed before `leave` is asked — the
 * Sequence editor settled for it —, so a name taken or a folder refused leaves the Sequence editor as it was;
 * null when `leave` called it off. A preset played on start or looping places its Sequence Player
 * in that scene, in one step of its history, while it is open — that opening of it, or its file
 * opened again — (`player`, its id; `playerScene`, the file that holds it, null before it has one:
 * the open scene's, a copy of its file named aside); else none, the log and `playerNotPlaced`
 * saying why, and how.
 */
export async function createSequenceFile(options: {
  template: SequencePreset
  /**
   * The scene it works with when it is not the open one (`levelSequence.create`'s `scene`): one
   * read off its file, or null for none. Unsaid, the open scene.
   */
  scene?: Level | null
  name?: string
  folder?: string
  leave?: () => Promise<boolean>
}): Promise<{
  path: string
  sequence: Sequence
  player?: string
  playerScene?: string | null
  playerNotPlaced?: string
} | null> {
  const asked = sceneAsked()
  // Told another scene than the open one, or none: built from it alone, its player placed nowhere.
  // The open one is told by its id, as its tab tells it (`actedScene`): a copy of its file read
  // is that scene, shown and acted on in its tab; `unplaced` then tells whether it is still open.
  const elsewhere =
    options.scene !== undefined &&
    (options.scene === null || options.scene.id !== asked.open?.levelId)
  const { open, ...scene } = elsewhere
    ? { level: options.scene ?? null, selection: [], open: null }
    : asked
  const preset = presetSequence(options.template, scene)
  const made = await createFromTemplate({
    role: 'sequences',
    extension: SEQUENCE_EXTENSION,
    stem: templateStem('levelSequence', options.template),
    name: options.name,
    folder: options.folder,
    value: preset.sequence,
    create: sequenceDocuments.create,
    leave: options.leave,
  })
  if (!made) return null
  const { path, value: sequence } = made
  if (!preset.player) return { path, sequence }
  const why: Unplaced | null = elsewhere
    ? options.scene
      ? 'sceneClosed'
      : 'noLink'
    : unplaced(open)
  if (!why) {
    const player = place(path, preset.player)
    return { path, sequence, player, playerScene: levelDocumentState(SCENE_DOCUMENT)?.path ?? null }
  }
  writeLog('warning', 'level', i18n.t(UNPLACED[why].log, { path }), { reveal: path })
  const patch = JSON.stringify({ sequence: path, ...preset.player })
  return {
    path,
    sequence,
    playerNotPlaced: `No sequencePlayer actor was placed to play it, as ${UNPLACED[why].agent}: with the scene that is to play it open and in front, level.addActor { kind: "sequencePlayer", patch: ${patch} } places one.`,
  }
}

/**
 * Why the scene cannot take its player now, or null while the scene it was made for is open: that
 * opening of it, or its file opened again — by its opening or its file, not its id alone: a copy of
 * its file keeps the id —, still that scene, of that project. Its file may hold another scene since,
 * and another project — a copy of this one — may hold one of the same path and id.
 */
function unplaced(asked: SceneOpen | null): Unplaced | null {
  const scene = levelDocumentState(SCENE_DOCUMENT)
  if (asked === null || !scene?.level) return 'noScene'
  const same =
    openProjectId() === asked.project &&
    scene.level.id === asked.levelId &&
    (scene.opening === asked.opening || (asked.path !== null && scene.path === asked.path))
  return same ? null : 'otherScene'
}

/** The Sequence Player a preset asks for, playing `path`, added to the scene in one undoable step. */
function place(path: string, player: SequencePlayerSettings): string {
  const actor = sequencePlayerFor(path, player)
  editLevelDocument(
    SCENE_DOCUMENT,
    `add:${actor.id}`,
    current => addActors(current, [actor]),
    false,
  )
  return actor.id
}
