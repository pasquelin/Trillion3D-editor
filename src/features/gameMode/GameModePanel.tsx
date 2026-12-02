import { mdiFileClockOutline, mdiGamepadVariantOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useMemo } from 'react'
import { SCENES, SEQUENCES } from '@shared/domain/asset'
import { useTranslation } from 'react-i18next'
import { AssetField } from '@/components/AssetField/AssetField'
import { Button } from '@/components/Button'
import { EmptyState } from '@/components/EmptyState'
import { GreyedGroup } from '@/components/GreyedGroup'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { act, runAction } from '@/core/actions/registry'
import { PlaySettingsSections, singlePlayHost } from '@/features/details/SequencePlayerSection'
import { useSceneRefusal } from '@/features/sequenceEditor/workingScene'
import { askConfirm } from '@/features/shell/dialogStore'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { useModuleOn } from '@/engine/openProjectModules'
import { gameModeOf, gameModeReset, holds, NO_CHARACTER, projectGameMode } from '@/model/gameMode'
import { moduleOfGameMode } from '@/model/kindModules'
import { OnFootMode, PlayerMode, type LevelSettings } from '@/model/level'
import { projectSequenceFinder } from '@/model/sequencePlayer'
import { editsModel, useLevelStore } from '@/stores/level'
import { useOpenGameMode, useProjectStore } from '@/stores/project'
import { GameModeRows, type GameModeChange, type HintedField } from './GameModeRows'

/**
 * The glyph of « the scene last opened », the editor's start scene left unsaid: a choice of its
 * own, so it wears its own glyph — neither the history's (Undo History, the activity log) nor a
 * file kind's.
 */
export const LAST_OPENED_GLYPH = mdiFileClockOutline

/** What the project's rows say, each the sentence of its line. */
const PROJECT_HINTS: Record<HintedField, string> = {
  avatar: 'gameMode.avatarHint',
  mode: 'settings.gameMode.help',
  turnSpeed: 'gameMode.turnSpeedHint',
  gui: 'settings.gameGui.help',
  controls: 'settings.playerControls.help',
}

/** What the scene's rows say, before the sentence on what the project gives them. */
const SCENE_HINTS: Record<HintedField, string> = {
  avatar: 'gameMode.avatarHint',
  mode: 'details.settings.playerModeHint',
  turnSpeed: 'gameMode.turnSpeedHint',
  gui: 'details.settings.guiHint',
  controls: 'details.settings.controlsHint',
}

// The project's writes answer the action's result: a refused one lets a dragged value go.
const update = (input: Record<string, unknown>) => runAction('project.update', input, 'ui')
const setScene = (patch: Record<string, unknown>) => act('level.updateSettings', patch, 'ui')

/**
 * A row's change as a game-mode patch, the project's and a scene's alike but for the interface:
 * a list, whose « none » is `noInterface` — null, the project's default, or a scene's own empty
 * list, which shows nothing whatever its project shows.
 */
function gameModePatch(change: GameModeChange, noInterface: [] | null) {
  if (change.field === 'gui') return { gui: change.value === null ? noInterface : [change.value] }
  if (change.field === 'controls') return { controls: change.value }
  // One field of the character: null takes it away, the one under it showing again.
  if (change.field === 'character')
    return { player: { character: { [change.name]: change.value } } }
  return { player: { [change.field]: change.value } }
}

/** The project's rows write `.project.json`; the scene's write its settings, one undo step each. */
const writeProject = (change: GameModeChange) => update({ game: gameModePatch(change, null) })
const writeScene = (change: GameModeChange) => setScene(gameModePatch(change, []))

/**
 * Forgets what the game has saved in the editor, once the person has said so: it has no undo.
 * `play.clearSave` asks nothing, the wire can call it; the question is the button's.
 */
async function clearSave(t: TFunction): Promise<void> {
  const asked = await askConfirm(
    t('gameMode.clearSaveTitle'),
    t('gameMode.clearSaveMessage'),
    t('settings.clearGameSave.button'),
    true,
  )
  if (asked) act('play.clearSave', {}, 'ui')
}

/**
 * The project's part (`gameMode.project`): the scenes the game and the editor open on, the game
 * mode every scene plays unless it holds its own, and what the game has saved.
 */
function ProjectPart() {
  const { t } = useTranslation()
  const startLevel = useProjectStore(state => state.project?.startLevel ?? null)
  const editorStart = useProjectStore(state => state.project?.editor?.startLevel ?? null)
  const game = useOpenGameMode()
  return (
    <PropertySection title={t('gameMode.project')} scId="gameMode.project">
      {/* No « none »: a game starts on a scene. */}
      <AssetField
        label={t('settings.startLevel.title')}
        value={startLevel}
        accepts={SCENES}
        clearable={false}
        hint={HINT_LEFT(t('settings.startLevel.help'))}
        scId="gameMode.project.startLevel"
        onChange={path => path !== null && update({ startLevel: path })}
      />
      <AssetField
        label={t('settings.editorStartLevel.title')}
        value={editorStart}
        accepts={SCENES}
        // Left out, the editor opens the scene last opened in this browser.
        emptyLabel={t('settings.editorStartLevel.last')}
        emptyIcon={LAST_OPENED_GLYPH}
        hint={HINT_LEFT(t('settings.editorStartLevel.help'))}
        scId="gameMode.project.editorStartLevel"
        onChange={path => update({ editor: { startLevel: path } })}
      />
      <GameModeRows
        part="project"
        modes={OnFootMode.options}
        shown={projectGameMode(game)}
        character={{ own: game?.player?.character ?? NO_CHARACTER, inherited: NO_CHARACTER }}
        hintOf={field => t(PROJECT_HINTS[field])}
        resetOf={field =>
          holds(game ?? {}, field) ? () => update({ game: gameModeReset(field) }) : undefined
        }
        write={writeProject}
      />
      <PropertyLine
        label={t('settings.clearGameSave.title')}
        root="div"
        hint={HINT_LEFT(t('settings.clearGameSave.help'))}
      >
        <Button onClick={() => void clearSave(t)}>{t('settings.clearGameSave.button')}</Button>
      </PropertyLine>
    </PropertySection>
  )
}

/** The start sequence's settings as `project.update` merges each: null takes one off. */
const startSequencePatch = (fields: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, value ?? null]))

/**
 * The game's start sequence (`gameMode.startSequence`): the sequence the game begins with, then a
 * Sequence Player's settings it plays with, each waiting on a sequence until one is chosen.
 */
function StartSequencePart() {
  const { t } = useTranslation()
  const opening = useOpenGameMode()?.startSequence
  // Held as an agent may give it — a file name, a path with spaces —, shown as the game finds it.
  const sequences = useProjectAssets('levelSequence')
  const findSequence = useMemo(() => projectSequenceFinder(sequences), [sequences])
  const host = singlePlayHost(
    {
      scope: 'gameMode.startSequence',
      thenHint: 'gameMode.startSequenceThen',
      settings: opening ?? {},
      // The fields changed alone, merged into the file: a skip key armed before another change
      // cannot write that change back.
      patch: fields => update({ game: { startSequence: startSequencePatch(fields) } }),
      targets: 'gameMode.startSequence',
    },
    Boolean(opening),
  )
  return (
    <PropertySection title={t('gameMode.startSequence')} scId="gameMode.startSequence">
      <AssetField
        label={t('details.sequencePlayer.sequence')}
        value={opening ? (findSequence(opening.sequence) ?? opening.sequence) : null}
        accepts={SEQUENCES}
        emptyLabel={t('gameMode.startSequenceNone')}
        hint={HINT_LEFT(t('gameMode.startSequenceHint'))}
        scId="gameMode.startSequence.sequence"
        // Another sequence keeps the settings held: the defaults, or an agent's.
        onChange={path =>
          update({ game: { startSequence: path === null ? null : { sequence: path } } })
        }
      />
      <PlaySettingsSections host={host} />
    </PropertySection>
  )
}

/**
 * The open scene's part (`gameMode.scene`): how it plays — each row its own value, else its
 * project's (`gameModeOf`); a change makes it the scene's own, and the reset, live only then, gives
 * it back. Greyed, saying why, while the view the scene's writes reach is a Level Sequence's stage
 * of its own: they do not reach a scene it does not show (`noLevel`).
 */
function ScenePart({ name, settings }: { name: string; settings: LevelSettings }) {
  const { t } = useTranslation()
  const game = useOpenGameMode()
  // Drawn only while a scene is open: the no-scene words never show.
  const refused = useSceneRefusal(t('common.needs.openScene'))
  const inherited = t('details.settings.inheritHint')
  return (
    <PropertySection title={t('gameMode.scene', { name })} scId="gameMode.scene">
      <GreyedGroup reason={refused} className="flex flex-col">
        <GameModeRows
          part="scene"
          modes={PlayerMode.options}
          shown={gameModeOf(game, settings)}
          character={{
            own: settings.player.character ?? NO_CHARACTER,
            inherited: projectGameMode(game).player.character,
          }}
          hintOf={field => `${t(SCENE_HINTS[field])} ${inherited}`}
          resetOf={field =>
            holds(settings, field) ? () => setScene({ inherit: [field] }) : undefined
          }
          write={writeScene}
        />
      </GreyedGroup>
    </PropertySection>
  )
}

/**
 * The game mode panel: what the whole project plays, the sequence the game begins with, then what
 * the open scene plays over it.
 * Every row writes through an action (`project.update`, `level.updateSettings`, `play.clearSave`),
 * as an agent does.
 */
export function GameModePanel() {
  const { t } = useTranslation()
  const hasProject = useProjectStore(state => state.project !== null)
  // The settings and the name alone: an actor dragged in the viewport does not redraw the panel.
  const settings = useLevelStore(state => (editsModel(state) ? undefined : state.level?.settings))
  const name = useLevelStore(state => state.level?.name)
  // A game the animation is switched off for plays no sequence: no start sequence to choose.
  const sequences = useModuleOn(moduleOfGameMode('startSequence'))
  if (!hasProject)
    return <EmptyState icon={mdiGamepadVariantOutline} message={t('common.noProject')} />
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <ProjectPart />
      {sequences && <StartSequencePart />}
      {settings && name !== undefined && <ScenePart name={name} settings={settings} />}
    </div>
  )
}
