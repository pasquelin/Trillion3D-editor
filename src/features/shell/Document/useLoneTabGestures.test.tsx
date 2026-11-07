// @vitest-environment jsdom
import { useRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@/testing/library-fixtures'
import { useLoneTabGestures } from './useLoneTabGestures'

function Floating({
  tabs,
  onMenu,
  onRename,
}: {
  tabs: number
  onMenu: () => void
  onRename: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  useLoneTabGestures(host)
  return (
    <div ref={host}>
      <div className="dv-groupview-floating">
        <div className="dv-void-container" />
        <div className="dv-tabs-container">
          {Array.from({ length: tabs }, (_, at) => (
            <div key={at} className="dv-tab">
              <span data-document-tab={at} onContextMenu={onMenu}>
                <span data-document-title onDoubleClick={onRename} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const bar = () => {
  const found = document.querySelector('.dv-void-container')
  if (!found) throw new Error('no bar')
  return found
}

describe('the bar under a lone floating tab', () => {
  it('hands the tab its menu and its rename', () => {
    const onMenu = vi.fn()
    const onRename = vi.fn()
    render(<Floating tabs={1} onMenu={onMenu} onRename={onRename} />)

    fireEvent.contextMenu(bar())
    fireEvent.dblClick(bar())

    expect(onMenu).toHaveBeenCalledOnce()
    expect(onRename).toHaveBeenCalledOnce()
  })

  it('hands nothing on with several tabs, each answering for itself', () => {
    const onMenu = vi.fn()
    render(<Floating tabs={2} onMenu={onMenu} onRename={() => {}} />)

    fireEvent.contextMenu(bar())

    expect(onMenu).not.toHaveBeenCalled()
  })
})
