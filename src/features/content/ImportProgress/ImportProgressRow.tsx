import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { ProgressRow } from '@/components/ProgressRow'
import { TONE_TEXT } from '@/components/styles'
import { cancelImport, type ImportRow } from './importQueue'

export type ImportProgressRowProps = {
  entry: ImportRow
}

/**
 * One file being imported — ADS's `ImportProgressRow`. Memoized because each change keeps the
 * identity of every row it does not touch: one stage change then re-renders one row, not all.
 *
 * No bar: writing a file into the project has nothing to measure, and `ProgressRow` draws none
 * for a stage without a ratio rather than an empty one. A file being written or downloaded has no
 * button: the transfer cannot be stopped halfway, and a button there would promise it.
 */
export const ImportProgressRow = memo(function ImportProgressRow({
  entry,
}: ImportProgressRowProps) {
  const { t } = useTranslation()
  const failed = entry.stage === 'failed'
  const working = entry.stage === 'writing' || entry.stage === 'fetching'
  const statuses: Record<ImportRow['stage'], string> = {
    queued: t('ingest.queued'),
    writing: t('content.importing.writing'),
    fetching: t('assets.badge.fetching'),
    failed: t('ingest.failed'),
  }

  return (
    <ProgressRow
      label={entry.name}
      status={statuses[entry.stage]}
      tone={failed ? 'danger' : 'muted'}
      {...(working
        ? {}
        : {
            cancel: {
              label: entry.stage === 'queued' ? t('content.importing.cancel') : t('ingest.dismiss'),
              onClick: () => cancelImport(entry.id),
            },
          })}
      detail={
        failed && entry.reason !== undefined ? (
          <span role="alert" className={`${TONE_TEXT.danger} text-tiny`}>
            {t(entry.reason)}
          </span>
        ) : undefined
      }
    />
  )
})
