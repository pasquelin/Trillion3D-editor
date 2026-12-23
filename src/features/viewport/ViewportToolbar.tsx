import { useEffect, useMemo } from 'react'
import { PANE_TOOLBAR_COLUMN } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { useSectionTools } from '@/components/Toolbar/toolSections'
import { act } from '@/core/actions/registry'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useFoliageStore } from '@/features/foliage/foliageStore'
import { takesKey } from '@/helpers/typing'
import { useEditorStore } from '@/stores/editor'
import { runViewportMode, runViewportTool } from './runViewportTool'
import { ViewportEngineViews } from './ViewportEngineViews'
import { ViewportLandscapeMenus } from './ViewportLandscapeMenus'
import { ViewportReference } from './ViewportReference'
import { useViewportTools } from './useViewportTools'
import { armedTool } from './viewportToolFacts'

/**
 * The level viewport's tool column, AI Desktop Studio's: the studio's single `Toolbar`, vertical,
 * in the top-left corner, fed by the registry in `viewportTools.ts`.
 *
 * The editor's departures: on a viewport shorter than the column — even after the tools that
 * cannot act have left it — the column wraps into a second one rather than run off the bottom; and
 * a mode with too many tools shows one section of them at a time (`useSectionTools`).
 */
export function ViewportToolbar({ quad }: { quad: boolean }) {
  const navigating = useEditorStore(state => state.navigating)
  const gizmoMode = useEditorStore(state => state.gizmoMode)
  const mode = useEditorStore(state => state.mode)
  const lit = useLandscapeStore(litTool)
  const foliage = useFoliageStore(state => state.tool)
  const active = armedTool({ navigating, gizmoMode, mode, lit, foliage })
  const every = useViewportTools()
  // The four views are laid over the world's own canvas alone: a view drawn into another canvas
  // (a sequence's) offers no quad layout.
  const all = useMemo(
    () => (quad ? every : every.filter(tool => tool.id !== 'quad')),
    [quad, every],
  )
  const tools = useSectionTools(mode, all)

  // Escape puts the landscape tool down, as Select does — the brush must not wait for a click.
  useEffect(() => {
    if (mode !== 'landscape' && mode !== 'foliage') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || takesKey(event)) return
      if (mode === 'foliage') {
        if (useFoliageStore.getState().tool) act('foliage.setTool', { tool: null }, 'ui')
        return
      }
      if (litTool(useLandscapeStore.getState())) act('terrain.setBrush', { active: false }, 'ui')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode])

  return (
    <Toolbar
      className={PANE_TOOLBAR_COLUMN}
      tools={tools}
      activeTool={active}
      onTool={runViewportTool}
      onMode={runViewportMode}
      extras={
        <>
          {mode === 'landscape' && <ViewportLandscapeMenus />}
          <ViewportEngineViews />
          <ViewportReference />
        </>
      }
    />
  )
}
