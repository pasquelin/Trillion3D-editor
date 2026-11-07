// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { SectionFoldScope } from '@/components/SectionFoldScope'
import { anySectionOpen, useSectionFolds } from '@/stores/sectionFolds'
import { useSectionFold } from './useSectionFold'

function Section({ name }: { name: string }) {
  const { open } = useSectionFold(true)
  return <span>{`${name}:${open ? 'open' : 'folded'}`}</span>
}

const inPanel = (panel: string | null, name: string) => (
  <SectionFoldScope.Provider value={panel}>
    <Section name={name} />
  </SectionFoldScope.Provider>
)

describe('the fold order of a panel', () => {
  it('folds that panel and no other, then unfolds it', () => {
    render(
      <>
        {inPanel('details', 'details')}
        {inPanel('generator', 'generator')}
        {inPanel(null, 'window')}
      </>,
    )
    act(() => useSectionFolds.getState().askAllSections('details'))
    expect(screen.getByText('details:folded')).toBeTruthy()
    expect(screen.getByText('generator:open')).toBeTruthy()
    expect(screen.getByText('window:open')).toBeTruthy()
    expect(anySectionOpen(useSectionFolds.getState(), 'details')).toBe(false)
    expect(anySectionOpen(useSectionFolds.getState(), 'generator')).toBe(true)

    act(() => useSectionFolds.getState().askAllSections('details'))
    expect(screen.getByText('details:open')).toBeTruthy()
  })

  it('answers nothing for sections no panel orders', () => {
    render(inPanel(null, 'window'))
    expect(useSectionFolds.getState().sectionsOpen.size).toBe(0)
  })

  it('leaves a section mounted after the order on its own default', () => {
    act(() => useSectionFolds.getState().askAllSections('details'))
    render(inPanel('details', 'late'))
    expect(screen.getByText('late:open')).toBeTruthy()
  })
})
