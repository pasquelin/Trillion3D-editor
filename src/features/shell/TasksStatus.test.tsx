// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { ok } from '@/testing/actions-fixtures'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { startTask, useTasks, type TaskRow } from '@/stores/tasks'
import { TASK_ACTIONS } from './taskActions'
import { TasksStatus } from './TasksStatus'

const showing = (...rows: TaskRow[]): void => {
  useTasks.setState({ running: Object.fromEntries(rows.map(row => [row.id, row])) })
}

beforeAll(() => registerActions(TASK_ACTIONS))
beforeEach(() => useTasks.setState({ running: {}, ended: {} }))

describe('the tasks indicator', () => {
  it('says nothing while nothing is running', () => {
    const { container } = render(<TasksStatus />)
    expect(container.childElementCount).toBe(0)
  })

  it('counts what is running and averages how far along it is', () => {
    showing({ id: 'a', label: 'Coucher', ratio: 0.4 }, { id: 'b', label: 'Bande', ratio: 0.8 })
    render(<TasksStatus />)

    expect(screen.getByRole('button').textContent).toContain('2 tâches')
    expect(screen.getByRole('button').textContent).toContain('60')
  })

  it('says what opening it does, which its own face never shows', () => {
    showing({ id: 'a', label: 'Coucher', ratio: 0.4 })
    render(<TasksStatus />)

    expect(screen.getByRole('button').getAttribute('data-tooltip-content')).toBe(
      'Ouvre la liste des tâches en cours',
    )
  })

  it('names each one by what it is working on, and stops the one pressed', async () => {
    const { watched, running } = endless('Export du ciel Dusk')
    render(<TasksStatus />)

    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByText('Export du ciel Dusk')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Interrompre cette tâche' }))

    await waitFor(() => expect(watched.stopped).toBe(true))
    await expect(running).resolves.toBeNull()
  })
})

/** A task that runs until it is stopped, its id, and whether it was. */
function endless(label: string) {
  const watched = { stopped: false }
  const { id, done } = startTask(label, watch => {
    watch.signal?.addEventListener('abort', () => {
      watched.stopped = true
    })
    return new Promise<string>(() => {})
  })
  return { id, watched, running: done }
}

describe('the tasks, for an agent', () => {
  it('lists each by its id, what it works on and how far along it is', async () => {
    const { id, running } = endless('Export du ciel Dusk')
    useTasks.getState().step(id, 0.25)

    expect(await ok('tasks.list', {})).toEqual([{ id, label: 'Export du ciel Dusk', ratio: 0.25 }])
    useTasks.getState().cancelTask(id)
    await running
  })

  // The status line's Stop, open to an agent that started a sky export.
  it('stops one by its id, and says so', async () => {
    const { id, watched, running } = endless('Export du ciel Dusk')

    expect(await ok('task.cancelLocalTask', { taskId: id })).toEqual({ stopped: true })
    expect(watched.stopped).toBe(true)
    await expect(running).resolves.toBeNull()
    expect(await ok('tasks.list', {})).toEqual([])
  })

  // A click that arrived late is an answer, not a failure.
  it('answers that nothing stopped for an id no longer running', async () => {
    expect(await ok('task.cancelLocalTask', { taskId: 'gone' })).toEqual({ stopped: false })
  })

  // What an export answers once it outlasts the bridge's call: the id, followed here to its end.
  it('waits on one by its id, and says how it ended', async () => {
    const { id, running } = endless('Export du ciel Dusk')
    expect(await ok('task.wait', { taskId: id, seconds: 1 })).toEqual({
      id,
      state: 'running',
      label: 'Export du ciel Dusk',
      ratio: 0,
    })

    const waited = ok('task.wait', { taskId: id, seconds: 50 })
    await ok('task.cancelLocalTask', { taskId: id })
    expect(await waited).toEqual({ id, state: 'cancelled' })
    await running
  })

  it('refuses to wait past the bridge’s call, or on an id this tab never ran', async () => {
    const { id, running } = endless('Export du ciel Dusk')
    expect((await runAction('task.wait', { taskId: id, seconds: 51 })).ok).toBe(false)
    expect((await runAction('task.wait', { taskId: 'nowhere' })).ok).toBe(false)
    useTasks.getState().cancelTask(id)
    await running
  })
})
