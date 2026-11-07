import { mdiOpenInNew } from '@mdi/js'
import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { ColorField } from '@/components/ColorField'
import { LinkFieldSlot } from '@/components/LinkField/LinkFieldSlot'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { fileChoice } from '@/features/content/FilePicture'
import { VectorField } from '@/components/VectorField'
import { act } from '@/core/actions/registry'
import { needSentence } from '@/features/details/fieldNeeds'
import { EDIT_GESTURE } from '@/core/gesture'
import {
  autoStartWaitsOn,
  isParameterRead,
  isParameterValueShown,
} from '@/features/particles/moduleFields'
import { particleDocuments } from '@/features/particles/particleDocuments'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import type { ActorOf } from '@/model/level'
import { PARTICLE_SYSTEM_EXTENSION, type ParticleParameter } from '@/model/particleSystem'
import { basename } from '@/vfs/types'
import { usePatch } from './detailsTargets'
import { tipOf } from '@/components/fieldDisabled'

/** What « no system » is called, since a select needs a value for it. */
const NONE = ''
const SYSTEMS: readonly AssetType[] = ['particleSystem']

/**
 * The Particle Effect in the Details panel: the system it plays, picked from the project's, its
 * Auto Activate, which only starts a system (`effects.ts`, `load`), and its User Parameters — each
 * one the system's value until set here, its reset giving the system's back.
 */
export function ParticleEffectSection({ actor }: { actor: ActorOf<'particleEffect'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const systems = useProjectAssets('particleSystem')
  const system = useHeldSystem(actor.system)
  const autoStartNeed = autoStartWaitsOn(actor.system)
  const open = () => act('files.open', { path: actor.system }, 'ui')
  const options = useMemo(
    () => [
      { value: NONE, label: t('particles.actor.none') },
      ...systems.map(path =>
        fileChoice(path, basename(path).slice(0, -PARTICLE_SYSTEM_EXTENSION.length)),
      ),
      ...(actor.system === NONE || systems.includes(actor.system)
        ? []
        : [
            {
              value: actor.system,
              label: t('particles.actor.missing', { name: basename(actor.system) }),
            },
          ]),
    ],
    [actor.system, systems, t],
  )

  return (
    <PropertySection
      title={t('particles.actor.title')}
      description={t('particles.actor.description')}
      scId="particleEffect"
    >
      <LinkFieldSlot
        accepts={SYSTEMS}
        onDrop={asset => patch({ system: asset.id })}
        onDoubleClick={actor.system !== NONE ? open : undefined}
      >
        <SelectField<string>
          label={t('particles.actor.system')}
          value={actor.system}
          options={options}
          onChange={path => patch({ system: path })}
          hint={HINT_LEFT(t('particles.actor.systemHint'))}
          scId="particleEffect.system"
          actions={
            actor.system !== NONE && (
              <ToolButton
                icon={mdiOpenInNew}
                label={t('particles.actor.open')}
                description={t('particles.actor.openHint')}
                tooltip={TIP_LEFT}
                variant="header"
                onClick={open}
              />
            )
          }
        />
      </LinkFieldSlot>
      <ToggleField
        label={t('particles.actor.autoActivate')}
        hint={tipOf(
          t('particles.actor.autoActivateHint'),
          autoStartNeed && needSentence(t, autoStartNeed, null),
        )}
        disabled={autoStartNeed !== undefined}
        value={actor.autoActivate ?? true}
        scId="particleEffect.autoActivate"
        onChange={autoActivate => patch({ autoActivate })}
        onReset={actor.autoActivate === false ? () => patch({ autoActivate: true }) : undefined}
      />
      {system && system.parameters.length === 0 && (
        <QuietNote>{t('particles.actor.noParameters')}</QuietNote>
      )}
      {system?.parameters
        .filter(parameter => isParameterValueShown(system, parameter))
        .map(parameter => (
          <ParameterRow
            key={parameter.name}
            parameter={parameter}
            read={isParameterRead(system, parameter.name)}
            value={actor.parameters?.[parameter.name]}
            onChange={value => patch({ parameters: { [parameter.name]: value } })}
          />
        ))}
    </PropertySection>
  )
}

/** The system as its tab holds it (unsaved edits included), read from its file the first time. */
function useHeldSystem(path: string) {
  const system = particleDocuments.useEntries(state => (path ? state.entries[path]?.value : null))
  useEffect(() => {
    if (path) particleDocuments.ensure(path).catch(() => undefined)
  }, [path])
  return system ?? null
}

/** One user parameter: the actor's own value, or the system's while it has none. */
function ParameterRow({
  parameter,
  read,
  value,
  onChange,
}: {
  parameter: ParticleParameter
  /** Whether an input that plays reads it: until one does, its value changes nothing on screen. */
  read: boolean
  value: unknown
  onChange: (value: number | [number, number, number] | string | null) => void
}) {
  const { t } = useTranslation()
  const label = parameter.name
  const hint = tipOf(
    t('particles.actor.parameterHint', { name: parameter.name }),
    read ? undefined : t('particles.needs.unlinkedHere'),
  )
  const disabled = !read
  const scId = `particleEffect.parameters.${parameter.name}`
  const onReset = value === undefined ? undefined : () => onChange(null)
  if (parameter.type === 'float')
    return (
      <NumberField
        {...EDIT_GESTURE}
        label={label}
        hint={hint}
        disabled={disabled}
        value={typeof value === 'number' ? value : parameter.value}
        step={0.01}
        scId={scId}
        onChange={onChange}
        onReset={onReset}
      />
    )
  if (parameter.type === 'vector') {
    const held =
      Array.isArray(value) && value.length === 3 && value.every(n => typeof n === 'number')
        ? value
        : parameter.value
    const [x, y, z] = [Number(held[0]), Number(held[1]), Number(held[2])]
    return (
      <VectorField
        {...EDIT_GESTURE}
        label={label}
        hint={hint}
        disabled={disabled}
        value={{ x, y, z }}
        step={0.01}
        scId={scId}
        defaults={{ x: parameter.value[0], y: parameter.value[1], z: parameter.value[2] }}
        onChange={next => onChange([next.x, next.y, next.z ?? z])}
      />
    )
  }
  return (
    <ColorField
      {...EDIT_GESTURE}
      label={label}
      hint={hint}
      disabled={disabled}
      value={typeof value === 'string' ? value : parameter.value}
      scId={scId}
      onChange={onChange}
      onReset={onReset}
    />
  )
}
