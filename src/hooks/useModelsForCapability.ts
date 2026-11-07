import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import type { JobFailure } from '@shared/domain/failure'
import type { ModelSummary } from '@shared/domain/model'
import { useModelPages } from './useModelPages'

/** The models of an employment, and whether that list is still coming or was refused. */
type ModelsForCapability = {
  items: readonly ModelSummary[]
  pending: boolean
  refusal: JobFailure | null
}

/**
 * Every model that serves this employment. The service narrows the catalogue by the capability —
 * the editor's own included, which no model publishes (`STUDIO_CAPABILITIES`). The walk's state
 * rides along: « being fetched » and « refused » are not « no model serves this », the blind spot
 * ADS's own `GeneratorModel` names.
 */
export function useModelsForCapability(role: AiRoleId | null): ModelsForCapability {
  const parts = role === null ? null : partsOfRole(role)
  // `enabled` below is what makes this non-null; the key already carries the role.
  const narrowed = parts ? { family: parts.family, capabilities: [parts.capability] } : {}

  return useModelPages(['models', 'capability', role], narrowed, parts !== null)
}
