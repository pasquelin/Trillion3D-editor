import { beforeEach, describe, expect, it } from 'vitest'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { clearLog, useLogStore, writeLog, writeLogOnce } from '@/stores/editor'

/**
 * `writeLog` is called all over the editor with the levels it had before ADS's journal: each one
 * has to land as one of ADS's three levels, under a topic the filters can read.
 */

const last = () => useLogStore.getState().entries[0]

beforeEach(() => {
  clearLog()
})

describe('a line written to the Output Log', () => {
  it('comes first: the journal reads newest first', () => {
    writeLog('info', 'editor', 'first')
    writeLog('info', 'editor', 'second')

    expect(useLogStore.getState().entries.map(entry => entry.text)).toEqual(['second', 'first'])
  })

  it('reads a warning as ADS’s warn', () => {
    writeLog('warning', 'engine', 'Shadows are off')

    expect(last()).toMatchObject({ level: 'warn', topic: 'document' })
  })

  it('reads an agent’s line as information about the assistant', () => {
    writeLog('info', 'mcp', 'level.addActor ok')

    expect(last()).toMatchObject({ level: 'info', topic: 'assistant', source: 'mcp' })
  })

  it('reads what a game says as information about the game', () => {
    writeLog('info', 'game', 'Hello')

    expect(last()).toMatchObject({ level: 'info', topic: 'game' })
  })

  it('files a failing action under the domain it belongs to', () => {
    writeLog('warning', 'project.open', 'No project named Moss')

    expect(last()).toMatchObject({ level: 'warn', topic: 'project' })
  })

  it('files what it cannot place under the interface', () => {
    writeLog('error', 'cmd editor.state', 'Bad input')

    expect(last()?.topic).toBe('shell')
  })

  it('keeps its first line as the message and the rest as the detail', () => {
    writeLog('error', 'script', 'main.ts:1:1 Unexpected token\nmain.ts:4:2 Missing brace')

    expect(last()).toMatchObject({
      text: 'main.ts:1:1 Unexpected token',
      detail: 'main.ts:4:2 Missing brace',
    })
  })

  it('takes a detail its writer names', () => {
    writeLog('error', 'content', 'moss.png could not be imported', { detail: 'HTTP 404' })

    expect(last()).toMatchObject({ topic: 'library', detail: 'HTTP 404' })
  })

  it('raises no more than three toasts, the newest kept', () => {
    for (const n of [1, 2, 3, 4]) writeLog('error', 'cmd', `failure ${n}`)

    expect(useLogStore.getState().unread.map(entry => entry.text)).toEqual([
      'failure 4',
      'failure 3',
      'failure 2',
    ])
  })

  // Kept as lines come and go rather than recounted: the oldest failure pushed out past the
  // limit leaves the count with it.
  it('counts its failures, those pushed out past the limit no longer', () => {
    writeLog('error', 'cmd', 'oldest failure')
    for (let n = 0; n < 499; n++) writeLog('info', 'editor', `line ${n}`)
    expect(useLogStore.getState().failures).toBe(1)

    writeLog('warning', 'editor', 'one line too many')

    expect(useLogStore.getState()).toMatchObject({ failures: 0 })
    expect(useLogStore.getState().entries).toHaveLength(500)
  })

  it('is gone with its toast once the log is cleared', () => {
    writeLog('error', 'cmd', 'failure')

    clearLog()

    expect(useLogStore.getState()).toMatchObject({ entries: [], unread: [], failures: 0 })
  })
})

describe('a line written once', () => {
  const texts = () =>
    useLogStore.getState().entries.map(entry => [entry.level, entry.source, entry.text])

  it('is not added again while the log holds it, under the same level and source', () => {
    writeLogOnce('warning', 'engine', 'No WebGPU: its WGSL lacks a feature')
    writeLogOnce('warn', 'engine', 'No WebGPU: its WGSL lacks a feature\nand a detail')

    expect(texts()).toEqual([['warn', 'engine', 'No WebGPU: its WGSL lacks a feature']])
  })

  it('is added under another source or another level', () => {
    writeLogOnce('warning', 'engine', 'No WebGPU')
    writeLogOnce('warning', 'viewport', 'No WebGPU')
    writeLogOnce('error', 'engine', 'No WebGPU')

    expect(texts()).toEqual([
      ['error', 'engine', 'No WebGPU'],
      ['warn', 'viewport', 'No WebGPU'],
      ['warn', 'engine', 'No WebGPU'],
    ])
  })

  it('is said again once the log no longer holds it', () => {
    writeLogOnce('warning', 'engine', 'No WebGPU')
    clearLog()
    writeLogOnce('warning', 'engine', 'No WebGPU')

    expect(texts()).toEqual([['warn', 'engine', 'No WebGPU']])
  })
})

describe('editor.readLog', () => {
  const readLog = EDITOR_ACTIONS.find(action => action.name === 'editor.readLog')

  // The store holds the newest first, as the panel draws it; an agent reads a story forwards.
  it('returns the last lines, oldest first', () => {
    for (const n of [1, 2, 3]) writeLog('info', 'editor', `line ${n}`)

    const lines = readLog?.run({ last: 2 }, 'mcp')

    expect(lines).toEqual([
      expect.objectContaining({ text: 'line 2' }),
      expect.objectContaining({ text: 'line 3' }),
    ])
  })
})
