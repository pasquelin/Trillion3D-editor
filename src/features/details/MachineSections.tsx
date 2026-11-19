import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { AIRCRAFT_DEFAULTS, type ActorOf, type AircraftSettings } from '@/model/level'
import { fieldChoice, fieldWords } from '@/features/settings/fieldWords'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { childrenOf } from '@/model/hierarchy'
import { AIRCRAFT, isVehicle, machineOf, machinesOf, NO_MACHINE } from '@/model/machine'
import { useLevelStore } from '@/stores/level'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useCommonFields, useDetailsTargets, useEngineWrite, usePatch } from './detailsTargets'
import { placedFields, VEHICLE_PARTS } from './engineCategories'
import { EngineFields } from './EngineSections'
import { useWorldFacts } from './engineWorld'

/**
 * What a dynamic body is played as, and the machine's own sections: a vehicle's wheels and the
 * engine's machine (`engine.schema` objects=vehicle, each kind with its own defaults), part by
 * part as its Details lay them (`engineCategories.ts`), or an aeroplane's flight model.
 */

const VEHICLE_WORDS = fieldWords('objects.vehicle')

/** Details › Physics › Machine: none, one of the engine's kinds of vehicle, or an aeroplane. */
export function MachineRow({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const { ids, actors } = useDetailsTargets(actor)
  const machine = machineOf(actor)
  const mixed = actors.some(one => machineOf(one) !== machine)
  // The vehicles named as the engine names its kinds (`engine.schema` vehicleKinds).
  const label = (value: string) =>
    isVehicle(value)
      ? fieldChoice(t, 'kind', value, VEHICLE_WORDS)
      : t(value === AIRCRAFT ? 'details.machine.aircraft' : 'details.machine.none')
  const machines = machinesOf(Object.keys(schema?.vehicleKinds ?? {}))
  return (
    <SelectField
      label={t('details.machine.label')}
      value={mixed ? null : machine}
      unnamedLabel={mixed ? t('details.multipleValues') : undefined}
      options={machines.map(value => ({ value, label: label(value) }))}
      hint={HINT_LEFT(t('details.machine.hint'))}
      scId="physics.machine"
      onChange={value => act('level.setMachine', { ids, machine: value }, 'ui')}
    />
  )
}

/** The sections of the machine a dynamic body is, after its Physics: its wheels, and each part
 *  of its machine its kind has rows in — a car draws no lean, a motorcycle no tracks. */
export function MachineSections({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const world = useWorldFacts(schema)
  const machine = machineOf(actor)
  if (machine === AIRCRAFT) return <AircraftSection actor={actor} />
  if (machine === NO_MACHINE) return null
  const parts = VEHICLE_PARTS.filter(
    part =>
      part === 'vehicle' ||
      (schema !== null && world !== null && placedFields(schema, actor, part, world).length > 0),
  )
  return (
    <>
      {parts.map(part => (
        <PropertySection
          key={part}
          title={t(`details.vehicleParts.${part}`)}
          description={t(`details.vehiclePartHints.${part}`)}
          scId={`details.${part}`}
          defaultOpen={part === 'vehicle'}
        >
          {part === 'vehicle' && <WheelRows actor={actor} />}
          <EngineFields actor={actor} place={part} />
        </PropertySection>
      ))}
    </>
  )
}

/** The body's children that are its wheels, one switch each: the engine turns those it names. */
function WheelRows({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const { ids } = useDetailsTargets(actor)
  const write = useEngineWrite(actor, 'vehicle')
  const children = useLevelStore(
    useShallow(state =>
      state.level
        ? childrenOf(state.level, actor.id).flatMap(one => (one.kind === 'mesh' ? [one.name] : []))
        : [],
    ),
  )
  // Each vehicle has wheels of its own: several are given theirs one at a time.
  if (ids.length > 1) return <QuietNote>{t('details.wheels.several')}</QuietNote>
  if (children.length === 0) return <QuietNote>{t('details.wheels.none')}</QuietNote>
  const named = actor.engine?.vehicle?.wheels
  const wheels = Array.isArray(named) ? named.map(String) : []
  return (
    <>
      {children.map(name => (
        <ToggleField
          key={name}
          label={name}
          value={wheels.includes(name)}
          hint={HINT_LEFT(t('details.wheels.hint'))}
          scId={`vehicle.wheels.${name}`}
          onChange={on =>
            write.set({ wheels: on ? [...wheels, name] : wheels.filter(one => one !== name) })
          }
        />
      ))}
    </>
  )
}

/** What each field of the flight model takes, in its units. */
const AIRCRAFT_SPECS: Record<keyof AircraftSettings, PropertySpec> = {
  maxThrust: { control: 'number', min: 0, step: 100 },
  wingArea: { control: 'number', min: 0.1, step: 0.5 },
  stallAngle: { control: 'slider', min: 1, max: 45, step: 0.5 },
  agility: { control: 'number', min: 0, step: 0.05 },
  drag: { control: 'slider', min: 0, max: 1, step: 0.005 },
}

const AIRCRAFT_FIELDS = Object.keys(AIRCRAFT_DEFAULTS).filter(
  (name): name is keyof AircraftSettings => name in AIRCRAFT_SPECS,
)

function aircraftFields(actor: ActorOf<'mesh'>): PropertyField[] {
  return AIRCRAFT_FIELDS.map(name => ({
    name,
    value: actor.aircraft?.[name] ?? AIRCRAFT_DEFAULTS[name],
    spec: AIRCRAFT_SPECS[name],
    fallback: AIRCRAFT_DEFAULTS[name],
  }))
}

/** The editor's flight model (`aerodynamics.ts`): a light aircraft's where it sets none. */
function AircraftSection({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, aircraftFields)
  return (
    <DescriptorSection
      title={t('details.aircraft.title')}
      description={t('details.aircraft.description')}
      scId="aircraft"
      fields={fields}
      labelPrefix="details.aircraft.fields."
      hintPrefix="details.aircraft.hints."
      onChange={(name, value) => patch({ aircraft: { [name]: value } })}
      onPatch={values => patch({ aircraft: values })}
    />
  )
}
