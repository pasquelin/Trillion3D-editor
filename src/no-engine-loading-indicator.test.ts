import type { World, WorldOptions } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { EDITOR_WORLD, editorWorldOptions, openEditorWorld } from '@/engine/engineSettings'

/**
 * No world the editor makes shows the engine's loading indicator: that veil is for a page that
 * shows a world alone — a website's example, the exported game's player —, and the editor says its
 * own loading (its start screen, its view's message, its Play's). The author's order of
 * 2 December 2026.
 *
 * Read in the sources: every `createWorld(…)` and `createGame(…)` call writes
 * `loadingIndicator: false` or `EDITOR_WORLD` in its own arguments, but those `ELSEWHERE` lists, by
 * file, with the reason the option is set elsewhere or kept. An `openEditorWorld(…)` call passes by
 * itself: its options are `EDITOR_WORLD`'s, checked below on every path. An entry whose file no longer makes
 * such a call fails too: the list only says what is.
 *
 * Not seen: a call through a renamed import or a variable holding the function.
 */
const SOURCES: Record<string, string> = import.meta.glob(
  ['./**/*.{ts,tsx}', '!./**/*{.test,-fixtures}.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)

/** The calls that make a world, or a game that makes one. */
const MAKERS = /\b(createWorld|createGame)\(/g

/** The files whose calls do not write the option, and why. */
const ELSEWHERE: Record<string, string> = {
  './engine/viewport.ts':
    'makes its world through `openEditorWorld`, which lays `EDITOR_WORLD` over every option',
  './runtime/game.ts':
    'the exported player’s page keeps the engine’s indicator; the editor’s Play passes `loadingIndicator: false` to `createGame`',
  './runtime/player.ts':
    'the exported player: a page that shows the game alone, with no loading of its own',
}

/** The text of the arguments of the call whose `(` is at `open`. */
function argumentsAt(source: string, open: number): string {
  let depth = 0
  for (let at = open; at < source.length; at++) {
    const char = source[at]
    if (char === '(') depth++
    else if (char === ')' && --depth === 0) return source.slice(open + 1, at)
  }
  return source.slice(open + 1)
}

/** Each call of `source` that makes a world, by the line it starts on, and its arguments. */
function makersOf(source: string): { line: number; args: string }[] {
  const calls: { line: number; args: string }[] = []
  for (const match of source.matchAll(MAKERS)) {
    const start = match.index
    // The function's own declaration is no call.
    if (/function\s+$/.test(source.slice(Math.max(0, start - 12), start))) continue
    const line = source.slice(0, start).split('\n').length
    calls.push({ line, args: argumentsAt(source, start + match[0].length - 1) })
  }
  return calls
}

describe('the engine’s loading indicator in the editor', () => {
  it('is turned off by every world the editor makes', () => {
    const missing: string[] = []
    for (const [file, source] of Object.entries(SOURCES)) {
      if (file in ELSEWHERE) continue
      for (const { line, args } of makersOf(source))
        if (!/\bloadingIndicator:\s*false\b|\bEDITOR_WORLD\b/.test(args))
          missing.push(`${file}:${line}`)
    }
    expect(missing).toEqual([])
  })

  it('lists only files that make a world, with their reason', () => {
    const stale = Object.keys(ELSEWHERE).filter(
      file => SOURCES[file] === undefined || makersOf(SOURCES[file]).length === 0,
    )
    expect(stale).toEqual([])
  })

  it('is handed by the game to its world, as its caller asks', () => {
    const calls = makersOf(SOURCES['./runtime/game.ts'] ?? '')
    expect(calls.map(({ args }) => /\boptions\.loadingIndicator\b/.test(args))).toEqual([true])
  })

  it('is off for the scene’s view, on every path of its world', () => {
    expect(EDITOR_WORLD.loadingIndicator).toBe(false)
    expect(editorWorldOptions({ project: null, level: null }).loadingIndicator).toBe(false)
    const asked: WorldOptions[] = []
    // `as`: what `openEditorWorld` hands back is the maker's, which the test never reads.
    const world = {} as World
    openEditorWorld(options => (asked.push(options), world), { project: null, level: null })
    // A world the engine refuses so is made again with the editor's own options alone.
    openEditorWorld(
      options => {
        asked.push(options)
        if (asked.length === 2) throw new Error('refused')
        return world
      },
      { project: null, level: null },
    )
    expect(asked.map(options => options.loadingIndicator)).toEqual([false, false, false])
  })
})
