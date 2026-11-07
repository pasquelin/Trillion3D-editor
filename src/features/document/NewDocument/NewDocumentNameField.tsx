import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/Input'
import { FILE_EXTENSION } from '@/components/styles'
import { cn } from '@/helpers/cn'

export type NewDocumentNameFieldProps = {
  /** What the file name ends in, shown after the field; `null` for a project, which is a folder. */
  extension: string | null
  value: string
  onChange: (name: string) => void
  /** The refusal shown under the field, so the input can point at it — `null` while there is none. */
  refusalId: string | null
  ref: React.Ref<HTMLInputElement>
}

/**
 * What the document is called, and the file it becomes.
 *
 * Labelled where it shows, not by an `aria-label`: two bare fields under one heading leave
 * nothing to tell them apart, for a reader of either kind.
 *
 * ADS's field without its format list: every kind the editor makes has one file to its name.
 */
export function NewDocumentNameField({
  extension,
  value,
  onChange,
  refusalId,
  ref,
}: NewDocumentNameFieldProps) {
  const { t } = useTranslation()
  const nameId = useId()
  const extensionId = useId()
  const described = [extension === null ? null : extensionId, refusalId].filter(Boolean).join(' ')

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={nameId} className="text-muted text-xs">
        {t('documents.nameField')}
      </label>
      <div className="flex items-center gap-2">
        <Input
          ref={ref}
          data-sc="field:newDocument.name"
          id={nameId}
          aria-describedby={described || undefined}
          value={value}
          className="flex-1 text-xs"
          onChange={event => onChange(event.target.value)}
        />
        {extension !== null && (
          <span id={extensionId} className={cn(FILE_EXTENSION, 'shrink-0 text-xs')}>
            {extension}
          </span>
        )}
      </div>
    </div>
  )
}
