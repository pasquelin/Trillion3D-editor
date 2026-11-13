import { describe, expect, it } from 'vitest'

/** Every source of the editor, as text, read through Vite (`src` has no filesystem). */
const SOURCES: Record<string, string> = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** The worlds disposed by hand: the way out itself, and the game's sounds, a world of no engine. */
const OWN_WAY: ReadonlySet<string> = new Set([
  '/src/runtime/worldGone.ts',
  '/src/runtime/audio/gameSounds.ts',
])

describe('an engine world', () => {
  it('is disposed through `disposeWorld`, which tells who follows its models', () => {
    const byHand = Object.entries(SOURCES)
      .filter(([path]) => !path.endsWith('.test.ts') && !OWN_WAY.has(path))
      .filter(([, text]) => /\bworld\??\.dispose\(\)/.test(text))
      .map(([path]) => path)

    expect(byHand).toEqual([])
  })
})
