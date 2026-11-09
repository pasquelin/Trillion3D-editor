import { useSyncExternalStore } from 'react'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { openDocumentIds, useFrontDocument } from './documents'

type Facts = { settling: boolean; project: boolean; levelRead: boolean }

const factsOf = (): Facts => {
  const { known, opening, project } = useProjectStore.getState()
  return {
    settling: !known || opening,
    project: project !== null,
    levelRead: scenePathOf(useLevelStore.getState()) !== null,
  }
}

/**
 * Whether the empty centre is about to be filled: the project's opening has not settled, or a
 * scene is read whose tab is not open yet. The start screen waits for neither — it would flash
 * for that blink, the band's Library with it. A scene whose tab is already open, floated out of
 * the centre, is not on its way. The level's tab is the one id without a path (`documentId`).
 */
export function sceneComing(): boolean {
  const { settling, project, levelRead } = factsOf()
  return settling || (project && levelRead && !openDocumentIds().includes('level'))
}

/** The stores `sceneComing` reads, the tab in front standing for the tabs: one opens in front. */
function subscribe(onChange: () => void): () => void {
  const stops = [
    useProjectStore.subscribe(onChange),
    useLevelStore.subscribe(onChange),
    useFrontDocument.subscribe(onChange),
  ]
  return () => stops.forEach(stop => stop())
}

/** `sceneComing`, followed. */
export const useSceneComing = (): boolean => useSyncExternalStore(subscribe, sceneComing)

const sameFacts = (one: Facts, other: Facts): boolean =>
  one.settling === other.settling &&
  one.project === other.project &&
  one.levelRead === other.levelRead

/**
 * Calls `then` each time a fact `sceneComing` reads from the stores changes — not each edit of
 * the level. The tabs it also reads are the caller's to follow (`useFrontDocument`): an answer
 * cached here would go stale as they move, and miss the change that matters.
 */
export function followSceneComing(then: () => void): () => void {
  let facts = factsOf()
  const check = () => {
    const now = factsOf()
    if (sameFacts(now, facts)) return
    facts = now
    then()
  }
  const stops = [useProjectStore.subscribe(check), useLevelStore.subscribe(check)]
  return () => stops.forEach(stop => stop())
}
