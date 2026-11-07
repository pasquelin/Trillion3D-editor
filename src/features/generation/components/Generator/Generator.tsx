import { mdiCreationOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { activeProvidersOf, type AccountSummary } from '@shared/domain/account'
import { cloudsOfFamily } from '@shared/domain/aiCloud'
import { isFinished, type Job } from '@shared/domain/job'
import { messageOf } from '@shared/guards'
import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import type { FieldDescriptor, ModelFamily } from '@shared/domain/model'
import { act, runAction } from '@/core/actions/registry'
import type { FormValues } from '@/helpers/dynamicForm'
import { useCostEstimate } from '@/hooks/useCostEstimate'
import { useDescriptor } from '@/hooks/useDescriptor'
import { useGenerationContext } from '@/hooks/useGenerationContext'
import { usePlanAccess } from '@/hooks/usePlanAccess'
import { usePlanRefusal } from '@/hooks/usePlanRefusal'
import { failureOf } from '@/services/failureMessage'
import { projectFileValue } from '@/services/provider/assetInputs'
import { MissingCredentials } from '@/features/shell/MissingCredentials'
import { NoProject } from '@/features/shell/NoProject'
import { useAccounts } from '@/stores/accounts'
import { useGeneration } from '@/stores/generation'
import { useJobs } from '@/stores/jobs'
import { useModels } from '@/stores/models'
import { useProjectStore } from '@/stores/project'
import type { GenerationInput } from '@/generation/generationInputs'
import { generatorChanged, generatorHost } from '../../generatorBridge'
import { GeneratorForm } from './GeneratorForm'

const NO_FIELDS: readonly FieldDescriptor[] = []

/**
 * The one panel a generation is run from — ported from AI Desktop Studio (ADR-23): the operation
 * the context points at, the model that serves it, what is about to be sent, and the form the
 * model's own schema describes. No field here is written for any particular model.
 *
 * What stands in the way is said first, and nothing is asked of the cloud until it is cleared.
 */
export function Generator() {
  const { t } = useTranslation()
  const family = useGeneration(state => state.family)
  const accounts = useAccounts(state => state.accounts)
  const hasProject = useProjectStore(state => state.project !== null)
  return generatorBlocker(family, accounts, hasProject, t) ?? <GeneratorBody />
}

function GeneratorBody() {
  const family = useGeneration(state => state.family)
  const forced = useGeneration(state => state.forcedCapability)
  const { inputs, capability, withdraw } = useGenerationContext(forced)
  const role = capability.chosen

  const prepared = useModels(state => (role ? state.preset[role] : undefined))
  const preparation = useModels(state => state.preparations)
  const modelId = useModels(state => (role ? (state.selected[role] ?? null) : null))
  const submit = useJobs(state => state.submit)
  const descriptor = useDescriptor(modelId)
  // The descriptor the form is built on: this model's once read, and the last one read until
  // then. The form stays mounted across a change of model, so what the two declare carries.
  const [built, setBuilt] = useState(descriptor.data)
  if (descriptor.data !== undefined && descriptor.data !== built) setBuilt(descriptor.data)
  const fields = built?.fields ?? NO_FIELDS
  const sources = useMemo(() => sourcesFor(fields, inputs), [fields, inputs])
  const cost = useCostEstimate(modelId, fields)
  const plan = usePlanAccess()
  const refusal = usePlanRefusal(plan)(descriptor.data?.requiredPlanLevel)

  /**
   * The form's values as they stand, with the model and the preparation the form was filled for:
   * an agent's submit right after a preparation must send that preparation, never the form before.
   */
  const body = useRef<{ modelId: string | null; preparation: number; values: FormValues } | null>(
    null,
  )

  const [runningId, setRunningId] = useState<string | null>(null)
  const running = useJobs(state =>
    state.jobs.some(job => job.id === runningId && !isFinished(job.status)),
  )
  // Closed before the round trip: a second press while it is in flight pays for two generations.
  const [submitting, setSubmitting] = useState(false)
  // The same, read at call time: two agent calls in one breath see no render in between.
  const inFlight = useRef(false)
  const name = descriptor.data?.name

  const runGeneration = useCallback(
    async (values: FormValues): Promise<Job | null> => {
      if (!modelId) return null
      if (inFlight.current) throw new Error('A generation from this panel is being sent already')
      inFlight.current = true
      setSubmitting(true)
      try {
        const job = await submit({ id: modelId }, values, name)
        setRunningId(job.id)
        return job
      } finally {
        inFlight.current = false
        setSubmitting(false)
      }
    },
    [modelId, submit, name],
  )

  // What the form on screen holds is sendable only while that form is up: a model being read
  // again (another key) or a form that failed to draw holds nothing the person can see.
  const shown = descriptor.data !== undefined
  const [formFailed, setFormFailed] = useState(false)

  useEffect(() => {
    const heldValues = (): FormValues | null => {
      const held = body.current
      return shown && !formFailed && held?.modelId === modelId ? held.values : null
    }
    return generatorHost.hold({
      armed: () => {
        const values = heldValues()
        if (!modelId || !role || values === null) return null
        if (body.current?.preparation !== useModels.getState().preparations) return null
        return { modelId, operation: role, family, parameters: values, sources: inputs }
      },
      refused: () => {
        if (!modelId) return null
        if (descriptor.isError) return { modelId, reason: messageOf(descriptor.error) }
        return formFailed ? { modelId, reason: 'its form failed to draw' } : null
      },
      submit: async () => {
        // The plan the button is closed on closes the call too: the API would refuse it.
        if (refusal !== undefined) throw new Error(refusal)
        const values = heldValues()
        return values === null ? null : await runGeneration(values)
      },
    })
  }, [
    modelId,
    role,
    family,
    inputs,
    runGeneration,
    shown,
    formFailed,
    descriptor.isError,
    descriptor.error,
    refusal,
  ])

  const watchValues = cost.onValuesChange
  const onValuesChange = useCallback(
    (values: FormValues) => {
      // While the next model is read the form still holds the last one's fields: nothing it
      // says is this model's to send or to price.
      if (!shown) return
      body.current = { modelId, preparation, values }
      watchValues(values)
      generatorChanged()
    },
    [shown, modelId, preparation, watchValues],
  )

  // Through the action an agent calls: `null` takes the panel back to following the selection.
  const onForce = useCallback(
    (chosen: AiRoleId | null) => {
      const parts = chosen === null ? null : partsOfRole(chosen)
      act(
        'generator.aim',
        parts ? { family: parts.family, operation: parts.capability } : { family, operation: null },
      )
    },
    [family],
  )

  return (
    <GeneratorForm
      capability={capability}
      onForce={onForce}
      model={role ? { capability: role, modelId, name, plan } : null}
      descriptor={{
        pending: descriptor.isPending,
        error: descriptor.isError ? failureOf(descriptor.error) : null,
        ready: shown,
      }}
      sourcesInput={{ inputs, onWithdraw: withdraw }}
      runningId={runningId}
      refusal={refusal}
      submitNote={cost.note}
      onFormFailed={setFormFailed}
      form={
        built && {
          fields,
          // The button is the action an agent calls: one way to spend, one place to guard it.
          onSubmit: () => void runAction('generator.submit', {}, 'ui'),
          onValuesChange,
          busy: refusal !== undefined || submitting || running,
          preset: prepared,
          sources,
          // A preparation hands its values over again, even the same ones: an agent's
          // `generator.prepare` fills the form whatever was typed since.
          revision: preparation,
        }
      }
    />
  )
}

/**
 * The context's files, poured into the model's own picture and mesh fields, first fit first: a
 * picked picture fills the first image field, a picked model the first mesh field. Never a mask,
 * as in ADS: a picked picture is a source, and a mask folded out of sight would run on a photo.
 */
function sourcesFor(
  fields: readonly FieldDescriptor[],
  inputs: readonly GenerationInput[],
): FormValues {
  const values: FormValues = {}
  const left = [...inputs]
  for (const field of fields) {
    const medium = field.kind === 'image' ? 'image' : field.kind === 'mesh' ? 'mesh' : null
    if (medium === null || field.maskFrom !== undefined) continue
    const index = left.findIndex(input => input.kind === medium)
    const [taken] = index < 0 ? [] : left.splice(index, 1)
    if (!taken) continue
    values[field.key] = field.repeated
      ? [projectFileValue(taken.path)]
      : projectFileValue(taken.path)
  }
  return values
}

/** What stands between the panel and its form: no key for this family, or no project. */
function generatorBlocker(
  family: ModelFamily,
  accounts: readonly AccountSummary[],
  hasProject: boolean,
  t: TFunction,
): ReactNode {
  const held = activeProvidersOf(accounts)
  if (!cloudsOfFamily(family).some(cloud => held.has(cloud))) {
    return <MissingCredentials icon={mdiCreationOutline} />
  }
  if (!hasProject) {
    return <NoProject icon={mdiCreationOutline} message={t('generation.noProject')} />
  }
  return null
}
