import { useJobs } from '@/stores/jobs'
import { JobRow } from '../JobRow/JobRow'

export type GeneratorRunProps = {
  /** The generation this panel launched, or `null` while none is in flight. */
  jobId: string | null
}

/**
 * How far the generation this panel launched has got, and the way to stop it — in the panel and
 * not only in the status line: a run whose only trace is at the foot of the window reads as a
 * click that did nothing. Ported from AI Desktop Studio.
 */
export function GeneratorRun({ jobId }: GeneratorRunProps) {
  // Its own subscription: a progress tick redraws this row, not the panel and its form.
  const job = useJobs(state => state.jobs.find(one => one.id === jobId) ?? null)
  if (!job) return null

  return (
    // The row of the jobs list, and the `<ul>` its `<li>` asks for: inset by itself, it lines up
    // with the body of the sections around it.
    <ul data-sc="section:generation.run">
      <JobRow job={job} />
    </ul>
  )
}
