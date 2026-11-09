import { describe, expect, it } from 'vitest'
import { besideColumn } from './paneColumn'

/** Where a bar laid beside a pane's tool column goes, once the column is measured. */
describe('a bar beside the tool column', () => {
  it('stands on the shared gauge until the column is measured', () => {
    expect(besideColumn(undefined)).toBeUndefined()
  })

  // Its margin clears the rulers: on the first frame too, its width has to give their room up.
  it('gives up the rulers’ room before the column is measured as well', () => {
    expect(besideColumn(undefined, 20)).toEqual({
      maxWidth: 'calc(100% - var(--sc-pane-aside) - 20px - 0.5rem)',
    })
  })

  it('starts past the column by the pane’s inset, and stops that inset short of the far edge', () => {
    expect(besideColumn(80)).toEqual({
      insetInlineStart: 'calc(80px + 1rem)',
      maxWidth: 'calc(100% - 80px - 1.5rem)',
    })
  })

  it('gives up the rulers’ room as well, which its margin already takes', () => {
    expect(besideColumn(80, 20)?.maxWidth).toBe('calc(100% - 100px - 1.5rem)')
  })
})
