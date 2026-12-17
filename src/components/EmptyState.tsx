import { useTranslation } from 'react-i18next'
import { Button } from './Button'
import { ProgressBar } from './ProgressBar'
import { UiIcon } from './UiIcon'
import { cn } from '@/helpers/cn'
import { formatPercent } from '@/helpers/format'
import { HINT_TOP } from '@/helpers/tooltip'

/** A way out of an empty panel: what it says, and what it does. */
type EmptyStateAction = {
  label: string
  /** What the label does not say — required, so a way out is never a word on its own. */
  hint: string
  onClick: () => void
}

export type EmptyStateProps = {
  icon: string
  message: string
  /**
   * The step of the wait under way, in a smaller line under the sentence, which names the whole —
   * the editor loading, and the step it is at. Its first letter is a capital, as a line's: a step
   * also said inside a sentence is written in lower case. The bar, if any, measures it.
   */
  step?: string
  /** The way out, for a panel whose emptiness the user can act on. */
  action?: EmptyStateAction
  /**
   * A second way out, for an emptiness that has two — no project is either one to open or one
   * to make, and offering only the first is the half that was missing. Both wear the same
   * button: neither is the lesser, and a third would be a menu rather than an empty state.
   */
  secondary?: EmptyStateAction
  /**
   * What the machine said, under the sentence the studio wrote. A named reason still does not say
   * WHICH file or which server, and for a failure nothing recognised it is all there is to show.
   * Left as it came — it is quoted, not written.
   */
  detail?: string
  /**
   * How far the work the panel waits on has gone, 0 to 1: a bar and its percentage under the
   * sentence, which names them. Absent where nothing measures the wait — a bar on a guess would
   * promise what the studio cannot keep.
   */
  progress?: number
  /**
   * The sentence and its step are said again to a reader of the page each time they change
   * (`role="status"`): for a wait that moves on by itself. Those alone — the bar's every tick read
   * out would drown them.
   *
   * Such a wait holds its place too: its lines keep one width and the bar its room, drawn or not,
   * so a step of another length, or a count that comes and goes, moves nothing on the screen — it
   * jumped by half a bar each time, a layout shift the page was measured by.
   */
  live?: boolean
}

/**
 * Message for a panel with no content. An unexplained empty dock reads as a bug.
 *
 * The actions are labels and callbacks rather than free nodes: every panel offers its way out
 * the same way, and a node would let each one grow its own button.
 */
export function EmptyState({
  icon,
  message,
  step,
  action,
  secondary,
  detail,
  progress,
  live = false,
}: EmptyStateProps) {
  const { i18n } = useTranslation()
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="relative flex flex-col items-center gap-3">
        <UiIcon path={icon} size={32} className="text-muted/40" />
        <div
          className={cn('flex flex-col items-center gap-1', live && 'w-64 max-w-full')}
          {...(live && { role: 'status', 'aria-live': 'polite' })}
        >
          <p className={cn('text-muted max-w-56 text-xs leading-relaxed', live && 'w-full')}>
            {message}
          </p>
          {step && (
            <p
              className={cn(
                'text-muted text-tiny max-w-64 leading-relaxed first-letter:uppercase',
                live && 'w-full',
              )}
            >
              {step}
            </p>
          )}
        </div>

        {/* The figure under the bar rather than beside it: as it grows, nothing moves sideways.
            A live wait holds the bar's room while nothing counts it: the same box, unseen. */}
        {(progress !== undefined || live) && (
          <div
            className={cn(
              'flex w-40 flex-col items-center gap-1.5',
              progress === undefined && 'invisible',
            )}
            aria-hidden={progress === undefined || undefined}
          >
            <ProgressBar ratio={progress ?? 0} label={step ?? message} className="w-full" />
            <span className="text-muted text-tiny tabular-nums">
              {formatPercent(progress ?? 0, i18n.language)}
            </span>
          </div>
        )}

        {detail !== undefined && detail !== '' && (
          <pre className="text-muted text-tiny m-0 max-w-72 break-words whitespace-pre-wrap">
            {detail}
          </pre>
        )}

        {(action || secondary) && (
          <div
            className={cn(
              'flex flex-wrap items-center justify-center gap-2',
              // A live wait's way out comes while it stands: hung under it, out of the flow,
              // so the wait keeps its place as it comes.
              live && 'absolute top-full left-1/2 mt-3 w-max -translate-x-1/2',
            )}
          >
            {action && (
              <Button {...HINT_TOP(action.hint)} onClick={action.onClick}>
                {action.label}
              </Button>
            )}
            {secondary && (
              <Button {...HINT_TOP(secondary.hint)} onClick={secondary.onClick}>
                {secondary.label}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
