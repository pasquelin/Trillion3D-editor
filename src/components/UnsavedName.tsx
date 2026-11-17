import { cn } from '@/helpers/cn'

/**
 * A document's name with the mark of the work its file lacks — bold, then an accent star —, one
 * look wherever it is named: its tab, a crumb of the Sequence editor's trail.
 */
export function UnsavedName({ name, unsaved }: { name: string; unsaved: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-0.5">
      <span className={cn('min-w-0 truncate', unsaved && 'font-semibold')}>{name}</span>
      {unsaved ? <span className="text-accent-ink shrink-0">*</span> : null}
    </span>
  )
}
