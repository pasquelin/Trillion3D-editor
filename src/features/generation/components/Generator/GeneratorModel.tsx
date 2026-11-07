import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import { act } from '@/core/actions/registry'
import type { ModelSummary } from '@shared/domain/model'
import type { PlanAccess } from '@shared/domain/plan'
import { ModelPicker } from '@/components/ModelPicker/ModelPicker'
import { PropertyRow } from '@/components/PropertyRow'
import { FIELD_HELP } from '@/components/styles'
import { cn } from '@/helpers/cn'
import { useLazyPreviews } from '@/hooks/useLazyPreviews'
import { useModelsForCapability } from '@/hooks/useModelsForCapability'
import { useModelReach, type ModelRefusalWord } from '@/hooks/useModelReach'
import { failureMessageKey } from '@/services/failureMessage'

export type GeneratorModelProps = {
  capability: AiRoleId
  /** Read once by the panel above: the plan is a round trip, and two mounts would ask twice. */
  plan: PlanAccess | null
  /** The model serving it right now, or `null` when nothing does yet. */
  modelId: string | null
  /** What the model in use is called: the picker holds the head of the catalogue only. */
  name?: string
}

/** Where it runs, and what stands between it and a generation — said before the click. */
function captionOf(
  model: ModelSummary,
  refusal: ModelRefusalWord | undefined,
  t: (key: string) => string,
) {
  const where = t(`aiClouds.${model.runsOn}`)
  return refusal?.word === undefined ? where : `${where} · ${refusal.word}`
}

/**
 * The model in use, visible while a prompt is written — ported from AI Desktop Studio. Picking one
 * writes the preference of this employment and no other: the same model serves several.
 */
export function GeneratorModel({ capability, modelId, name, plan }: GeneratorModelProps) {
  const { t } = useTranslation()
  const { items: models, pending, refusal } = useModelsForCapability(capability)
  const reachOf = useModelReach(plan)
  const refusalOf = useCallback(
    (model: ModelSummary): ModelRefusalWord | undefined => reachOf(model).refusal,
    [reachOf],
  )
  const { pictureOf, resolveFor } = useLazyPreviews()
  // Stable, so the picker's rows keep their memo while the panel redraws around them.
  const onChange = useCallback(
    (id: string) => {
      const parts = partsOfRole(capability)
      if (!parts || !models.some(one => one.id === id)) return
      act('models.select', { family: parts.family, operation: parts.capability, modelId: id })
    },
    [capability, models],
  )
  const chosen = models.find(one => one.id === modelId)
  // Under the field: still coming and refused are said as such, never as « no model serves this ».
  const note =
    models.length > 0
      ? t('generation.chooseModelFirst')
      : pending
        ? t('collection.loading')
        : refusal
          ? t(failureMessageKey(refusal))
          : t('generation.noModelForOperation')

  return (
    <>
      {/* Stacked: its picture, its name and the list it unfolds in place want the whole width. */}
      <PropertyRow label={t('generation.model')} shape="stacked">
        <ModelPicker
          models={models}
          value={modelId}
          onChange={onChange}
          refusalOf={refusalOf}
          pictureOf={pictureOf}
          onVisible={resolveFor}
          caption={chosen ? captionOf(chosen, refusalOf(chosen), t) : undefined}
          valueLabel={name}
          emptyLabel={t('generation.chooseModel')}
        />
      </PropertyRow>
      {modelId === null && <p className={cn(FIELD_HELP, 'm-0')}>{note}</p>}
    </>
  )
}
