import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startTask, useTasks, waitForTask } from './tasks'

beforeEach(() => useTasks.setState({ running: {}, ended: {} }))

const onlyRow = () => {
  const [row] = Object.values(useTasks.getState().running)
  if (!row) throw new Error('No row is running')
  return row
}

describe('a long task in flight', () => {
  it('shows a row for as long as it runs, and takes it away when it ends', async () => {
    let release = (): void => {}
    const running = startTask(
      'Coucher',
      () =>
        new Promise<string>(resolve => {
          release = () => resolve('Coucher')
        }),
    ).done

    expect(onlyRow()).toMatchObject({ label: 'Coucher', ratio: 0 })

    release()
    await expect(running).resolves.toBe('Coucher')
    expect(useTasks.getState().running).toEqual({})
  })

  it('moves the needle as the work reports it', async () => {
    const seen: number[] = []

    await startTask('Coucher', watch => {
      watch.onStep?.(3, 6)
      seen.push(onlyRow().ratio)
      return Promise.resolve(null)
    }).done

    expect(seen).toEqual([0.5])
  })

  // A failure is reported by whoever asked; a row left behind would be a bar nothing removes.
  it('takes the row away when the work throws, and lets the failure through', async () => {
    await expect(
      startTask('Coucher', () => Promise.reject(new Error('no file'))).done,
    ).rejects.toThrow('no file')

    expect(useTasks.getState().running).toEqual({})
  })
})

describe('stopping one', () => {
  it('aborts the work, and takes the row away at the press', async () => {
    const seen: AbortSignal[] = []
    const running = startTask('Bande', watch => {
      if (watch.signal) seen.push(watch.signal)
      return new Promise<string>(() => {})
    }).done

    useTasks.getState().cancelTask(onlyRow().id)

    expect(seen[0]?.aborted).toBe(true)
    await expect(running).resolves.toBeNull()
    expect(useTasks.getState().running).toEqual({})
  })

  // A stop is a decision, not a fault: nothing downstream has to learn a second shape.
  it('answers nothing rather than the throw the loop unwound with', async () => {
    const running = startTask(
      'Coucher',
      watch =>
        new Promise<string>((_resolve, reject) => {
          watch.signal?.addEventListener('abort', () => reject(new Error('aborted mid-face')))
        }),
    ).done

    useTasks.getState().cancelTask(onlyRow().id)

    await expect(running).resolves.toBeNull()
  })
})

describe('a report arriving late', () => {
  // A row made again by a late step would sit there with nothing left to remove it.
  it('does not bring back a row that has ended', async () => {
    let late = (): void => {}
    await startTask('Coucher', watch => {
      late = () => watch.onStep?.(1, 2)
      return Promise.resolve(null)
    }).done

    late()

    expect(useTasks.getState().running).toEqual({})
  })
})

describe('waiting on one by its id', () => {
  afterEach(() => vi.useRealTimers())

  /** A task that runs until `release` is called with what it answers. */
  function held() {
    let release = (_answer: string): void => {}
    const task = startTask('Coucher', () => new Promise<string>(resolve => (release = resolve)))
    return { task, release: (answer: string) => release(answer) }
  }

  it('answers it still runs once the wait is over, with its row', async () => {
    vi.useFakeTimers()
    const { task, release } = held()
    useTasks.getState().step(task.id, 0.5)
    const waited = waitForTask(task.id, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await waited).toEqual({ id: task.id, state: 'running', label: 'Coucher', ratio: 0.5 })
    release('Coucher')
    await task.done
  })

  it('answers what it ended with as soon as it ends, and again later', async () => {
    const { task, release } = held()
    const waited = waitForTask(task.id, 60_000)
    release('Sky/Dusk')
    expect(await waited).toEqual({ id: task.id, state: 'done', result: 'Sky/Dusk' })
    expect(await waitForTask(task.id, 1)).toEqual({
      id: task.id,
      state: 'done',
      result: 'Sky/Dusk',
    })
  })

  it('says a stop, and a failure with its reason', async () => {
    const { task } = held()
    useTasks.getState().cancelTask(task.id)
    expect(await waitForTask(task.id, 60_000)).toEqual({ id: task.id, state: 'cancelled' })

    const failing = startTask('Coucher', () => Promise.reject(new Error('no file')))
    await expect(failing.done).rejects.toThrow('no file')
    expect(await waitForTask(failing.id, 1)).toEqual({
      id: failing.id,
      state: 'failed',
      error: 'no file',
    })
  })

  it('refuses an id this tab never ran', async () => {
    await expect(waitForTask('nowhere', 1)).rejects.toThrow(/No task nowhere/)
  })

  // A tab that runs tasks for hours must not hold every ending it ever had.
  it('keeps the last twenty endings, letting the oldest go', async () => {
    const tasks = Array.from({ length: 21 }, () => startTask('Coucher', async () => null))
    await Promise.all(tasks.map(task => task.done))
    expect(Object.keys(useTasks.getState().ended)).toEqual(tasks.slice(1).map(task => task.id))
    await expect(waitForTask(tasks[0].id, 1)).rejects.toThrow(/No task/)
    expect(await waitForTask(tasks[1].id, 1)).toMatchObject({ state: 'done' })
  })
})
