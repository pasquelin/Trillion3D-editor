import { useEffect, useRef } from 'react'
import { PANE_TOOLBAR } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { cn } from '@/helpers/cn'
import { act } from '@/core/actions/registry'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useFoliageStore } from '@/features/foliage/foliageStore'
import { isTyping } from '@/helpers/typing'
import { useEditorStore } from '@/stores/editor'
import { runViewportMode, runViewportTool } from './runViewportTool'
import { ViewportEngineViews } from './ViewportEngineViews'
import { ViewportLandscapeMenus } from './ViewportLandscapeMenus'
import { useViewportTools } from './useViewportTools'
import { armedTool } from './viewportToolFacts'

type ViewportToolbarProps = {
  /** How wide the column is drawn, in pixels, each time it changes. */
  onWidth: (width: number) => void
}

/**
 * The level viewport's tool column, AI Desktop Studio's: the studio's single `Toolbar`, vertical,
 * in the top-left corner, fed by the registry in `viewportTools.ts`.
 *
 * The editor's one departure: on a viewport shorter than the column — even after the tools that
 * cannot act have left it — the column wraps into a second one rather than run off the bottom.
 */
export function ViewportToolbar({ onWidth }: ViewportToolbarProps) {
  const tools = useViewportTools()
  const navigating = useEditorStore(state => state.navigating)
  const gizmoMode = useEditorStore(state => state.gizmoMode)
  const mode = useEditorStore(state => state.mode)
  const lit = useLandscapeStore(litTool)
  const foliage = useFoliageStore(state => state.tool)
  const holder = useRef<HTMLDivElement>(null)

  // Escape puts the landscape tool down, as Select does — the brush must not wait for a click.
  useEffect(() => {
    if (mode !== 'landscape' && mode !== 'foliage') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isTyping(event.target)) return
      if (mode === 'foliage') {
        if (useFoliageStore.getState().tool) act('foliage.setTool', { tool: null }, 'ui')
        return
      }
      if (litTool(useLandscapeStore.getState())) act('terrain.setBrush', { active: false }, 'ui')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode])

  // Measured rather than computed: how many columns the wrap makes is the layout's answer.
  useEffect(() => {
    const bar = holder.current?.firstElementChild
    if (!bar) return
    const observer = new ResizeObserver(() => onWidth(bar.getBoundingClientRect().width))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [onWidth])

  return (
    // `contents`: a handle on the bar for the measure, with no box of its own in the layout.
    <div ref={holder} className="contents">
      <Toolbar
        className={cn(
          PANE_TOOLBAR,
          'max-h-[calc(100%-1rem)] flex-wrap content-start',
          // The rules between groups, at the width they have in ONE column (`w-4/5` of it): as a
          // share of a wrapped bar they would widen the first column and push the second out.
          '[&>span]:w-[calc(var(--sc-control)*0.8)]',
        )}
        tools={tools}
        activeTool={armedTool({ navigating, gizmoMode, mode, lit, foliage })}
        onTool={runViewportTool}
        onMode={runViewportMode}
        extras={
          <>
            {mode === 'landscape' && <ViewportLandscapeMenus />}
            <ViewportEngineViews />
          </>
        }
      />
    </div>
  )
}
