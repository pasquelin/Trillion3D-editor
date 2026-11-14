import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { gameModeOf } from '@/model/gameMode'
import { mapCheck, playedSequences, stagedSequences, wornMaterials } from '@/model/mapCheck'
import { spawnedPawnFile } from '@/model/pawn'
import { noLevelOpen, requireLevel } from '@/stores/level'
import { openGameMode, projectFs } from '@/stores/project'
import { mapCheckFacts } from './mapCheckFacts'

/** Build › Map Check, for an agent: the rows the Problems panel shows for the scene. */
export const MAP_CHECK_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'level.check',
    title: 'actions.level.check',
    description:
      "Map Check: what in the open scene will not work once the game runs, as the Problems panel lists it. Reads the project's files (unsaved scene edits included, the scene as held). Returns { issues }, errors first; each has severity (error | warning), kind and its facts: missingFile (actorId, actorName, path, field: an actor cites a project file that is not there — a sequencePlayer's sequence and endSequence included), modelSource (reason empty | notManifest: a model actor draws nothing), nothingToPlay (what sound | effect | sequence: an Ambient Sound, Particle Effect or sequencePlayer with nothing chosen), playerTrigger (reason none | missing: a sequencePlayer playing when the player enters a trigger, with no trigger chosen or one no longer in the scene), playerEvent (a sequencePlayer playing on an event, with no event named), playerEnd (what scene | sequence: a sequencePlayer whose atEnd is openScene with no endScene, or playSequence with no endSequence), playerBinding (bindingId, missingId: a sequencePlayer's binding override naming an actor no longer in the scene), eventThen (sequence, eventId, event, what scene | sequence, path, led: an event the game plays — of the sequence a sequencePlayer plays, of one it nests within its section, or of one that player's end or such an event plays next —, said once, by the first sequencePlayer playing the sequence holding it, else the first one leading to it, whose then opens a scene or plays a sequence — path null, a warning, where it names none; else the scene path or the sequence the project lacks, an error; led true where that player only leads to the sequence holding it, through its end or another event's then, rather than plays it or one nesting it; fix it with levelSequence.editEvent { path: its sequence, eventId }), startsOverlap (actorId, otherId: two Player Starts whose capsules cross), constraintBody (body actorA | actorB, reason none | missing | noPhysics), materialFile (material, path: a worn .mtlx cites a missing file), sceneFile (place settings | world | foliage, path, field), startSequence (field sequence | endScene | endSequence, path: the game mode's start sequence names a sequence the project lacks — looked for among its sequences alone, by path or file name —, or its end opens a scene or plays a sequence the project lacks, an error; path null, a warning, where its end names none; fix it with project.update { game: { startSequence } }), startSequenceThen (sequence, eventId, event, what, path, led: an eventThen no sequencePlayer leads to, only the game mode's start sequence), guiClick (gui, elementId, elementName, field scene | sequence | endScene | endSequence, path: a button of an interface the scene shows — its own gui list, else its game mode's — whose onClick opens a scene or plays a sequence, or whose sequence's end opens or plays one, naming none, a warning (path null), or one the game does not find, an error; fix it with gui.updateElement { path: gui, id: elementId, patch: { onClick } }), guiClickThen (gui, elementId, elementName, sequence, eventId, event, what, path, led: an eventThen only a button's click leads to). An interface only a script opens (game.ui.open) is shown by no scene: its buttons are not checked. Fix an actor's with level.updateActor, then call again. Script errors are script.check's answer, not this one's.",
    input: z.object({}),
    risk: 'read',
    unavailable: noLevelOpen,
    run: async () => {
      const level = requireLevel()
      const game = openGameMode()
      const mode = gameModeOf(game, level.settings)
      const facts = await mapCheckFacts(
        projectFs(),
        wornMaterials(level),
        spawnedPawnFile(mode.player),
        playedSequences(level, game?.startSequence),
        stagedSequences(level),
        game?.startSequence?.sequence,
        mode.gui,
      )
      return { issues: mapCheck(requireLevel(), facts, game) }
    },
  }),
]
