import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { ENDINGS_KEPT, useTasks, waitForTask, WaitSeconds } from '@/stores/tasks'

/**
 * The editor's own long tasks — a sky export — which the status line shows and stops: listed,
 * waited on and stopped by an agent the same way, by the id each was given. AI Desktop Studio's
 * `task.cancelLocalTask`; the studio names the running ones in its briefing, an agent here asks.
 */
export const TASK_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'tasks.list',
    title: 'actions.tasks.list',
    description:
      'Returns the long tasks the editor is running now in this tab — a sky export, for one — each with its id, its label (what it works on, in the editor language) and its ratio (how far along, 0 to 1). Empty when nothing runs. Cloud generations are not tasks: jobs.list has them. Changes nothing on screen.',
    input: z.object({}),
    risk: 'read',
    run: () => Object.values(useTasks.getState().running),
  }),
  defineAction({
    name: 'task.wait',
    title: 'actions.task.wait',
    description: `Waits until a long task of this tab ends — a sky export skybox.export handed back as { taskId } — at most \`seconds\`, then answers how it stands: { id, state: "running", label, ratio } while it runs (call it again), or how it ended: { id, state: "done", result } with what its work answered (an export's folder and files), { id, state: "cancelled" } once stopped, { id, state: "failed", error }. Refused for an id that is neither running nor among the last ${ENDINGS_KEPT} tasks that ended in this tab. Changes nothing on screen.`,
    input: z.object({
      taskId: z.string().min(1),
      seconds: WaitSeconds,
    }),
    risk: 'read',
    run: ({ taskId, seconds }) => waitForTask(taskId, seconds * 1000),
  }),
  defineAction({
    name: 'task.cancelLocalTask',
    title: 'actions.task.cancelLocalTask',
    description:
      'Stops a long task the editor is running in this tab, by the id tasks.list gives or the action that started it handed back — what the Stop button of the status line does. The task writes nothing more, files it already wrote stay, and the action that started it answers { cancelled: true }, or task.wait { state: "cancelled" } once that action has handed back its id. Answers { stopped: true }, or { stopped: false } for an id no longer running: a stop that came late, not a failure.',
    input: z.object({ taskId: z.string().min(1) }),
    // A stop removes no file: what was written stays, as `compile.cancel`'s does.
    risk: 'edit',
    run: ({ taskId }) => {
      const { running, cancelTask } = useTasks.getState()
      if (!running[taskId]) return { stopped: false }
      cancelTask(taskId)
      return { stopped: true }
    },
  }),
]
