import { afterEach, describe, expect, it, vi } from 'vitest'
import { DownloadFailed, fetchBytes } from './assetRead'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a download that brings no file', () => {
  it('carries the status, and a message that leaves the signed query out', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }))

    const failed = fetchBytes('https://cdn/a.png?Signature=secret&Key-Pair-Id=k')

    await expect(failed).rejects.toBeInstanceOf(DownloadFailed)
    await expect(failed).rejects.toMatchObject({
      status: 403,
      message: 'https://cdn/a.png: HTTP 403',
    })
  })

  it('says a request that got no answer as such, with no status', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })

    await expect(fetchBytes('https://cdn/a.png?Signature=secret')).rejects.toMatchObject({
      status: null,
      message: 'https://cdn/a.png: no answer',
    })
  })
})
