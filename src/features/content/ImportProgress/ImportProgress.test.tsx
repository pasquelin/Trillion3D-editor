// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { ImportProgress } from './ImportProgress'
import { cancelImport, endImport, queueImports, startImport, useImports } from './importQueue'

const { runAction } = vi.hoisted(() => ({
  runAction: vi.fn(async () => ({ ok: true, data: {} })),
}))

vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  runAction,
}))

describe('ImportProgress', () => {
  beforeEach(() => {
    useImports.setState({ progress: {} })
  })

  // The band costs a whole row above the browser: with nothing on its way, it takes none.
  it('takes no height when nothing is being imported', () => {
    const { container } = render(<ImportProgress />)

    expect(container.childElementCount).toBe(0)
  })

  it('drops a row once its file is written, and keeps a failure until it is dismissed', () => {
    const [written, broken] = queueImports(['a.png', 'b.png'])
    endImport(written ?? '', false)
    endImport(broken ?? '', true)
    render(<ImportProgress />)

    expect(screen.queryByText('a.png')).toBeNull()
    expect(screen.getByText('b.png')).toBeInTheDocument()
  })

  it('skips a file stopped while it waited', () => {
    const [id = ''] = queueImports(['c.png'])
    cancelImport(id)

    expect(startImport(id)).toBe(false)
    expect(useImports.getState().progress[id]).toBeUndefined()
  })

  // A dropped folder queues every file at once: the band scrolls rather than push the browser out.
  it('scrolls rather than grow when a folder is dropped whole', () => {
    queueImports(Array.from({ length: 200 }, (_, index) => `f${index}.png`))
    render(<ImportProgress />)

    const list = screen.getByRole('list')

    expect(list).toHaveClass('max-h-40', 'overflow-y-auto', 'pr-2')
    expect(list.querySelectorAll('li')).toHaveLength(200)
  })
})

describe('a download on its way', () => {
  beforeEach(() => {
    useImports.setState({ progress: {} })
  })

  it('offers no way to stop a transfer under way, which cannot stop halfway', () => {
    const [row] = queueImports(['stone'])
    startImport(row ?? '', 'fetching')
    render(<ImportProgress />)

    expect(screen.getByText(i18n.t('assets.badge.fetching'))).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('takes no room once the file is in', () => {
    const [row] = queueImports(['stone'])
    startImport(row ?? '', 'fetching')
    endImport(row ?? '', false)
    render(<ImportProgress />)

    expect(screen.queryByRole('list')).toBeNull()
  })

  it('keeps a failure with its sentence until it is dismissed', async () => {
    const [row] = queueImports(['stone'])
    endImport(row ?? '', true, 'errors.network')
    render(<ImportProgress />)

    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('errors.network'))
    await userEvent.click(screen.getByRole('button', { name: i18n.t('ingest.dismiss') }))
    expect(useImports.getState().progress).toEqual({})
  })
})
