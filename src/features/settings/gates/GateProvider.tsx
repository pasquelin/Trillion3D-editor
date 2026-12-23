import { useMemo, useState, type ReactNode } from 'react'
import { useLiveQuality } from '@/features/quality/useLiveQuality'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useKernelReading } from '@/stores/bloomKernels'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { useSettingsDraft } from '@/stores/settingsDraft'
import { gateReasons } from './gate'
import { GateContext, NO_REASONS } from './gateContext'
import { settingFacts } from './settingFacts'
import { useGateScene } from './sceneContent'
import { GATES } from './tables'
import { useGateLines } from './useGateLines'

function sameReasons(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const [key, reason] of a) if (b.get(key) !== reason) return false
  return true
}

/**
 * The window's facts and what they grey, worked out once per change of a fact rather than once per
 * row per render: the window draws some 1 800 rows. A row reads its reason from the answer.
 */
export function GateProvider({ children }: { children: ReactNode }) {
  const schema = useEngineSchema()
  const project = useProjectStore(state => state.project)
  const settings = useLevelStore(state => state.level?.settings)
  const { content, lamps } = useGateScene()
  const staged = useSettingsDraft(state => state.staged)
  const { state: live } = useLiveQuality()
  const hardwareGroups = live?.hardware?.groups ?? null
  const kernelUnread = useKernelReading(settings?.post?.bloomKernel) === 'failed'
  const lines = useGateLines()
  const surfaceSnapArmed = useEditorStore(state => state.snapping && state.snaps.surface)
  const sessionFlySpeed = useEditorStore(state => state.flySpeed !== null)
  const hasSelection = useLevelStore(state => state.selection.length > 0)

  const reasons = useMemo(
    () =>
      schema
        ? gateReasons(
            GATES,
            settingFacts(schema, {
              project,
              level: settings ? { settings, actors: lamps } : null,
              content,
              staged,
              kernelUnread,
              hardwareGroups,
              lines,
              editor: { surfaceSnapArmed, sessionFlySpeed, hasSelection },
            }),
          )
        : NO_REASONS,
    [
      schema,
      project,
      settings,
      lamps,
      content,
      staged,
      kernelUnread,
      hardwareGroups,
      lines,
      surfaceSnapArmed,
      sessionFlySpeed,
      hasSelection,
    ],
  )
  // The same object while the answer is the same: a value staged that wakes nothing redraws no list.
  const [held, hold] = useState(reasons)
  const same = sameReasons(held, reasons)
  if (!same) hold(reasons)
  return <GateContext.Provider value={same ? held : reasons}>{children}</GateContext.Provider>
}
