import { mdiPlus, mdiTrashCanOutline } from '@mdi/js'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { tipOf } from '@/components/fieldDisabled'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { uniqueName } from '@/model/factory'
import {
  PARTICLE_PARAMETER_TYPES,
  type ParticleParameter,
  type ParticleParameterType,
  type ParticleSystem,
} from '@/model/particleSystem'
import { DraftNameField } from '@/components/DraftNameField'
import { TypeAddMenu } from '@/components/TypeAddMenu'
import { ParameterValueField } from './ParameterValueField'
import { isParameterRead, isParameterValueShown } from '../moduleFields'

/** A new parameter of `type`, at what one of that type starts as. */
const freshParameter = (name: string, type: ParticleParameterType): ParticleParameter => {
  if (type === 'float') return { name, type, value: 1 }
  if (type === 'vector') return { name, type, value: [0, 1, 0] }
  return { name, type, value: '#ffffff' }
}

/**
 * The user parameters: values gameplay sets — per actor in the Details panel, by script with
 * `effect.setParameter` — that module inputs read once linked. Each one's default is set here.
 */
export function ParticleParameters({ path, system }: { path: string; system: ParticleSystem }) {
  const { t } = useTranslation()
  const set = (parameter: ParticleParameter, rename?: string) =>
    act('particleSystem.setParameter', { path, parameter, rename }, 'ui')
  return (
    <PropertySection
      title={t('particles.parameters.title')}
      description={t('particles.parameters.description')}
      scId="particles.parameters"
      defaultOpen={system.parameters.length > 0}
      actions={
        <TypeAddMenu
          icon={mdiPlus}
          label={t('particles.parameters.add')}
          description={t('particles.parameters.addHint')}
          types={PARTICLE_PARAMETER_TYPES}
          rowLabel={type => t(`particles.parameters.types.${type}`)}
          rowHint={type => t(`particles.parameters.typeHints.${type}`)}
          onAdd={type => {
            // Names are identifiers, without spaces: `Number`, then `Number2`…
            const name = uniqueName(
              t(`particles.parameters.stems.${type}`),
              system.parameters.map(parameter => parameter.name),
              { separator: '' },
            )
            set(freshParameter(name, type))
          }}
        />
      }
    >
      {system.parameters.length === 0 && <QuietNote>{t('particles.parameters.empty')}</QuietNote>}
      {system.parameters.map(parameter => (
        <Fragment key={parameter.name}>
          <NameRow
            parameter={parameter}
            onRename={name => set({ ...parameter, name }, parameter.name)}
            onRemove={() =>
              act('particleSystem.removeParameter', { path, name: parameter.name }, 'ui')
            }
          />
          {isParameterValueShown(system, parameter) && (
            <ValueRow
              parameter={parameter}
              read={isParameterRead(system, parameter.name)}
              onChange={next => set(next, parameter.name)}
            />
          )}
        </Fragment>
      ))}
    </PropertySection>
  )
}

/** The parameter's name; its row is keyed by the name, so a rename remounts the field. */
function NameRow({
  parameter,
  onRename,
  onRemove,
}: {
  parameter: ParticleParameter
  onRename: (name: string) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  return (
    <DraftNameField
      label={t('particles.parameters.name')}
      className="mt-1"
      hint={HINT_LEFT(t('particles.parameters.nameHint'))}
      value={parameter.name}
      scId={`particles.parameters.${parameter.name}.name`}
      onCommit={name => {
        onRename(name)
        return true
      }}
      actions={
        <ToolButton
          icon={mdiTrashCanOutline}
          label={t('particles.parameters.remove')}
          description={t('particles.parameters.removeHint')}
          tooltip={TIP_LEFT}
          variant="row"
          onClick={onRemove}
        />
      }
    />
  )
}

function ValueRow({
  parameter,
  read,
  onChange,
}: {
  parameter: ParticleParameter
  /** Whether an input that plays reads it: until one does, its value changes nothing on screen. */
  read: boolean
  onChange: (parameter: ParticleParameter) => void
}) {
  const { t } = useTranslation()
  const label = t('particles.parameters.value')
  const hint = tipOf(
    t('particles.parameters.valueHint'),
    read ? undefined : t('particles.needs.unlinked'),
  )
  const disabled = !read
  const scId = `particles.parameters.${parameter.name}.value`
  return (
    <ParameterValueField
      parameter={parameter}
      value={parameter.value}
      label={label}
      hint={hint}
      disabled={disabled}
      scId={scId}
      // The field hands back a value of the parameter's own type, which the union cannot follow.
      onChange={value => onChange({ ...parameter, value } as ParticleParameter)}
    />
  )
}
