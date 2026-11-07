import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { act, actionNamed } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'
import { dismissLog, type LogEntry } from '@/stores/editor'

/**
 * What a line says, and what broke under it. Shared with the toasts: the two showed the same
 * thing written twice, which is how they would have come to show it differently.
 *
 * Small and dim, the detail: it is for whoever is asked what went wrong, not for the eye.
 */
export function ActivityListMessage({
  entry,
  clamp,
}: {
  entry: LogEntry
  /**
   * 🛑 `[M]` Cuts the detail to three lines. Asked for rather than defaulted: this is shared with
   * the toasts, which have neither a virtualiser nor a height to hold to, and are the one surface
   * where what broke is read in full.
   */
  clamp: boolean
}) {
  const { t } = useTranslation()

  // A command that failed is written `writeLog(level, action, error)`: the line names the action
  // in the reader's language and puts the error under it, as ADS's message and detail. ADS
  // stores keys rather than sentences; here only the action's title is a key.
  const action = entry.detail === undefined ? actionNamed(entry.source) : undefined
  const message = action ? t(action.title) : entry.text
  const detail = action ? entry.text : entry.detail

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-text text-tiny break-words">{message}</span>
      {detail && (
        <span
          className={cn(
            'text-muted text-mini font-mono break-all',
            clamp ? 'line-clamp-3' : 'whitespace-pre-wrap',
          )}
        >
          {detail}
        </span>
      )}
      {entry.reveal !== undefined && (
        <Button
          className="mt-1 self-start"
          {...HINT_TOP(t('fileInfo.revealHint'))}
          onClick={() => {
            // The toast has said its piece: what it pointed at is on screen now.
            dismissLog(entry.id)
            act('files.reveal', { path: entry.reveal }, 'ui')
          }}
        >
          {t('fileInfo.reveal')}
        </Button>
      )}
    </div>
  )
}
