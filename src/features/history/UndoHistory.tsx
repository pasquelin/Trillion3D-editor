import { mdiDeleteSweepOutline, mdiHistory } from '@mdi/js'
import { memo, useEffect, useRef, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { EmptyState } from '@/components/EmptyState'
import { FIELD_HELP, PANEL_SCROLL } from '@/components/panelStyles'
import { documentIdParts, useFrontDocument } from '@/features/shell/documents'
import { ROW_SUBJECT, rowSkin } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { kept } from '@/helpers/format'
import { HINT_TOP, TIP_BOTTOM } from '@/helpers/tooltip'
import { actorsById } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { basename } from '@/vfs/types'
import { useFrontHistory } from './historySources'
import { stepFacts, type StepFacts } from './historyLabels'

/** The step kinds no action names — a drag of the handles, a brush stroke — by their command id. */
const KIND_TITLES: Record<string, string> = {
  move: 'undoHistory.kinds.move',
  terrain: 'undoHistory.kinds.terrain',
  foliage: 'undoHistory.kinds.foliage',
  sequencer: 'undoHistory.kinds.sequencer',
  'files.move': 'undoHistory.kinds.files',
}

function stepTitle(step: Pick<StepFacts, 'title' | 'kind'>, t: TFunction): string {
  if (step.title) return t(step.title)
  return t(KIND_TITLES[step.kind] ?? 'undoHistory.kinds.edit')
}

/** The actors a step named, by their names today; « +2 » past two. */
function actorsText(ids: readonly string[], level: Level | null, t: TFunction): string {
  const byId = level ? actorsById(level) : null
  const names = ids.flatMap(id => byId?.get(id)?.name ?? [])
  if (names.length <= 2) return names.join(', ')
  return t('undoHistory.andMore', { names: names.slice(0, 2).join(', '), count: names.length - 2 })
}

const CLOCKS = new Map<string, Intl.DateTimeFormat>()

const clockOf = (at: number, language: string): string =>
  kept(
    CLOCKS,
    language,
    () =>
      new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  ).format(at)

/**
 * The Undo History over the document in front — the scene, or a material,
 * an interface, a particle system, a sequence, a control map, an animation graph: every step
 * oldest first, the ones undone after the current one and greyed, a click on any of them a jump
 * there (`history.undoTo`).
 * Drawn with the rows of ADS's history list (`HistoryRow`): one line, the subject taking what is
 * left, the time at the end.
 */
export function UndoHistory() {
  const { t } = useTranslation()
  const source = useFrontHistory()
  const history = source?.history
  // The code editor keeps its own undo, in the text, which it lists to no one: said, not hidden.
  const codeInFront = documentIdParts(useFrontDocument(state => state.id))?.kind === 'code'
  const current = useRef<HTMLButtonElement>(null)

  // The step the scene stands on stays in sight, as a log follows its last line.
  // A block body: Chrome's `scrollIntoView` answers a promise, which React would take for a cleanup.
  useEffect(() => {
    void current.current?.scrollIntoView({ block: 'nearest' })
  }, [history])

  if (!source || !history)
    return <EmptyState icon={mdiHistory} message={t('undoHistory.noLevel')} />
  const applied = history.past.length
  const commands = [...history.past, ...history.future]
  if (commands.length === 0)
    return <EmptyState icon={mdiHistory} message={t('undoHistory.empty')} />

  const path = source.path ?? undefined
  return (
    <div className={PANEL_SCROLL} role="list">
      {codeInFront && source.kind === 'level' && (
        <p className={cn(FIELD_HELP, 'm-0 px-2 py-1')}>{t('undoHistory.codeOwn')}</p>
      )}
      <StartRow
        path={path}
        name={source.kind === 'level' ? null : basename(path ?? '')}
        trimmed={history.dropped !== null}
        current={applied === 0}
      />
      {commands.map((command, index) => (
        <StepRow
          key={index}
          path={path}
          applied={index + 1}
          done={index < applied}
          current={index === applied - 1}
          facts={stepFacts(command)}
          ref={index === applied - 1 ? current : undefined}
        />
      ))}
    </div>
  )
}

/** Before the first step listed: the file as opened, or as the oldest step kept left it. */
function StartRow({
  path,
  name,
  trimmed,
  current,
}: {
  path: string | undefined
  /** The document's file name; null for the scene. */
  name: string | null
  trimmed: boolean
  current: boolean
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      role="listitem"
      aria-current={current || undefined}
      data-selected={current ? '' : undefined}
      data-sc="field:undoHistory.start"
      {...HINT_TOP(t(trimmed ? 'undoHistory.trimmedHint' : 'undoHistory.startHint'))}
      onClick={() => act('history.undoTo', { path, step: 0 }, 'ui')}
      className={cn(
        rowSkin(current),
        'flex h-(--sc-control) w-full shrink-0 cursor-pointer items-center gap-2 border-none',
        'px-2 text-left',
      )}
    >
      <span className={cn(ROW_SUBJECT, 'text-muted italic')}>
        {trimmed
          ? t('undoHistory.trimmed')
          : name === null
            ? t('undoHistory.start')
            : t('undoHistory.startOf', { name })}
      </span>
    </button>
  )
}

/**
 * One step. Memoised and fed no callback, its facts the same object while its command stays: a
 * gizmo step redraws the step it extends, not the hundred above it — the jump is read off the row.
 * The names are an answer, not the level: a move leaves them as they were.
 */
const StepRow = memo(function StepRow({
  path,
  applied,
  done,
  current,
  facts,
  ref,
}: {
  path: string | undefined
  /** How many entries stand applied once this one is: what a jump to it asks for. */
  applied: number
  /** Applied now, rather than undone and waiting for a redo. */
  done: boolean
  /** The last applied: where the scene stands. */
  current: boolean
  facts: StepFacts
  ref?: Ref<HTMLButtonElement>
}) {
  const { t, i18n } = useTranslation()
  const actors = useLevelStore(state => actorsText(facts.actors, state.level, t))
  return (
    <button
      ref={ref}
      type="button"
      role="listitem"
      aria-current={current || undefined}
      data-selected={current ? '' : undefined}
      data-sc={`field:undoHistory.step.${applied}`}
      {...HINT_TOP(t(done ? 'undoHistory.undoToHint' : 'undoHistory.redoToHint'))}
      onClick={() => act('history.undoTo', { path, step: applied }, 'ui')}
      className={cn(
        rowSkin(current),
        'flex h-(--sc-control) w-full shrink-0 cursor-pointer items-center gap-2 border-none',
        'px-2 text-left',
      )}
    >
      <span className={cn(ROW_SUBJECT, 'flex-none shrink-0', !done && 'text-muted')}>
        {stepTitle(facts, t)}
      </span>
      <span className="text-muted min-w-0 flex-1 truncate text-xs">{actors}</span>
      {facts.at !== null && (
        <span className="text-muted shrink-0 text-xs tabular-nums">
          {clockOf(facts.at, i18n.language)}
        </span>
      )}
    </button>
  )
})

/** The panel's title row: « Discard History ». */
export function UndoHistoryActions() {
  const { t } = useTranslation()
  const source = useFrontHistory()
  const some = source !== null && source.history.past.length + source.history.future.length > 0
  return (
    <ToolButton
      icon={mdiDeleteSweepOutline}
      label={t('undoHistory.clear')}
      description={t(some ? 'undoHistory.clearHint' : 'undoHistory.clearNone')}
      tooltip={TIP_BOTTOM}
      variant="header"
      disabled={!some}
      onClick={() => act('history.clear', { path: source?.path ?? undefined }, 'ui')}
    />
  )
}
