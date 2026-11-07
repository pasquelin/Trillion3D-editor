import { z } from 'zod'
import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { taskRatio, type TaskWatch } from '@shared/domain/taskProgress'
import { messageOf } from '@shared/guards'
import { newId } from '@/helpers/ids'
import { settledWithin } from '@/helpers/settledWithin'
import { CALL_WAIT_SECONDS } from '@/mcp/protocol'

/** One long task in flight, as the status line reads it. */
export type TaskRow = {
  id: string
  /** What it is working on, already translated. */
  label: string
  /** 0 to 1 across the whole task. */
  ratio: number
}

/** How a task ended: what its work answered, a stop, or the reason it failed. */
type TaskEnd =
  { state: 'done'; result: unknown } | { state: 'cancelled' } | { state: 'failed'; error: string }

/**
 * How many endings are kept, the oldest let go first. An agent may ask again, or late, after a
 * wait that timed out: an ending dropped once `task.wait` returned it would answer « no task ».
 */
export const ENDINGS_KEPT = 20

type TasksState = {
  /** What is running, by the id minted for each. */
  running: Record<string, TaskRow>
  /**
   * How the last tasks of this tab ended, by their id, in the order they ended: what an agent
   * handed an id waits for.
   */
  ended: Record<string, TaskEnd>
  cancelTask: (id: string) => void
  begin: (row: TaskRow) => void
  step: (id: string, ratio: number) => void
  end: (id: string, how: TaskEnd) => void
}

/**
 * The stop of each running task, outside the state: an `AbortController` is not something a
 * component renders, and a store that held one would put it in every snapshot comparison.
 */
const stops = new Map<string, AbortController>()

/**
 * The long tasks in flight — AI Desktop Studio's `stores/tasks.ts`, without the half that follows
 * its main process. A TASK, not an export: whatever else takes seconds can wear the same row.
 */
export const useTasks = create<TasksState>()(set => ({
  running: {},
  ended: {},

  cancelTask: id => stops.get(id)?.abort(),

  begin: row => set(state => ({ running: { ...state.running, [row.id]: row } })),

  // An id that has ended is ignored: a row re-created by a late step would sit at 100 % with nothing
  // left to remove it. A ratio that has not moved is ignored too, or every subscriber redraws.
  step: (id, ratio) =>
    set(state => {
      const row = state.running[id]
      return row && row.ratio !== ratio
        ? { running: { ...state.running, [id]: { ...row, ratio } } }
        : state
    }),

  end: (id, how) =>
    set(state => {
      // An id is a UUID, never a number, so the record keeps the order the tasks ended in.
      const endings: [string, TaskEnd][] = [...Object.entries(state.ended), [id, how]]
      return {
        running: withoutKey(state.running, id),
        ended: Object.fromEntries(endings.slice(-ENDINGS_KEPT)),
      }
    }),
}))

/** Nothing, once the stop is pressed. Never rejects: a stop is a decision, not a fault. */
const stopped = (signal: AbortSignal): Promise<null> =>
  new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))

/**
 * How long a wait for a task or a compile (`task.wait`, `compile.wait`) holds an agent's call, in
 * seconds: within what the bridge allows a call (`CALL_WAIT_SECONDS`).
 */
export const WaitSeconds = z.number().min(1).max(CALL_WAIT_SECONDS).default(30)

/** A task under way: the id the status line and an agent know it by, and how it ends. */
type StartedTask<T> = {
  id: string
  /** What the work answers, `null` once stopped; a failure rejects. */
  done: Promise<T | null>
}

/**
 * Starts one long task under a row the status line shows and a button that stops it. The row goes
 * whichever way it ends, including a throw, and how it ended stays for `waitForTask`.
 */
export function startTask<T>(
  label: string,
  work: (watch: TaskWatch) => Promise<T>,
): StartedTask<T> {
  const id = newId()
  const controller = new AbortController()
  stops.set(id, controller)
  useTasks.getState().begin({ id, label, ratio: 0 })

  const running = work({
    onStep: (done, total) => useTasks.getState().step(id, taskRatio(done, total)),
    signal: controller.signal,
  })
  // Observed here as well as awaited below, so a failure that arrives after a stop is not an
  // unhandled rejection. It is simply not reported: a stop the person asked for is not a fault.
  void running.catch(() => {})

  const settle = async (): Promise<T | null> => {
    let how: TaskEnd = { state: 'cancelled' }
    try {
      const result = await Promise.race([running, stopped(controller.signal)])
      if (controller.signal.aborted) return null
      how = { state: 'done', result }
      return result
    } catch (error) {
      // The signal rather than the error's own shape: a loop stopped mid-await throws whatever it
      // was in, and a stop the person asked for is not a fault to report.
      if (controller.signal.aborted) return null
      how = { state: 'failed', error: messageOf(error) }
      throw error
    } finally {
      stops.delete(id)
      useTasks.getState().end(id, how)
    }
  }
  return { id, done: settle() }
}

/** How a task stands: running, as the status line shows it, or how it ended. */
type TaskStanding = ({ state: 'running' } & TaskRow) | ({ id: string } & TaskEnd)

function standingOf(id: string): TaskStanding | undefined {
  const { running, ended } = useTasks.getState()
  const how = ended[id]
  if (how) return { id, ...how }
  const row = running[id]
  return row && { state: 'running', ...row }
}

/**
 * Waits until a task ends, at most `ms`, then answers how it stands — the way an agent follows a
 * task an action handed back by its id, as `compile.wait` follows a compile.
 */
export function waitForTask(id: string, ms: number): Promise<TaskStanding> {
  const now = standingOf(id)
  if (!now) {
    return Promise.reject(
      new Error(
        `No task ${id} in this tab, running or among the last ${ENDINGS_KEPT} ended (tasks.list lists those running)`,
      ),
    )
  }
  return settledWithin(
    ms,
    listener => useTasks.subscribe(listener),
    () => {
      const standing = standingOf(id)
      return standing?.state === 'running' ? undefined : standing
    },
    () => standingOf(id) ?? now,
  )
}
