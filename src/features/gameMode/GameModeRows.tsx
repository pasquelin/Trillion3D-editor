import type { ActionResult } from '@/core/actions/registry'
import { useShallow } from 'zustand/react/shallow'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import { fileOrNone, NO_FILE, useDocumentChoices } from '@/features/details/documentChoices'
import { useWriteOnRelease } from '@/hooks/useWriteOnRelease'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { GameModeField, PlayedGameMode } from '@/model/gameMode'
import { isOnFoot, type Level, type PlayerMode } from '@/model/level'
import { useLevelStore } from '@/stores/level'

/** How fast and how often the player may move: the same bounds for the project and a scene. */
const MOVES = {
  walkSpeed: { min: 0.5, step: 0.5 },
  jumpSpeed: { min: 0.5, step: 0.1 },
  jumps: { min: 1, max: 5, step: 1 },
}

/** One row changed, as the part that draws it writes it: the project's or the scene's. */
export type GameModeChange =
  | { field: 'mode'; value: PlayerMode }
  | { field: 'walkSpeed' | 'jumpSpeed' | 'jumps'; value: number }
  | { field: 'pawn'; value: string }
  /** Null: no interface, the built-in keys. */
  | { field: 'gui' | 'controls'; value: string | null }

type GameModeRowsProps = {
  /** Names the rows' handles apart, and says how a drag is written: see `useMoveWrite`. */
  part: 'project' | 'scene'
  modes: readonly PlayerMode[]
  /** The game mode as it plays, the project's or the scene's; only a scene has a pawn. */
  shown: Pick<PlayedGameMode, 'gui' | 'controls'> & {
    player: Pick<PlayedGameMode['player'], 'mode' | 'walkSpeed' | 'jumpSpeed' | 'jumps' | 'pawn'>
  }
  /** The sentence each row's tooltip says. */
  hintOf: (field: GameModeField) => string
  /** What the row's reset does, live only while the part holds its own value. */
  resetOf: (field: GameModeField) => (() => void) | undefined
  /** May answer the action's result: a refused project write lets a dragged value go. */
  write: (change: GameModeChange) => Promise<ActionResult> | void
}

/** The meshes a vehicle or an aircraft mode may drive, by the name the scene stores. */
function meshNames(actors: Level['actors'] | undefined): string[] {
  return (actors ?? []).flatMap(actor => (actor.kind === 'mesh' ? [actor.name] : []))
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
function PawnRow({
  pawn,
  scId,
  write,
}: {
  pawn: string | undefined
  scId: string
  write: GameModeRowsProps['write']
}) {
  const { t } = useTranslation()
  // Compared by content: an actor dragged in the viewport does not redraw the row.
  const meshes = useLevelStore(useShallow(state => meshNames(state.level?.actors)))
  return (
    <SelectField<string>
      label={t('details.settings.pawn')}
      value={pawn && meshes.includes(pawn) ? pawn : null}
      unnamedLabel={t('details.settings.pawnNone')}
      options={meshes.map(name => ({ value: name, label: name }))}
      hint={HINT_LEFT(t('details.settings.pawnHint'))}
      scId={scId}
      onChange={ownGesture(value => write({ field: 'pawn', value }))}
    />
  )
}

/** Walk, jump and jumps: what a body on foot reads. */
function MoveRows({ part, shown, hintOf, resetOf, write }: GameModeRowsProps) {
  const { t } = useTranslation()
  const { player } = shown
  const walk = useMoveWrite(part, player.walkSpeed, value => write({ field: 'walkSpeed', value }))
  const jump = useMoveWrite(part, player.jumpSpeed, value => write({ field: 'jumpSpeed', value }))
  const jumps = useMoveWrite(part, player.jumps, value =>
    write({ field: 'jumps', value: Math.round(value) }),
  )
  return (
    <>
      <NumberField
        {...MOVES.walkSpeed}
        {...walk}
        label={t('details.settings.walkSpeed')}
        hint={HINT_LEFT(hintOf('walkSpeed'))}
        scId={`gameMode.${part}.walkSpeed`}
        onReset={resetOf('walkSpeed')}
      />
      <NumberField
        {...MOVES.jumpSpeed}
        {...jump}
        label={t('details.settings.jumpSpeed')}
        hint={HINT_LEFT(hintOf('jumpSpeed'))}
        scId={`gameMode.${part}.jumpSpeed`}
        onReset={resetOf('jumpSpeed')}
      />
      <SliderField
        {...MOVES.jumps}
        {...jumps}
        label={t('details.settings.jumps')}
        hint={HINT_LEFT(hintOf('jumps'))}
        scId={`gameMode.${part}.jumps`}
        onReset={resetOf('jumps')}
      />
    </>
  )
}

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
  const choices = useDocumentChoices(
    field === 'gui' ? 'gui' : 'inputMap',
    value,
    t(field === 'gui' ? 'details.settings.guiNone' : 'details.settings.controlsBuiltIn'),
  )
  return (
    <SelectField<string>
      label={t(field === 'gui' ? 'details.settings.gui' : 'details.settings.controls')}
      // Several stacked: no choice names them, the row says how many.
      value={stacked ? null : (value ?? NO_FILE)}
      options={choices}
      unnamedLabel={stacked ? t('details.settings.guiMany', { number: stacked }) : undefined}
      hint={HINT_LEFT(hintOf(field))}
      scId={`gameMode.${part}.${field}`}
      resettable
      onReset={resetOf(field)}
      onChange={ownGesture(path => write({ field, value: fileOrNone(path) }))}
    />
  )
}

/**
 * The rows of a game mode — the player, its moves, the interface over the game, the player's keys
 * — drawn the same for the project and for a scene: only what they show and where they write
 * differ.
 */
export function GameModeRows(props: GameModeRowsProps) {
  const { part, modes, shown, hintOf, resetOf, write } = props
  const { t } = useTranslation()
  const { player, gui } = shown
  return (
    <>
      <SelectField<string>
        label={t('details.settings.playerMode')}
        value={player.mode}
        options={modes.map(mode => ({
          value: mode,
          label: t(`details.settings.playerModes.${mode}`),
        }))}
        hint={HINT_LEFT(hintOf('mode'))}
        scId={`gameMode.${part}.mode`}
        resettable
        onReset={resetOf('mode')}
        onChange={ownGesture(mode => {
          const chosen = modes.find(one => one === mode)
          if (chosen) write({ field: 'mode', value: chosen })
        })}
      />
      {isOnFoot(player.mode) ? (
        <MoveRows {...props} />
      ) : (
        <PawnRow pawn={player.pawn} scId={`gameMode.${part}.pawn`} write={write} />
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
