import { useTranslation } from 'react-i18next'
import type { AiRoleId } from '@shared/domain/aiRole'
import { SelectField } from '@/components/SelectField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { roleLabel } from '@/helpers/roleLabel'
import type { CapabilityChoice } from '@/generation/capabilityResolver'

/** What the row reads when the operation follows the context rather than a choice. */
const FOLLOW = ''

export type GeneratorOperationProps = {
  capability: CapabilityChoice
  onForce: (role: AiRoleId | null) => void
}

/**
 * What the generation is about to do, detected from the context and changed by hand — ported from
 * AI Desktop Studio. Drawn whenever the operation was forced, however few are reachable: hiding it
 * then would leave the panel pinned with no control to leave by.
 */
export function GeneratorOperation({ capability, onForce }: GeneratorOperationProps) {
  const { t } = useTranslation()
  if (capability.reachable.length < 2 && !capability.forced) return null

  const offered = capability.reachable.map(role => ({
    value: String(role),
    label: roleLabel(role, t),
  }))
  // The forced one may be an operation the inputs at hand do not reach, so not in `reachable`.
  const { chosen } = capability
  const missing = chosen !== null && !capability.reachable.includes(chosen) ? [chosen] : []

  return (
    <SelectField
      label={t('generation.operation')}
      scId="generation.operation"
      value={capability.chosen === null ? FOLLOW : String(capability.chosen)}
      options={[
        ...missing.map(role => ({ value: String(role), label: roleLabel(role, t) })),
        ...offered,
        // The way back to the context, offered only once something holds the panel away from it.
        ...(capability.forced ? [{ value: FOLLOW, label: t('generation.followSelection') }] : []),
      ]}
      // `as`: every option but FOLLOW is a role this select was built from.
      onChange={value => onForce(value === FOLLOW ? null : (value as AiRoleId))}
      hint={HINT_LEFT(t('generation.operationHint'))}
    />
  )
}
