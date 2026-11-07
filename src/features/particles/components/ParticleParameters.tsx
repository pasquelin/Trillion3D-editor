import { mdiPlus, mdiTrashCanOutline } from '@mdi/js'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorField } from '@/components/ColorField'
import { Input } from '@/components/Input'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { ToolButton } from '@/components/ToolButton'
import { VectorField } from '@/components/VectorField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { tipOf } from '@/components/fieldDisabled'
import { HINT_LEFT, HINT_RIGHT, TIP_BOTTOM, TIP_LEFT } from '@/helpers/tooltip'
import { uniqueName } from '@/model/factory'
import {
  PARTICLE_PARAMETER_TYPES,
  type ParticleParameter,
  type ParticleParameterType,
  type ParticleSystem,
} from '@/model/particleSystem'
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
        <MenuButton
          icon={mdiPlus}
          label={t('particles.parameters.add')}
          description={t('particles.parameters.addHint')}
          tooltip={TIP_BOTTOM}
          variant="header"
          rowCount={PARTICLE_PARAMETER_TYPES.length}
          opensOnClick
          rows={close =>
            PARTICLE_PARAMETER_TYPES.map(type => (
              <MenuRow
                key={type}
                label={t(`particles.parameters.types.${type}`)}
                tip={HINT_RIGHT(t(`particles.parameters.typeHints.${type}`))}
                onSelect={() => {
                  // Names are identifiers, without spaces: `Number`, then `Number2`…
                  const name = uniqueName(
                    t(`particles.parameters.stems.${type}`),
                    system.parameters.map(parameter => parameter.name),
                    { separator: '' },
                  )
                  set(freshParameter(name, type))
                  close()
                }}
              />
            ))
          }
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

/** The parameter's name, taken on Enter or when the field is left: half a name is no rename. */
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
  // Its row is keyed by the name: a rename remounts it with a fresh draft.
  const [draft, setDraft] = useState(parameter.name)
  const commit = () => {
    if (draft !== parameter.name) onRename(draft)
  }
  return (
    <PropertyLine
      label={t('particles.parameters.name')}
      root="label"
      className="mt-1"
      hint={HINT_LEFT(t('particles.parameters.nameHint'))}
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
    >
      <Input
        type="text"
        value={draft}
        data-sc={`particles.parameters.${parameter.name}.name`}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') commit()
        }}
        className="flex-1"
      />
    </PropertyLine>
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
  if (parameter.type === 'float')
    return (
      <NumberField
        {...EDIT_GESTURE}
        label={label}
        hint={hint}
        disabled={disabled}
        value={parameter.value}
        step={0.01}
        scId={scId}
        onChange={value => onChange({ ...parameter, value })}
      />
    )
  if (parameter.type === 'vector') {
    const [x, y, z] = parameter.value
    return (
      <VectorField
        {...EDIT_GESTURE}
        label={label}
        hint={hint}
        disabled={disabled}
        value={{ x, y, z }}
        step={0.01}
        scId={scId}
        onChange={next => onChange({ ...parameter, value: [next.x, next.y, next.z ?? z] })}
      />
    )
  }
  return (
    <ColorField
      {...EDIT_GESTURE}
      label={label}
      hint={hint}
      disabled={disabled}
      value={parameter.value}
      scId={scId}
      onChange={value => onChange({ ...parameter, value })}
    />
  )
}
