import { mdiChartBoxOutline } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { ProblemRow } from '@/features/code/Problems'
import { useFrontPath } from '@/features/shell/documents'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { RESULT_NODE } from '@/model/materialGraphEdits'
import type { GraphFault } from '@/model/materialInspection'
import { resolveGraph, TEXTURE_NODES } from '@/runtime/materialGraph'
import { faultNode, useMaterialReadouts } from '../materialReadout'
import { patchGraphView } from '../materialView'
import { nodeTitle } from './MaterialGraphNode'

/**
 * Statistiques: what the graph in front costs as drawn — the nodes its outputs reach, its texture
 * reads — and what the engine's compiler refuses in it, one fault a row; a row about a node picks
 * that node, Details then showing it. What the editor works out is read from the editor itself
 * (`materialReadout.ts`): the graph is not compiled a second time for this panel.
 *
 * Read the same way by the band's title row (the readings) and its body (the faults).
 */
function useStatsReadout() {
  const path = useFrontPath('material')
  const readout = useMaterialReadouts(state => (path ? state[path] : undefined))
  const faults = useMemo((): readonly GraphFault[] => {
    if (!readout) return []
    return readout.problem
      ? [{ node: null, output: null, message: readout.problem }, ...readout.faults]
      : readout.faults
  }, [readout])
  return { path, readout, graph: readout?.file?.graph, faults }
}

/**
 * The band's title row carries its readings, as a band carries its bar there: under the title they
 * took a line off the faults, the one thing this band is opened to read.
 */
export function MaterialStatsActions() {
  const { t } = useTranslation()
  const { readout, graph, faults } = useStatsReadout()
  const reached = useMemo(() => (graph ? resolveGraph(graph).nodes : []), [graph])
  if (!readout) return null
  const samples = reached.filter(node => node.kind === 'textureSample').length
  const textures = reached.filter(node => TEXTURE_NODES.has(node.kind)).length

  return (
    <div className="text-muted text-tiny flex min-w-0 flex-1 items-center gap-4 overflow-hidden">
      <span className="truncate" {...HINT_BOTTOM(t('material.statsNodesHint'))}>
        {t('material.statsNodes', { count: reached.length, total: graph?.nodes.length ?? 0 })}
      </span>
      <span className="truncate" {...HINT_BOTTOM(t('material.statsSamplesHint'))}>
        {t('material.statsSamples', { count: samples, textures })}
      </span>
      {readout.cost && (
        <span className="truncate" {...HINT_BOTTOM(t('material.statsCostHint'))}>
          {t('material.statsCost', {
            pixel: readout.cost.pixel.instructions,
            vertex: readout.cost.vertex.instructions,
            samplers: readout.cost.samplers.used,
            maxSamplers: readout.cost.samplers.max,
          })}
        </span>
      )}
      <span
        className={cn('truncate', faults.length ? 'text-error' : 'text-success')}
        {...HINT_BOTTOM(t('material.statsStateHint'))}
      >
        {faults.length
          ? t('material.statsFaults', { count: faults.length })
          : t('material.statsCompiles')}
      </span>
    </div>
  )
}

/** The faults, one a row; a row about a node picks it. */
export function MaterialStatsPanel() {
  const { t } = useTranslation()
  const { path, readout, graph, faults } = useStatsReadout()
  if (!path || !readout)
    return <EmptyState icon={mdiChartBoxOutline} message={t('material.loading')} />
  // Said rather than left blank, as the Problems band says it: an empty band reads as broken.
  if (faults.length === 0)
    return <EmptyState icon={mdiChartBoxOutline} message={t('code.noProblems')} />

  /** Where a fault is: its node by its title, an output of the material, or the whole of it. */
  const placeOf = (fault: GraphFault): { label: string; pick: string | null } => {
    const id = faultNode(fault)
    const node = id ? graph?.nodes.find(one => one.id === id) : undefined
    if (node) return { label: nodeTitle(node, t(`material.nodeKinds.${node.kind}`)), pick: node.id }
    if (fault.output) return { label: t(`material.outputs.${fault.output}`), pick: RESULT_NODE }
    return { label: t('material.result'), pick: null }
  }

  return (
    <div className="flex h-full min-h-0 flex-col text-xs">
      <ul className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-1 pe-2">
        {faults.map((fault, at) => {
          const { label, pick } = placeOf(fault)
          return (
            <ProblemRow
              key={`${at}:${fault.message}`}
              scId="material.statsFault"
              tone="text-error"
              text={fault.message}
              place={label}
              hint={pick ? t('material.statsFaultHint') : fault.message}
              onOpen={pick ? () => patchGraphView(path, { selected: [pick] }) : null}
            />
          )
        })}
      </ul>
    </div>
  )
}
