import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { SectionedTool } from '@/components/Toolbar/toolSections'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { useBindingOverrides } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { editsModelFile, useLevelStore } from '@/stores/level'
import { useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useWorldLayers } from '@/features/landscape/worldLayers'
import { useFoliageFacts } from '@/features/foliage/useFoliageFacts'
import { landscapeColumnFacts } from './landscapeTools'
import { viewIsFlat } from './snap/snapBarWaits'
import { deriveViewportTools } from './viewportToolFacts'
import { isolating } from '@/engines/scene/isolation'

/** Derives the column once from the state its buttons display. */
export function useViewportTools(): SectionedTool[] {
  const bindings = useBindingOverrides()
  const label = useShortcutLabel()
  const editor = useEditorStore(
    useShallow(state => ({
      gizmoSpace: state.gizmoSpace,
      snapping: state.snapping,
      displayMode: state.displayMode,
      quad: state.quad,
      flat: viewIsFlat(state),
    })),
  )
  const mode = useEditorStore(state => state.mode)
  const isolated = useEditorStore(state => isolating(state.isolation))
  const layers = useWorldLayers()
  const foliage = useFoliageFacts()
  const armed = useLandscapeStore(state => state.armedWorld)
  const landscape = useMemo(() => landscapeColumnFacts(layers, armed), [layers, armed])
  // A number, not the level: the column redraws when the count moves, not on every edit.
  const selected = useLevelStore(state => state.selection.length)
  const model = useLevelStore(editsModelFile)
  return useMemo(
    () =>
      deriveViewportTools({
        bindings,
        label,
        nothingSelected: selected === 0,
        editor,
        isolated,
        mode,
        model,
        landscape,
        foliage,
      }),
    [bindings, label, selected, editor, isolated, mode, model, landscape, foliage],
  )
}
