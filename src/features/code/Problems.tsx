import { mdiAlertCircleOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useDeferredValue, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { rowSkin } from '@/components/styles'
import { act } from '@/core/actions/registry'
import type { InputMapProblem } from '@/features/input/inputMapProblems'
import { useInputMapProblems } from '@/features/input/useInputMapProblems'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import type { MapCheckIssue, ScenePlace } from '@/model/mapCheck'
import { startOverNothing } from '@/model/playerGround'
import { panelSpec, type PanelId } from '@/features/shell/panels'
import { useLevelStore } from '@/stores/level'
import { basename } from '@/vfs/types'
import { useCodeProblems } from './codeProblems'
import { useMapCheck } from './useMapCheck'

/** The sentence a control-map problem says, built-in contexts named as such. */
function inputMapText(problem: InputMapProblem, t: TFunction): string {
  if (problem.kind === 'duplicateId') return t('game.inputMap.duplicateId', { id: problem.id })
  if (problem.kind === 'missingControls')
    return t('game.inputMap.missingControls', { name: basename(problem.path) })
  const { action, loser, winner } = problem
  // The fold sorts by priority, so a winner never stands lower than the map it overwrites.
  const reason =
    winner.priority > loser.priority
      ? t('code.inputMap.higher')
      : winner.path === null
        ? t('code.inputMap.builtInLast')
        : t('code.inputMap.later')
  const builtIn = loser.path === null ? loser : winner.path === null ? winner : null
  if (!builtIn)
    return t('code.inputMap.overwrite', { winner: winner.id, loser: loser.id, action, reason })
  const map = builtIn === loser ? winner : loser
  return t('code.inputMap.overwriteBuiltIn', {
    map: map.id,
    builtIn: builtIn.id,
    action,
    winner: winner.id,
    reason,
  })
}

/**
 * The file a click opens: the map that loses the action, the winner when that one is built in;
 * none for a player map the project no longer holds.
 */
function inputMapFile(problem: InputMapProblem): string | null {
  if (problem.kind === 'missingControls') return null
  return problem.kind === 'duplicateId' ? problem.path : (problem.loser.path ?? problem.winner.path)
}

/** The panel where a path the scene's own settings, terrains or foliage cite is changed. */
const SCENE_PANELS: Record<ScenePlace, PanelId> = {
  settings: 'details',
  world: 'landscape',
  foliage: 'foliage',
}

/** Selects what the issue is about and brings it into the view, as a Message Log token does. */
const showActors = (ids: string[]) => () => {
  act('level.select', { ids })
  act('viewport.frame', { ids })
}

type MapCheckRowWords = Pick<ProblemRowProps, 'text' | 'hint' | 'place' | 'onOpen'>

/** The sentence an actor's Map Check issue says, and what to do about it. */
function actorIssueWords(
  issue: Exclude<MapCheckIssue, { kind: 'sceneFile' | 'startSequence' | 'startSequenceThen' }>,
  t: TFunction,
) {
  const name = issue.actorName
  switch (issue.kind) {
    case 'missingFile':
      return {
        text: t('code.mapCheck.missingFile', { name, path: issue.path }),
        fix: t('code.mapCheck.missingFileFix'),
      }
    case 'materialFile':
      return {
        text: t('code.mapCheck.materialFile', {
          name,
          material: basename(issue.material),
          path: issue.path,
        }),
        fix: t('code.mapCheck.materialFileFix'),
      }
    case 'modelSource':
      return {
        text:
          issue.reason === 'empty'
            ? t('code.mapCheck.modelEmpty', { name })
            : t('code.mapCheck.modelNotManifest', { name, path: issue.path }),
        fix: t('code.mapCheck.modelFix'),
      }
    case 'nothingToPlay':
      return issue.what === 'sound'
        ? { text: t('code.mapCheck.noSound', { name }), fix: t('code.mapCheck.noSoundFix') }
        : issue.what === 'effect'
          ? { text: t('code.mapCheck.noEffect', { name }), fix: t('code.mapCheck.noEffectFix') }
          : {
              text: t('code.mapCheck.noSequence', { name }),
              fix: t('code.mapCheck.noSequenceFix'),
            }
    case 'playerTrigger':
      return {
        text:
          issue.reason === 'none'
            ? t('code.mapCheck.triggerNone', { name })
            : t('code.mapCheck.triggerMissing', { name }),
        fix: t('code.mapCheck.triggerFix'),
      }
    case 'playerEvent':
      return { text: t('code.mapCheck.eventNone', { name }), fix: t('code.mapCheck.eventFix') }
    case 'playerEnd':
      return {
        text:
          issue.what === 'scene'
            ? t('code.mapCheck.endNoScene', { name })
            : t('code.mapCheck.endNoSequence', { name }),
        fix: t('code.mapCheck.endFix'),
      }
    case 'playerBinding':
      return {
        text: t('code.mapCheck.bindingMissing', { name }),
        fix: t('code.mapCheck.bindingFix'),
      }
    case 'eventThen': {
      const { event, path } = issue
      const sequence = basename(issue.sequence)
      return {
        text:
          path !== null
            ? t('code.mapCheck.thenMissing', { name, event, sequence, path })
            : issue.what === 'scene'
              ? t('code.mapCheck.thenNoScene', { name, event, sequence })
              : t('code.mapCheck.thenNoSequence', { name, event, sequence }),
        fix: t('code.mapCheck.thenFix'),
      }
    }
    case 'startsOverlap':
      return {
        text: t('code.mapCheck.startsOverlap', { name, other: issue.otherName }),
        fix: t('code.mapCheck.startsOverlapFix'),
      }
    case 'constraintBody': {
      const which =
        issue.body === 'actorA' ? t('code.mapCheck.firstBody') : t('code.mapCheck.secondBody')
      const said = { name, which, body: issue.bodyName }
      return {
        text:
          issue.reason === 'none'
            ? t('code.mapCheck.constraintNone', said)
            : issue.reason === 'missing'
              ? t('code.mapCheck.constraintMissing', said)
              : t('code.mapCheck.constraintNoPhysics', said),
        fix: t('code.mapCheck.constraintFix'),
      }
    }
  }
}

/**
 * The sentence an issue of the game mode's start sequence says — its own, its end's, an event's
 * it leads to —, and what to do about it besides choosing it in the Game mode panel.
 */
function startIssueWords(
  issue: Extract<MapCheckIssue, { kind: 'startSequence' | 'startSequenceThen' }>,
  t: TFunction,
): { text: string; fix?: string } {
  if (issue.kind === 'startSequenceThen') {
    const { event, path } = issue
    const sequence = basename(issue.sequence)
    return {
      text:
        path !== null
          ? t('code.mapCheck.startThenMissing', { event, sequence, path })
          : issue.what === 'scene'
            ? t('code.mapCheck.startThenNoScene', { event, sequence })
            : t('code.mapCheck.startThenNoSequence', { event, sequence }),
      fix: t('code.mapCheck.thenFix'),
    }
  }
  if (issue.field === 'sequence')
    return { text: t('code.mapCheck.startSequence', { path: issue.path }) }
  if (issue.path !== null) return { text: t('code.mapCheck.startEndMissing', { path: issue.path }) }
  return {
    text:
      issue.field === 'endScene'
        ? t('code.mapCheck.startEndNoScene')
        : t('code.mapCheck.startEndNoSequence'),
  }
}

/** A Map Check issue as a row: its sentence, what to do about it, and where a click goes. */
function mapCheckWords(issue: MapCheckIssue, t: TFunction): MapCheckRowWords {
  if (issue.kind === 'sceneFile') {
    const panel = SCENE_PANELS[issue.place]
    const where = t(panelSpec(panel).title)
    return {
      text: t('code.mapCheck.sceneFile', { path: issue.path, place: where }),
      hint: t('code.mapCheck.sceneFileFix', { place: where }),
      place: null,
      onOpen: () => {
        // Details show the scene's settings only while no actor stands in front of them.
        if (issue.place === 'settings') act('level.select', { ids: [] })
        act('editor.showPanel', { panel })
      },
    }
  }
  if (issue.kind === 'startSequence' || issue.kind === 'startSequenceThen') {
    const { text, fix } = startIssueWords(issue, t)
    const where = t('code.mapCheck.startSequenceFix', { place: t(panelSpec('gameMode').title) })
    return {
      text,
      hint: fix ? `${fix} ${where}` : where,
      place: null,
      onOpen: () => act('editor.showPanel', { panel: 'gameMode' }),
    }
  }
  const { text, fix } = actorIssueWords(issue, t)
  const both = issue.kind === 'startsOverlap'
  const select = both
    ? t('code.mapCheck.selectBoth')
    : t('code.mapCheck.select', { name: issue.actorName })
  return {
    text,
    hint: `${fix} ${select}`,
    place: issue.actorName,
    onOpen: showActors(both ? [issue.actorId, issue.otherId] : [issue.actorId]),
  }
}

type ProblemRowProps = {
  scId: string
  /** The dot's colour: what kind of trouble it is. */
  tone: string
  text: string
  /** Where it is, at the end of the row. */
  place: string | null
  hint: string | undefined
  onOpen: (() => void) | null
}

export function ProblemRow({ scId, tone, text, place, hint, onOpen }: ProblemRowProps) {
  return (
    <li>
      <button
        type="button"
        className={cn(rowSkin(false), 'flex w-full items-baseline gap-2 px-2 py-1 text-left')}
        data-sc={`field:${scId}`}
        // A row with nowhere to go still has to be read: refused, not dimmed.
        aria-disabled={!onOpen || undefined}
        {...(hint ? HINT_TOP(hint) : {})}
        onClick={() => onOpen?.()}
      >
        <span className={cn('text-tiny', tone)}>●</span>
        <span className="text-small min-w-0 flex-1 truncate">{text}</span>
        {place && <span className="text-muted text-tiny whitespace-nowrap">{place}</span>}
      </button>
    </li>
  )
}

/**
 * What the type worker has to say, over every script of the project, and what the control maps
 * will do to each other once a game starts — first, being a cause where a script's error is often
 * the consequence (ADS's `troubles`). One click opens the line, or the map. Before them all, a
 * Player Start the scene gives nothing to stand on: Play would only show the fall.
 */
export function Problems() {
  const { t } = useTranslation()
  const problems = useCodeProblems(state => state.problems)
  const maps = useInputMapProblems()
  // Deferred as the Map Check is: a drag's frames go first.
  const level = useDeferredValue(useLevelStore(state => state.level))
  const bare = useMemo(() => (level ? startOverNothing(level) : null), [level])
  const issues = useMapCheck()

  if (problems.length === 0 && maps.length === 0 && !bare && issues.length === 0) {
    return <EmptyState icon={mdiAlertCircleOutline} message={t('code.noProblems')} />
  }

  return (
    <ul className="h-full overflow-y-auto pe-2">
      {bare && (
        <ProblemRow
          scId="code.playerStartProblem"
          tone="text-warning"
          text={t('code.playerStart.overNothing', { name: bare.name })}
          place={null}
          hint={t('code.playerStart.fix', { name: bare.name })}
          onOpen={() => act('level.select', { ids: [bare.id] })}
        />
      )}
      {issues.map((issue, at) => {
        const words = mapCheckWords(issue, t)
        return (
          <ProblemRow
            // Two issues may say the same of one actor (one path cited by two fields).
            key={`${at}:${words.text}`}
            scId="code.mapCheckProblem"
            tone={issue.severity === 'error' ? 'text-danger' : 'text-warning'}
            {...words}
          />
        )
      })}
      {maps.map(problem => {
        const file = inputMapFile(problem)
        const text = inputMapText(problem, t)
        return (
          <ProblemRow
            key={`${file}:${text}`}
            scId="code.inputMapProblem"
            tone="text-warning"
            text={text}
            place={file && basename(file)}
            hint={file ? t('code.inputMap.open', { name: basename(file) }) : undefined}
            onOpen={file ? () => act('files.open', { path: file }) : null}
          />
        )
      })}
      {problems.map(problem => (
        <ProblemRow
          key={`${problem.path}:${problem.line}:${problem.column}:${problem.message}`}
          scId="code.problem"
          tone={problem.severity === 'error' ? 'text-danger' : 'text-warning'}
          text={problem.message}
          place={t('code.at', { line: problem.line, column: problem.column })}
          hint={t('code.openProblem')}
          onOpen={() =>
            act('code.open', { path: problem.path, line: problem.line, column: problem.column })
          }
        />
      ))}
    </ul>
  )
}
