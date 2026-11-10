import { mdiTrashCanOutline } from '@mdi/js'
import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertyControl } from '@/components/PropertyControl'
import { PropertyLine } from '@/components/PropertyLine'
import { PANEL_GROUP_LABEL_WIDE } from '@/components/styles'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { tipOf } from '@/components/fieldDisabled'
import { needSentence } from '@/features/details/fieldNeeds'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import {
  MODULE_FACTS,
  type ParticleEmitter,
  type ParticleModule,
  type ParticleSystem,
  newModule,
} from '@/model/particleSystem'
import type { FieldValue, PropertySpec } from '@shared/domain/propertySpec'
import { FLAT_CURVE } from '@/components/curveGeometry'
import {
  fallbackOf,
  fieldValue,
  fieldWaitsOn,
  isExpertField,
  linkTypeOf,
  moduleFields,
  playedEnd,
  type ModuleField,
} from '../moduleFields'
import { CurveField } from '@/components/CurveField'
import { ParticleGradientField } from './ParticleGradientField'
import { ParticleLinkButton, ParticleLinkedRow } from './ParticleLink'

type ParticleModuleBlockProps = {
  path: string
  system: ParticleSystem
  emitter: ParticleEmitter
  module: ParticleModule
  /** Its place in the emitter's modules: what the actions name it by. */
  index: number
}

type Edits = {
  set(patch: Record<string, unknown>): void
  /** Several inputs at once are one step: both ends of a range. */
  link(inputs: string[], parameter: string | null): void
}

const editsOf = (path: string, emitter: string, index: number): Edits => ({
  set: patch => act('particleSystem.setModule', { path, emitter, index, patch }, 'ui'),
  link: (input, parameter) =>
    act('particleSystem.linkInput', { path, emitter, index, input, parameter }, 'ui'),
})

const specOf = (field: ModuleField): PropertySpec | undefined => {
  switch (field.kind) {
    case 'number':
      return { control: 'number', min: field.min, max: field.max, step: field.step }
    case 'slider':
      return { control: 'slider', min: field.min, max: field.max, step: field.step }
    case 'color':
      return { control: 'color' }
    case 'vector':
      return { control: 'vector3', step: field.step }
    case 'choice':
      return { control: 'choice', options: field.options, labelPrefix: field.labelPrefix }
    default:
      return undefined
  }
}

const isFieldValue = (value: unknown): value is FieldValue =>
  typeof value === 'number' ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  (Array.isArray(value) && value.length === 3 && value.every(n => typeof n === 'number'))

/**
 * One module of an emitter's stack: its name (what it does on the
 * label's tooltip), its switch and its remove button unless every emitter needs it, then its
 * inputs, each linkable to a user parameter of its type where the engine can feed one.
 */
export function ParticleModuleBlock({
  path,
  system,
  emitter,
  module,
  index,
}: ParticleModuleBlockProps) {
  const { t } = useTranslation()
  const required = MODULE_FACTS[module.type].required
  const scId = `particles.${emitter.id}.${index}`
  const title = t(`particles.modules.${module.type}`)
  const edits = editsOf(path, emitter.id, index)

  return (
    <Fragment>
      <PropertyLine
        label={title}
        root="div"
        name="none"
        className="mt-1"
        hint={HINT_LEFT(t(`particles.moduleHints.${module.type}`))}
        actions={
          !required && (
            <ToolButton
              icon={mdiTrashCanOutline}
              label={t('particles.module.remove')}
              description={t('particles.module.removeHint')}
              tooltip={TIP_LEFT}
              variant="row"
              onClick={() =>
                act('particleSystem.removeModule', { path, emitter: emitter.id, index }, 'ui')
              }
            />
          )
        }
      >
        <span className={PANEL_GROUP_LABEL_WIDE}>{title}</span>
      </PropertyLine>

      {!required && (
        <ToggleField
          label={t('particles.module.enabled')}
          value={module.enabled}
          hint={HINT_LEFT(t('particles.module.enabledHint'))}
          scId={`${scId}.enabled`}
          onChange={enabled => edits.set({ enabled })}
        />
      )}

      {/* A module turned off plays nothing: its inputs would be controls that do nothing. */}
      {module.enabled &&
        moduleFields(module)
          .filter(field => !isExpertField(field))
          .map(field => (
            <FieldRow
              key={field.name}
              field={field}
              system={system}
              emitter={emitter}
              module={module}
              edits={edits}
              scId={scId}
            />
          ))}
    </Fragment>
  )
}

/** The rare fields of an emitter's modules, which its folded section draws instead of their blocks. */
export function ParticleExpertFields({
  path,
  system,
  emitter,
}: Pick<ParticleModuleBlockProps, 'path' | 'system' | 'emitter'>) {
  return emitter.modules.map(
    (module, index) =>
      module.enabled &&
      moduleFields(module)
        .filter(isExpertField)
        .map(field => (
          <FieldRow
            key={`${index}:${field.name}`}
            field={field}
            system={system}
            emitter={emitter}
            module={module}
            edits={editsOf(path, emitter.id, index)}
            scId={`particles.${emitter.id}.${index}`}
          />
        )),
  )
}

type FieldRowProps = {
  field: ModuleField
  system: ParticleSystem
  emitter: ParticleEmitter
  module: ParticleModule
  edits: Edits
  scId: string
}

function FieldRow({ field, system, emitter, module, edits, scId }: FieldRowProps) {
  const { t } = useTranslation()
  const label = t(`particles.fields.${field.name}`)
  const hint = HINT_LEFT(t(`particles.fieldHints.${field.name}`))
  const blockedOf = (input: string) => {
    const need = fieldWaitsOn(module, emitter, input)
    return need && needSentence(t, need, null)
  }
  const linkButton = (input: string, both?: string) => {
    const type = linkTypeOf(module, input)
    if (!type) return null
    return (
      <ParticleLinkButton
        system={system}
        type={type}
        linked={module.links?.[input] ?? null}
        onLink={parameter => edits.link(both ? [input, both] : [input], parameter)}
      />
    )
  }

  if (field.kind === 'gradient') {
    const init = emitter.modules.find(one => one.type === 'initializeParticle')
    if (module.type !== 'colorOverLife' || init?.type !== 'initializeParticle') return null
    const start = { color: init.color, opacity: init.opacity }
    return (
      <ParticleGradientField
        label={label}
        hint={hint}
        start={start}
        end={playedEnd(start, { color: module.endColor, opacity: module.endOpacity })}
      />
    )
  }

  if (field.kind === 'curve') {
    if (module.type !== 'spawnRate') return null
    const curve = module.curve
    const blocked = blockedOf('curve')
    return (
      <>
        <ToggleField
          label={label}
          value={curve !== undefined}
          hint={tipOf(t(`particles.fieldHints.${field.name}`), blocked)}
          disabled={blocked !== undefined}
          scId={`${scId}.curve`}
          onChange={on => edits.set({ curve: on ? FLAT_CURVE : null })}
        />
        {curve && (
          <CurveField
            label={t('particles.fields.curvePoints')}
            hint={tipOf(t('particles.fieldHints.curvePoints'), blocked)}
            disabled={blocked !== undefined}
            points={curve}
            scId={`${scId}.curvePoints`}
            onChange={points => edits.set({ curve: points })}
            onReset={() => edits.set({ curve: FLAT_CURVE })}
          />
        )}
      </>
    )
  }

  if (field.kind === 'lifeCurve') {
    if (module.type !== 'scaleSpriteSize') return null
    const blocked = blockedOf(field.name)
    return (
      <CurveField
        label={label}
        hint={tipOf(t(`particles.fieldHints.${field.name}`), blocked)}
        disabled={blocked !== undefined}
        points={module.scale}
        scId={`${scId}.${field.name}`}
        onChange={points => edits.set({ scale: points })}
        onReset={() => edits.set({ scale: newModule('scaleSpriteSize').scale })}
      />
    )
  }

  if (field.kind === 'range') {
    const fromLink = module.links?.[field.from] ?? null
    if (fromLink !== null && fromLink === module.links?.[field.to])
      return (
        <ParticleLinkedRow
          label={label}
          hint={hint}
          parameter={fromLink}
          action={linkButton(field.from, field.to)}
        />
      )
    return (
      <>
        {[field.from, field.to].map(input => (
          <SingleRow
            key={input}
            name={input}
            spec={{ control: 'number', min: field.min, step: field.step }}
            module={module}
            edits={edits}
            scId={scId}
            link={linkButton(input)}
            blocked={blockedOf(input)}
          />
        ))}
      </>
    )
  }

  return (
    <SingleRow
      name={field.name}
      spec={specOf(field)}
      module={module}
      edits={edits}
      scId={scId}
      link={linkButton(field.name)}
      blocked={blockedOf(field.name)}
    />
  )
}

/**
 * One input: its value's control, or the parameter it reads, which stays free since its link button
 * is the way to take the link off. An input that waits takes neither a value nor a new link.
 */
function SingleRow({
  name,
  spec,
  module,
  edits,
  scId,
  link,
  blocked,
}: {
  name: string
  spec: PropertySpec | undefined
  module: ParticleModule
  edits: Edits
  scId: string
  link: ReactNode
  blocked: string | undefined
}) {
  const { t } = useTranslation()
  const label = t(`particles.fields.${name}`)
  const value = fieldValue(module, name)
  // A native list has nowhere for a sentence per entry: the row says what the one in hand does.
  const hint = [
    t(`particles.fieldHints.${name}`),
    spec?.control === 'choice' ? t(`${spec.labelPrefix}${String(value)}Hint`) : '',
  ]
    .filter(Boolean)
    .join(' ')
  const linked = module.links?.[name]
  if (linked)
    return (
      <ParticleLinkedRow label={label} hint={HINT_LEFT(hint)} parameter={linked} action={link} />
    )
  const fallback = fallbackOf(module, name)
  if (!isFieldValue(value)) return null
  return (
    <PropertyControl
      field={{ name, value, spec, fallback: isFieldValue(fallback) ? fallback : undefined }}
      label={label}
      hint={hint}
      blocked={blocked}
      section={scId}
      action={blocked === undefined ? link : undefined}
      onChange={next => edits.set({ [name]: next })}
    />
  )
}
