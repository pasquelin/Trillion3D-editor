import { useMemo, useSyncExternalStore } from 'react'
import { listeners } from '@/helpers/listeners'
import { writeLog } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { projectUrl, startProjectUrls } from '@/vfs/projectUrls'
import { messageOf } from '@shared/guards'

/** Project files as URLs for `<img>`, once the service worker that serves them is running. */

type UrlsState = 'pending' | 'ready' | 'failed'

let state: UrlsState = 'pending'
let started = false
const settled = listeners()

async function prepare(): Promise<void> {
  try {
    await startProjectUrls()
    state = 'ready'
  } catch (error) {
    state = 'failed'
    writeLog('warning', 'content', messageOf(error))
  }
  settled.emit()
}

function subscribe(listener: () => void): () => void {
  const stop = settled.on(listener)
  if (!started) {
    started = true
    void prepare()
  }
  return stop
}

/** Whether project files answer at their URL yet: the worker that serves them starts lazily. */
export function useProjectUrlsReady(): boolean {
  return useSyncExternalStore(subscribe, () => state) === 'ready'
}

/**
 * The URL of a project file, or null while the worker starts (or when it cannot). `version`
 * (the file's modified time) is what renews it: a write elsewhere leaves this picture alone.
 */
export function useProjectFileUrl(path: string | null, version: number): string | null {
  const ready = useProjectUrlsReady()
  // The URL names the project: one opened since is another URL, for a file of the same path.
  const project = useProjectStore(state => state.record?.id)
  return useMemo(
    // `version` is in the list on purpose: `projectUrl` stamps the file's revision into the URL.
    () => (ready && path ? projectUrl(path, project) : null),
    [ready, path, version, project],
  )
}
