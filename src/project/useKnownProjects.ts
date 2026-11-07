import { useEffect } from 'react'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { relistProjects, useKnownRecords } from './projects'

export type KnownProjects = {
  /** Newest created first; `null` until the browser's database has answered. */
  projects: readonly ProjectRecord[] | null
  /** Reads the list again — after a project was forgotten, or when a menu opens. */
  reload: () => void
}

/** Read again by whoever wants the rows of another tab too: a menu opening. */
const reload = (): void => void relistProjects()

/**
 * The projects this browser knows, for the lists that offer them: one list, which every write of
 * a record brings up to date, whoever made it. Read again when the open project changes too, since
 * another tab may have made one meanwhile.
 */
export function useKnownProjects(): KnownProjects {
  const open = useProjectStore(state => state.record?.id ?? null)
  const projects = useKnownRecords(state => state.records)
  useEffect(reload, [open])
  return { projects, reload }
}
