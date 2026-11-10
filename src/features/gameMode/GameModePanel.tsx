import { mdiGamepadVariantOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { act, runAction } from '@/core/actions/registry'
import { SelectField } from '@/components/SelectField'
import { fileOrNone, NO_FILE, useDocumentChoices } from '@/features/details/documentChoices'
import { askConfirm } from '@/features/shell/dialogStore'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  gameModeOf,
  gameModeReset,
  holds,
  projectGameMode,
  type GameModeField,
} from '@/model/gameMode'
import { OnFootMode, PlayerMode, type LevelSettings } from '@/model/level'
import { editsModel, useLevelStore } from '@/stores/level'
import { useOpenGameMode, useProjectStore } from '@/stores/project'
import { GameModeRows, type GameModeChange } from './GameModeRows'

/** What the project's rows say, each the sentence of its line. */
const PROJECT_HINTS: Record<GameModeField, string> = {
  mode: 'settings.gameMode.help',
  walkSpeed: 'settings.gameWalkSpeed.help',
  jumpSpeed: 'settings.gameJumpSpeed.help',
  jumps: 'settings.gameJumps.help',
  gui: 'settings.gameGui.help',
  controls: 'settings.playerControls.help',
}

/** What the scene's rows say, before the sentence on what the project gives them. */
const SCENE_HINTS: Record<GameModeField, string> = {
  mode: 'details.settings.playerModeHint',
  walkSpeed: 'details.settings.walkSpeedHint',
  jumpSpeed: 'details.settings.jumpSpeedHint',
  jumps: 'details.settings.jumpsHint',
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
  const startChoices = useDocumentChoices('level', startLevel)
  const editorChoices = useDocumentChoices(
    'level',
    editorStart,
    t('settings.editorStartLevel.last'),
  )
  return (
    <PropertySection title={t('gameMode.project')} scId="gameMode.project">
      {/* No « none »: a game starts on a scene. */}
      <SelectField<string>
        label={t('settings.startLevel.title')}
        value={startLevel}
        options={startChoices}
        hint={HINT_LEFT(t('settings.startLevel.help'))}
        scId="gameMode.project.startLevel"
        onChange={path => update({ startLevel: path })}
      />
      <SelectField<string>
        label={t('settings.editorStartLevel.title')}
        value={editorStart ?? NO_FILE}
        options={editorChoices}
        hint={HINT_LEFT(t('settings.editorStartLevel.help'))}
        scId="gameMode.project.editorStartLevel"
        // Left out, the editor opens the scene last opened in this browser.
        onChange={path => update({ editor: { startLevel: fileOrNone(path) } })}
      />
      <GameModeRows
        part="project"
        modes={OnFootMode.options}
        shown={projectGameMode(game)}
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

/**
 * The open scene's part (`gameMode.scene`): how it plays — each row its own value, else its
 * project's (`gameModeOf`); a change makes it the scene's own, and the reset, live only then, gives
 * it back.
 */
function ScenePart({ name, settings }: { name: string; settings: LevelSettings }) {
  const { t } = useTranslation()
  const game = useOpenGameMode()
  const inherited = t('details.settings.inheritHint')
  return (
    <PropertySection title={t('gameMode.scene', { name })} scId="gameMode.scene">
      <GameModeRows
        part="scene"
        modes={PlayerMode.options}
        shown={gameModeOf(game, settings)}
        hintOf={field => `${t(SCENE_HINTS[field])} ${inherited}`}
        resetOf={field =>
          holds(settings, field) ? () => setScene({ inherit: [field] }) : undefined
        }
        write={writeScene}
      />
    </PropertySection>
  )
}

/**
 * The game mode panel: what the whole project plays, then what the open scene plays over it.
 * Every row writes through an action (`project.update`, `level.updateSettings`, `play.clearSave`),
 * as an agent does.
 */
export function GameModePanel() {
  const { t } = useTranslation()
  const hasProject = useProjectStore(state => state.project !== null)
  // The settings and the name alone: an actor dragged in the viewport does not redraw the panel.
  const settings = useLevelStore(state => (editsModel(state) ? undefined : state.level?.settings))
  const name = useLevelStore(state => state.level?.name)
  if (!hasProject)
    return <EmptyState icon={mdiGamepadVariantOutline} message={t('common.noProject')} />
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <ProjectPart />
      {settings && name !== undefined && <ScenePart name={name} settings={settings} />}
    </div>
  )
}
