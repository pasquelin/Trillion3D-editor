import { afterEach, describe, expect, it, vi } from 'vitest'
import { newId } from './ids'

describe('newId', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('gives a UUID without a prefix and `prefix_…` with one', () => {
    expect(newId()).toMatch(/^[0-9a-f-]{36}$/)
    expect(newId('a')).toMatch(/^a_[0-9a-z]+$/)
  })

  it('still answers where the page has no randomUUID (no secure context)', () => {
    vi.stubGlobal('crypto', {})
    expect(newId()).toMatch(/^[0-9a-z-]+$/)
    expect(newId('tab')).toMatch(/^tab_/)
  })
})
