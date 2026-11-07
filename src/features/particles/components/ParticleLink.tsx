import { mdiLinkVariant } from '@mdi/js'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { PropertyLine } from '@/components/PropertyLine'
import { Tag } from '@/components/Tag'
import { HINT_RIGHT, TIP_LEFT } from '@/helpers/tooltip'
import type { ParticleParameterType, ParticleSystem } from '@/model/particleSystem'

type ParticleLinkButtonProps = {
  system: ParticleSystem
  type: ParticleParameterType
  /** The parameter the input reads now, or null. */
  linked: string | null
  onLink: (parameter: string | null) => void
}

/**
 * The link menu of a module's input: the user parameters of the input's type, the one it
 * reads ticked, and « no link » to give it its own value back. Not drawn while the system has no
 * parameter of that type and the input reads none: there would be nothing to choose.
 */
export function ParticleLinkButton({ system, type, linked, onLink }: ParticleLinkButtonProps) {
  const { t } = useTranslation()
  const choices = system.parameters.filter(parameter => parameter.type === type)
  if (choices.length === 0 && linked === null) return null
  return (
    <MenuButton
      icon={mdiLinkVariant}
      label={t('particles.link.label')}
      description={t('particles.link.hint')}
      tooltip={TIP_LEFT}
      variant="row"
      active={linked !== null}
      rowCount={choices.length + 1}
      opensOnClick
      rows={close => (
        <>
          {choices.map(parameter => (
            <MenuRow
              key={parameter.name}
              label={parameter.name}
              tick="one-of"
              checked={linked === parameter.name}
              tip={HINT_RIGHT(t('particles.link.toHint', { name: parameter.name }))}
              onSelect={() => {
                onLink(parameter.name)
                close()
              }}
            />
          ))}
          <MenuRow
            label={t('particles.link.none')}
            tick="one-of"
            checked={linked === null}
            tip={HINT_RIGHT(t('particles.link.noneHint'))}
            onSelect={() => {
              onLink(null)
              close()
            }}
          />
        </>
      )}
    />
  )
}

/** A row whose input reads a user parameter: the parameter named where the value was. */
export function ParticleLinkedRow({
  label,
  hint,
  parameter,
  action,
}: {
  label: string
  hint?: Record<string, string>
  parameter: string
  action: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <PropertyLine label={label} root="div" hint={hint} actions={action}>
      <Tag icon={mdiLinkVariant}>{t('particles.link.linked', { name: parameter })}</Tag>
    </PropertyLine>
  )
}
