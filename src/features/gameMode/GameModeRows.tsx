import { useMemo } from 'react'
import type { ActionResult } from '@/core/actions/registry'
import { useShallow } from 'zustand/react/shallow'
import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { AssetField } from '@/components/AssetField/AssetField'
import { ChoiceRow } from '@/components/rows'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import type { FieldSchema } from '@/engine/engineSchema'
import { useProjectModules } from '@/engine/openProjectModules'
import { moduleOn } from '@/engine/projectModules'
import { useSettingChange } from '@/features/compile/compilerItems'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { fieldWords } from '@/features/settings/fieldWords'
import { boundedFields } from '@/features/details/engineFieldBounds'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useWriteOnRelease } from '@/hooks/useWriteOnRelease'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { GameModeField, PlayedGameMode, PlayerField } from '@/model/gameMode'
import {
  CHASE_DEFAULTS,
  isOnFoot,
  type CharacterFields,
  type JsonValue,
  type Level,
  type PlayCamera,
  type PlayerMode,
} from '@/model/level'
import { moduleOfPlayerMode } from '@/model/kindModules'
import { machineOf } from '@/model/machine'
import { PLAYER_MODE_GLYPHS } from '@/model/playerModeGlyphs'
import { useLevelStore } from '@/stores/level'
import { AVATARS, type AssetType } from '@shared/domain/asset'
import type { PropertyField } from '@shared/domain/propertySpec'
import { characterGroupsOf } from './characterGroups'

/** The rows a sentence explains: the character's groups explain their own (`groupHints`). */
export type HintedField = Exclude<GameModeField, 'character'>

/** One row changed, as the part that draws it writes it: the project's or the scene's. */
export type GameModeChange =
  | { field: 'mode'; value: PlayerMode }
  /** Null: the engine's default for the project, the project's for a scene. */
  | { field: 'character'; name: string; value: JsonValue | null }
  | { field: 'turnSpeed'; value: number }
  /** An avatar file on foot, an actor of the scene driven; null: the project's, or none. */
  | { field: 'avatar'; value: string | null }
  /** The chase camera of a vehicle or an aeroplane, whole. */
  | { field: 'camera'; value: PlayCamera }
  /** Null: no interface, the built-in keys. */
  | { field: 'gui' | 'controls'; value: string | null }

type GameModeRowsProps = {
  /** Names the rows' handles apart, and says how a drag is written: see `useMoveWrite`. */
  part: 'project' | 'scene'
  modes: readonly PlayerMode[]
  /** The game mode as it plays, the project's or the scene's; only a scene has an avatar. */
  shown: Pick<PlayedGameMode, 'gui' | 'controls'> & {
    player: Pick<PlayedGameMode['player'], PlayerField | 'avatar' | 'camera'>
  }
  /** The character's fields the part holds of its own, and those it would play without them: the
   *  project's for a scene, none (the engine's) for the project. */
  character: { own: CharacterFields; inherited: CharacterFields }
  /** The sentence each row's tooltip says. */
  hintOf: (field: HintedField) => string
  /** What the row's reset does, live only while the part holds its own value. */
  resetOf: (field: GameModeField) => (() => void) | undefined
  /** May answer the action's result: a refused project write lets a dragged value go. */
  write: (change: GameModeChange) => Promise<ActionResult> | void
}

const CHARACTER = 'objects.character'
/** The engine's words for the character's fields, under `engineFields.…objects.character`. */
const CHARACTER_WORDS = fieldWords(CHARACTER)

/** The machines the mode may drive or fly, by the name the scene stores: its vehicles, else its
 *  aeroplanes (Details › Physics › Machine). */
function machineNames(actors: Level['actors'] | undefined, flown: boolean): string[] {
  return (actors ?? []).flatMap(actor => {
    const machine = machineOf(actor)
    return machine !== 'none' && (machine === 'aircraft') === flown ? [actor.name] : []
  })
}

/**
 * How a move's field writes. A scene's step is an undo step the store merges per gesture
 * (`EDIT_GESTURE`), so a drag writes as it goes; the project's is a write of `.project.json`, no
 * undo step, so a drag writes once, as it ends (`useWriteOnRelease`).
 */
function useMoveWrite(
  part: GameModeRowsProps['part'],
  value: number,
  write: (n: number) => Promise<ActionResult> | void,
) {
  const released = useWriteOnRelease(value, write)
  return part === 'scene' ? { ...EDIT_GESTURE, value, onChange: write } : released
}

/**
 * The actor a vehicle or an aircraft mode drives. Mounted for those modes alone: on foot, nothing
 * follows the scene's meshes.
 */
function AvatarRow({
  avatar,
  flown,
  scId,
  write,
}: {
  avatar: string | undefined
  flown: boolean
  scId: string
  write: GameModeRowsProps['write']
}) {
  const { t } = useTranslation()
  // Compared by content: an actor dragged in the viewport does not redraw the row.
  const machines = useLevelStore(useShallow(state => machineNames(state.level?.actors, flown)))
  return (
    <SelectField<string>
      label={t('details.settings.avatar')}
      value={avatar && machines.includes(avatar) ? avatar : null}
      unnamedLabel={t('details.settings.avatarNone')}
      options={machines.map(name => ({ value: name, label: name }))}
      hint={HINT_LEFT(t('details.settings.avatarHint'))}
      scId={scId}
      // Among the interface's and the keys' asset fields: the machine it drives, as its mode's.
      glyphOf={() => PLAYER_MODE_GLYPHS[flown ? 'aircraft' : 'vehicle']}
      onChange={ownGesture(value => write({ field: 'avatar', value }))}
    />
  )
}

/** The chase camera's rows: its arm off the machine, a fixed tilt or the nose's, its lag, its walls. */
function chaseFields(camera: PlayCamera): PropertyField[] {
  return [
    {
      name: 'distance',
      value: camera.distance,
      fallback: CHASE_DEFAULTS.distance,
      spec: { control: 'number', min: 0, step: 0.5 },
    },
    {
      name: 'height',
      value: camera.height,
      fallback: CHASE_DEFAULTS.height,
      spec: { control: 'number', step: 0.1 },
    },
    {
      name: 'pitch',
      value: camera.pitch ?? 0,
      optional: true,
      unset: camera.pitch === undefined,
      spec: { control: 'slider', min: -89, max: 89, step: 1 },
    },
    {
      name: 'lag',
      value: camera.lag ?? 0,
      fallback: 0,
      spec: { control: 'number', min: 0, step: 0.01 },
    },
    { name: 'collision', value: camera.collision ?? false, fallback: false },
  ]
}

/** The camera that follows a vehicle or an aeroplane: ADS's arm camera, by its numbers. */
function ChaseSection({
  camera,
  part,
  write,
}: {
  camera: PlayCamera | undefined
  part: GameModeRowsProps['part']
  write: GameModeRowsProps['write']
}) {
  const { t } = useTranslation()
  const held = { ...CHASE_DEFAULTS, ...camera }
  const chase = (next: PlayCamera) => write({ field: 'camera', value: next })
  return (
    <DescriptorSection
      title={t('gameMode.chase.title')}
      description={t('gameMode.chase.description')}
      scId={`gameMode.${part}.chase`}
      fields={chaseFields(held)}
      labelPrefix="gameMode.chase.fields."
      hintPrefix="gameMode.chase.hints."
      onChange={(name, value) => chase({ ...held, [name]: value })}
      // The tilt alone may hold none: the machine's nose gives it again.
      onClear={name => {
        if (name === 'pitch') chase({ ...held, pitch: undefined })
      }}
      onPatch={values => chase({ ...held, ...values })}
    />
  )
}

/** The fields as `inherited` plays them where the part holds none: a scene's rows show its
 *  project's values, and a row's reset gives the scene that value back. */
function withInheritedDefaults(
  fields: Record<string, FieldSchema>,
  inherited: CharacterFields,
): Record<string, FieldSchema> {
  return Object.fromEntries(
    Object.entries(fields).map(([name, schema]) =>
      inherited[name] === undefined
        ? [name, schema]
        : [name, { ...schema, default: inherited[name] }],
    ),
  )
}

/** How fast the body turns toward where it walks, or looks in first person: the rig's own. */
function TurnRow({ part, shown, hintOf, resetOf, write }: GameModeRowsProps) {
  const { t } = useTranslation()
  const turn = useMoveWrite(part, shown.player.turnSpeed ?? 0, value =>
    write({ field: 'turnSpeed', value }),
  )
  return (
    <NumberField
      min={0}
      step={30}
      {...turn}
      label={t('gameMode.turnSpeed')}
      hint={HINT_LEFT(hintOf('turnSpeed'))}
      scId={`gameMode.${part}.turnSpeed`}
      onReset={resetOf('turnSpeed')}
    />
  )
}

/**
 * Every engine setting of the character (`engine.schema` objects=character), in the groups of
 * `characterGroups.ts`, drawn from the schema: its defaults, bounds and words. A scene's rows show
 * its project's values where it holds none; a reset gives the field back — to the project for a
 * scene, to the engine for the project. The camera's arm and the body's size are not rows: they
 * are the avatar's arm camera's and capsule's, in their Details.
 */
function CharacterRows(props: GameModeRowsProps) {
  const { part, character, write } = props
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const fields = schema?.objects.character
  const modules = useProjectModules()
  const { inherited } = character
  // Held across renders: a scrub redraws its own row of the memoised forms, not every other one.
  const groups = useMemo(
    () =>
      fields
        ? characterGroupsOf(
            withInheritedDefaults(boundedFields(CHARACTER, fields), inherited),
            modules,
          )
        : [],
    [fields, inherited, modules],
  )
  const onChange = useSettingChange((name, value) => write({ field: 'character', name, value }))
  if (!fields) return null
  return (
    <>
      {groups.map(group => (
        <PropertySection
          key={group.id}
          title={t(`gameMode.groups.${group.id}`)}
          description={t(`gameMode.groupHints.${group.id}`)}
          defaultOpen={group.open}
          scId={`gameMode.${part}.${group.id}`}
        >
          <SchemaForm
            fields={group.fields}
            values={character.own}
            scId={`gameMode.${part}.character`}
            words={CHARACTER_WORDS}
            onChange={onChange}
          />
          {group.id === 'walking' && <TurnRow {...props} />}
        </PropertySection>
      ))}
    </>
  )
}

/**
 * The avatar played on foot: an avatar file of the project, spawned at the Player Start the scene
 * begins at. The project may name none (the start alone); a scene names its own or plays its
 * project's, which its reset gives back.
 */
function AvatarFileRow({ part, shown, hintOf, resetOf, write }: GameModeRowsProps) {
  const { t } = useTranslation()
  return (
    <AssetField
      label={t('gameMode.avatar')}
      value={shown.player.avatar ?? null}
      accepts={AVATARS}
      emptyLabel={t('gameMode.avatarNone')}
      // A scene names its own avatar or plays its project's, which its reset gives back.
      clearable={part === 'project'}
      hint={HINT_LEFT(hintOf('avatar'))}
      scId={`gameMode.${part}.avatarFile`}
      resettable
      onReset={resetOf('avatar')}
      onChange={ownGesture((path: string | null) => write({ field: 'avatar', value: path }))}
    />
  )
}

const GUIS: readonly AssetType[] = ['gui']
const INPUT_MAPS: readonly AssetType[] = ['inputMap']

/** The interface over the game, or the player's keys: a project file, or nothing. */
function DocumentRow({
  field,
  part,
  value,
  stacked,
  hintOf,
  resetOf,
  write,
}: Pick<GameModeRowsProps, 'part' | 'hintOf' | 'resetOf' | 'write'> & {
  field: 'gui' | 'controls'
  value: string | null
  /** Several interfaces stacked, from the interface editor: none of the choices names them. */
  stacked?: number
}) {
  const { t } = useTranslation()
  return (
    <AssetField
      label={t(field === 'gui' ? 'details.settings.gui' : 'details.settings.controls')}
      // Several stacked: no choice names them, the row says how many, and opens none.
      value={stacked ? null : value}
      unnamedLabel={stacked ? t('details.settings.guiMany', { number: stacked }) : undefined}
      accepts={field === 'gui' ? GUIS : INPUT_MAPS}
      emptyLabel={t(
        field === 'gui' ? 'details.settings.guiNone' : 'details.settings.controlsBuiltIn',
      )}
      hint={HINT_LEFT(hintOf(field))}
      scId={`gameMode.${part}.${field}`}
      resettable
      onReset={resetOf(field)}
      onChange={ownGesture((path: string | null) => write({ field, value: path }))}
    />
  )
}

/**
 * The rows of a game mode — the player, its character, the interface over the game, the keys
 * — drawn the same for the project and for a scene: only what they show and where they write
 * differ.
 */
export function GameModeRows(props: GameModeRowsProps) {
  const { part, modes, shown, hintOf, resetOf, write } = props
  const { t } = useTranslation()
  const modules = useProjectModules()
  const { player, gui } = shown
  // A vehicle or an aeroplane is a body the physics drives (`moduleOfPlayerMode`): neither offered
  // nor set up while the project switches it off; a scene that plays one keeps it.
  const offered = modes.filter(mode => moduleOn(modules, moduleOfPlayerMode(mode)))
  const machineOn = moduleOn(modules, moduleOfPlayerMode(player.mode))
  return (
    <>
      <ChoiceRow
        label={t('details.settings.playerMode')}
        value={player.mode}
        options={offered}
        prefix="details.settings.playerModes."
        glyphs={PLAYER_MODE_GLYPHS}
        hint={hintOf('mode')}
        scId={`gameMode.${part}.mode`}
        resettable
        onReset={resetOf('mode')}
        onChange={mode => write({ field: 'mode', value: mode })}
      />
      {isOnFoot(player.mode) ? (
        <>
          <AvatarFileRow {...props} />
          <CharacterRows {...props} />
        </>
      ) : (
        machineOn && (
          <>
            <AvatarRow
              avatar={player.avatar}
              flown={player.mode === 'aircraft'}
              scId={`gameMode.${part}.avatar`}
              write={write}
            />
            <ChaseSection camera={player.camera} part={part} write={write} />
          </>
        )
      )}
      <DocumentRow
        field="gui"
        part={part}
        value={gui.length > 1 ? null : (gui[0] ?? null)}
        stacked={gui.length > 1 ? gui.length : undefined}
        hintOf={hintOf}
        resetOf={resetOf}
        write={write}
      />
      <DocumentRow
        field="controls"
        part={part}
        value={shown.controls}
        hintOf={hintOf}
        resetOf={resetOf}
        write={write}
      />
    </>
  )
}
