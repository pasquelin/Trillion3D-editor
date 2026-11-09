import { useCallback, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import { assetKindOf } from '@/model/project'
import { basename } from '@/vfs/types'
import {
  availableInputsOf,
  mediumOfKind,
  type GenerationInput,
  type WithdrawableInput,
} from '@/generation/generationInputs'
import { resolveCapability, type CapabilityChoice } from '@/generation/capabilityResolver'
import { act } from '@/core/actions/registry'
import { useContentStore } from '@/features/content/contentStore'
import { offeredInputs, offerOf, usePictureOffer } from '@/features/image/pictureOffer'
import { useFrontPath } from '@/features/shell/documents'
import { useCanvases } from '@/stores/canvases'
import { useGeneration } from '@/stores/generation'
import { latestGenerationIds, useJobs } from '@/stores/jobs'
import { useProjectStore } from '@/stores/project'

/** What the generator knows of the editor right now — ADS's § 9 of the brief. */
type GenerationContext = {
  inputs: readonly GenerationInput[]
  capability: CapabilityChoice
  /** Takes one input off by undoing the gesture that offered it; a result has none to undo. */
  withdraw: (input: WithdrawableInput) => void
}

const fileOf = (path: string) => ({ path, name: basename(path), kind: assetKindOf(path) })

const takesInput = (path: string): boolean => mediumOfKind(assetKindOf(path)) !== null

const NOTHING_OFFERED: readonly GenerationInput[] = []

/**
 * Gathers what is at hand — what the picture in front hands over (its pixels, a model edit's
 * mask), the files picked in the Content Browser, then what the last generation produced — and
 * works out the operation it points at. Ported from AI Desktop Studio's `useGenerationContext`;
 * the family is the panel's own choice (`useGeneration`), not a workspace.
 */
export function useGenerationContext(forced: AiRoleId | null): GenerationContext {
  const chosenFamily = useGeneration(state => state.family)
  const family = (forced && partsOfRole(forced)?.family) ?? chosenFamily
  // Only what a generation can take, compared path by path: a click on a folder or a script
  // changes the selection, not the inputs, and must not redraw the panel or rebuild its form.
  const picked = useContentStore(useShallow(state => state.selection.filter(takesInput)))
  // The open project's own results: another project's files are not paths of this one.
  const projectPath = useProjectStore(state => state.record?.id ?? null)
  const produced = useJobs(state => latestGenerationIds(state, projectPath))
  // The picture in front's reading: an offer is its own while that picture is in front alone.
  const picture = useFrontPath('image')
  const reading = useCanvases(state =>
    picture === null ? null : (state.entries[picture]?.generation ?? null),
  )
  const offer = usePictureOffer(state => offerOf(state.offer, reading))
  const offered = useMemo(() => (offer ? offeredInputs(offer) : NOTHING_OFFERED), [offer])

  const inputs = useMemo(
    () =>
      availableInputsOf({
        offered,
        selectedFiles: picked.map(fileOf),
        results: produced.map(fileOf),
      }),
    [offered, picked, produced],
  )

  const withdraw = useCallback((input: WithdrawableInput) => {
    act('generator.dropSource', { path: input.path })
  }, [])

  const capability = useMemo(
    () => resolveCapability(family, inputs, forced),
    [family, inputs, forced],
  )

  return useMemo(() => ({ inputs, capability, withdraw }), [inputs, capability, withdraw])
}
