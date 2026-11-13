// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import type { AnimationGraph } from '@shared/domain/animationGraph'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { i18n } from '@/i18n/i18n'
import { render, screen, tipOf } from '@/testing/library-fixtures'
import { AnimationGraphExpert } from './AnimationGraphExpert'

/** The expert form of an animation graph, a parameter of the author's own declared. */

const GRAPH: AnimationGraph = {
  ...animationGraphPreset('character'),
  parameters: [{ id: 'aiming', kind: 'boolean' }],
}

/** What a list's row tips: a row wears its sentence on its name, not on its control. */
const rowTip = (name: string): string => {
  const [control] = screen.getAllByRole('combobox', { name })
  if (!(control instanceof HTMLSelectElement)) throw new Error(`no list named ${name}`)
  return tipOf(control.labels[0] ?? null)
}

describe('the expert form of an animation graph', () => {
  it('explains every list it draws: its own sentence, then the value in hand', () => {
    render(<AnimationGraphExpert graph={GRAPH} onChange={() => {}} />)

    expect(rowTip(i18n.t('inspector.clipPart'))).toBe(i18n.t('inspector.clipPartHint'))
    // Explained rows: how the two sentences join is the shared row's, held by its own test.
    const kindTip = rowTip(i18n.t('game.animationGraph.parameterKind'))
    expect(kindTip).toContain(i18n.t('game.animationGraph.parameterKindHelp'))
    expect(kindTip).toContain(i18n.t('game.animationGraph.parameterKinds.booleanHint'))
    expect(rowTip(i18n.t('inspector.source'))).toBe(i18n.t('game.animationGraph.clipKindHelp'))
    const motionTip = rowTip(i18n.t('inspector.clipRootMotion'))
    expect(motionTip).toContain(i18n.t('inspector.clipRootMotionHint'))
    expect(motionTip).toContain(i18n.t('inspector.rootMotion_inPlaceHint'))
  })
})
