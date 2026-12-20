// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { cleanup, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { PICTURES } from '@shared/domain/asset'
import { AssetField } from './AssetField'

vi.mock('@/features/content/useThumbnail', () => ({ useThumbnail: () => undefined }))

/** A project of `count` pictures, in at most two hundred folders. */
const project = (count: number): string[] =>
  Array.from(
    { length: count },
    (_, at) =>
      `Images/Set${String(at % 200).padStart(3, '0')}/Picture${String(at).padStart(5, '0')}.png`,
  )

/** A project of twenty thousand pictures, and one of twenty, its measure under the same load. */
const MANY = project(20_000)
const FEW = project(20)

/**
 * How many times longer twenty thousand files may take than twenty: near five on a quiet machine
 * (about 90 ms against 20 to open), while a list that drew every row would take hundreds. A ratio,
 * not a time: the whole suite loads the machine, which took one opening past two seconds.
 */
const SLOWER_AT_MOST = 25

/** The field over `files`, its list opened: the time the opening took, in milliseconds. */
async function opened(files: string[]): Promise<number> {
  render(
    <AssetField label="Texture" accepts={PICTURES} files={files} value={null} onChange={vi.fn()} />,
  )
  const started = performance.now()
  await userEvent.click(screen.getByRole('combobox', { name: 'Texture' }))
  await screen.findAllByRole('menuitemradio')
  return performance.now() - started
}

/** The time `text` takes to be typed in the opened list's search, in milliseconds. */
async function searched(text: string): Promise<number> {
  const started = performance.now()
  await userEvent.type(screen.getByRole('searchbox'), text)
  return performance.now() - started
}

/** The middle of three runs of `measure`: one run, slowed or sped by the load, sets no ratio. */
async function median(measure: () => Promise<number>): Promise<number> {
  const runs: number[] = []
  for (let run = 0; run < 3; run++) {
    runs.push(await measure())
    cleanup()
  }
  return runs.sort((a, b) => a - b)[1] ?? 0
}

/** A loaded machine slows the twenty thousand files past the default 5 s: the ratio judges. */
const LOADED_MS = 30_000

/**
 * The list draws only the rows on screen: a project of twenty thousand files must open nearly as
 * fast as one of twenty, and a search through them stay instant. The small project opens and is
 * searched first, unmeasured, so neither measure pays the first run's warm-up.
 */
describe('the list of an asset field over a big project', () => {
  it(
    'draws the rows in sight alone, whatever the project holds',
    async () => {
      await opened(FEW)
      cleanup()
      const few = await median(() => opened(FEW))
      const many = await opened(MANY)
      const rows = screen.getAllByRole('menuitemradio')

      // The window of a virtual list, « None » included: tens of rows, never thousands.
      expect(rows.length).toBeGreaterThan(5)
      expect(rows.length).toBeLessThan(80)
      expect(many).toBeLessThan(few * SLOWER_AT_MOST)
    },
    LOADED_MS,
  )

  it(
    'finds one file among them by what is typed',
    async () => {
      await opened(FEW)
      await searched('Picture00019')
      cleanup()
      const few = await median(async () => {
        await opened(FEW)
        return searched('Picture00019')
      })
      await opened(MANY)
      const many = await searched('Picture19999')

      expect(screen.getAllByRole('menuitemradio').map(row => row.textContent)).toEqual([
        'Picture19999.png',
      ])
      expect(many).toBeLessThan(few * SLOWER_AT_MOST)
    },
    LOADED_MS,
  )

  it('reaches the last file with the keys, scrolled into sight', async () => {
    const onChange = vi.fn()
    render(
      <AssetField
        label="Texture"
        accepts={PICTURES}
        files={MANY}
        value={MANY.at(-2) ?? null}
        onChange={onChange}
      />,
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Texture' }))
    await screen.findByRole('searchbox')

    await userEvent.keyboard('{ArrowDown}{Enter}')

    expect(onChange).toHaveBeenCalledWith(MANY.at(-1))
  })
})
