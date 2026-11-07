import { needSentence } from '@/features/details/fieldNeeds'
import { mdiPlaylistPlus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { TextField } from '@/components/TextField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { tipOf } from '@/components/fieldDisabled'
import { HINT_LEFT, HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import {
  MODULE_FACTS,
  MODULE_TYPES,
  PARTICLE_STAGES,
  type ParticleEmitter,
  type ParticleStage,
  type ParticleSystem,
} from '@/model/particleSystem'
import { autoCapacity, planSystem } from '@/runtime/particles/plan'
import { determinismWaitsOn, seedWaitsOn } from '../moduleFields'
import { ParticleExpertFields, ParticleModuleBlock } from './ParticleModuleBlock'

type ParticleEmitterStackProps = {
  path: string
  system: ParticleSystem
  emitter: ParticleEmitter
}

/**
 * The selected emitter as a stack: its name and its switch, then its modules under the four stages
 * they run at, each stage offering the modules it may still take, then its rare settings, folded.
 * An emitter turned off plays nothing (`plan.ts`, `planSystem`): the rest would be controls that do
 * nothing, and comes back with the switch, kept as it was.
 */
export function ParticleEmitterStack({ path, system, emitter }: ParticleEmitterStackProps) {
  return (
    <>
      <EmitterProperties path={path} emitter={emitter} />
      {emitter.enabled && (
        <>
          {PARTICLE_STAGES.map(stage => (
            <StageSection key={stage} path={path} system={system} emitter={emitter} stage={stage} />
          ))}
          <EmitterAdvanced path={path} system={system} emitter={emitter} />
        </>
      )}
    </>
  )
}

const emitterEdit = (path: string, emitter: ParticleEmitter) => (patch: Record<string, unknown>) =>
  act('particleSystem.setEmitter', { path, emitter: emitter.id, patch }, 'ui')

function EmitterProperties({ path, emitter }: Omit<ParticleEmitterStackProps, 'system'>) {
  const { t } = useTranslation()
  const set = emitterEdit(path, emitter)
  const scId = `particles.${emitter.id}`
  return (
    <PropertySection
      title={t('particles.emitter.title')}
      description={t('particles.emitter.description')}
      scId={`${scId}.properties`}
    >
      <TextField
        {...EDIT_GESTURE}
        label={t('particles.emitter.name')}
        hint={HINT_LEFT(t('particles.emitter.nameHint'))}
        value={emitter.name}
        scId={`${scId}.name`}
        onChange={name => set({ name })}
      />
      <ToggleField
        label={t('particles.emitter.enabled')}
        hint={HINT_LEFT(t('particles.emitter.enabledHint'))}
        value={emitter.enabled}
        scId={`${scId}.enabled`}
        onChange={enabled => set({ enabled })}
      />
    </PropertySection>
  )
}

function EmitterAdvanced({ path, system, emitter }: ParticleEmitterStackProps) {
  const { t } = useTranslation()
  const set = emitterEdit(path, emitter)
  const seedNeed = seedWaitsOn(emitter)
  const determinismNeed = determinismWaitsOn(emitter)
  const plan = planSystem({ ...system, emitters: [emitter] })[0]
  const automatic = plan ? autoCapacity(plan) : 1
  const scId = `particles.${emitter.id}`
  return (
    <PropertySection
      title={t('particles.emitter.advanced')}
      description={t('particles.emitter.advancedHint')}
      scId={`${scId}.advanced`}
      defaultOpen={false}
    >
      <NumberField
        {...EDIT_GESTURE}
        label={t('particles.emitter.capacity')}
        hint={HINT_LEFT(t('particles.emitter.capacityHint', { capacity: automatic }))}
        value={emitter.capacity ?? automatic}
        min={1}
        max={1_000_000}
        step={1}
        scId={`${scId}.capacity`}
        onChange={capacity => set({ capacity: Math.round(capacity) })}
        onReset={emitter.capacity === undefined ? undefined : () => set({ capacity: null })}
      />
      <ToggleField
        label={t('particles.emitter.determinism')}
        hint={tipOf(
          t('particles.emitter.determinismHint'),
          determinismNeed && needSentence(t, determinismNeed, null),
        )}
        disabled={determinismNeed !== undefined}
        value={emitter.determinism}
        scId={`${scId}.determinism`}
        onChange={determinism => set({ determinism })}
      />
      <NumberField
        {...EDIT_GESTURE}
        label={t('particles.emitter.seed')}
        // Greyed while it draws nothing, its tooltip saying what to turn on first.
        hint={tipOf(t('particles.emitter.seedHint'), seedNeed && needSentence(t, seedNeed, null))}
        disabled={seedNeed !== undefined}
        value={emitter.seed}
        min={0}
        step={1}
        scId={`${scId}.seed`}
        onChange={seed => set({ seed: Math.round(seed) })}
        onReset={emitter.seed === 1 ? undefined : () => set({ seed: 1 })}
      />
      <ParticleExpertFields path={path} system={system} emitter={emitter} />
    </PropertySection>
  )
}

function StageSection({
  path,
  system,
  emitter,
  stage,
}: ParticleEmitterStackProps & { stage: ParticleStage }) {
  const { t } = useTranslation()
  const addable = MODULE_TYPES.filter(
    type =>
      MODULE_FACTS[type].stage === stage &&
      !(MODULE_FACTS[type].unique && emitter.modules.some(module => module.type === type)),
  )
  const held = emitter.modules
    .map((module, index) => ({ module, index }))
    .filter(({ module }) => MODULE_FACTS[module.type].stage === stage)
  return (
    <PropertySection
      title={t(`particles.stages.${stage}`)}
      description={t(`particles.stageHints.${stage}`)}
      scId={`particles.${emitter.id}.${stage}`}
      actions={
        addable.length > 0 && (
          <MenuButton
            icon={mdiPlaylistPlus}
            label={t('particles.module.add')}
            description={t('particles.module.addHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            // Two rows at least, so one addable module still opens a menu that names it.
            rowCount={Math.max(2, addable.length)}
            opensOnClick
            rows={close =>
              addable.map(type => (
                <MenuRow
                  key={type}
                  label={t(`particles.modules.${type}`)}
                  tip={HINT_RIGHT(t(`particles.moduleHints.${type}`))}
                  onSelect={() => {
                    act('particleSystem.addModule', { path, emitter: emitter.id, type }, 'ui')
                    close()
                  }}
                />
              ))
            }
          />
        )
      }
    >
      {held.map(({ module, index }) => (
        <ParticleModuleBlock
          key={`${module.type}:${index}`}
          path={path}
          system={system}
          emitter={emitter}
          module={module}
          index={index}
        />
      ))}
    </PropertySection>
  )
}
