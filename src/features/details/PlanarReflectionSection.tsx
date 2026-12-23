import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { Actor, ActorKind, ActorOf } from '@/model/level'
import {
  PLANAR_REFLECTION_DEFAULTS,
  PLANAR_REFLECTION_RANGES,
  type PlanarReflectionField,
} from '@/model/planarReflection'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useActorChoices } from './actorChoices'
import { useCarriedNames } from './carriedNames'
import { useCommonFields, useDiffer, usePatch } from './detailsTargets'

type Mirror = ActorOf<'planarReflection'>

/** How far one drag step goes: the engine says a range, never a step. */
const STEPS: Record<PlanarReflectionField, number> = {
  screenPercentage: 1,
  normalDistortionStrength: 0.1,
  prefilterRoughness: 0.001,
  prefilterRoughnessDistance: 1,
  extraFov: 1,
  distanceFromPlaneFadeoutStart: 0.05,
  distanceFromPlaneFadeoutEnd: 0.05,
  angleFromPlaneFadeStart: 1,
  angleFromPlaneFadeEnd: 1,
}

/** A field with both bounds is a slider; one the engine holds on no side is a distance, from 0. */
function specOf(name: PlanarReflectionField): PropertySpec {
  const { min = 0, max } = PLANAR_REFLECTION_RANGES[name]
  const step = STEPS[name]
  return max === undefined
    ? { control: 'number', min, step }
    : { control: 'slider', min, max, step }
}

// In the order they are read: `STEPS`' own keys.
const FIELDS = Object.keys(STEPS) as PlanarReflectionField[]

/** A Planar Reflection's settings as descriptors. With no blur (`writePrefilterBlock`: the two
 *  multiply), the distance at which it is whole changes nothing. */
export function planarReflectionFields(actor: Mirror): PropertyField[] {
  const valueOf = (name: PlanarReflectionField) => actor[name] ?? PLANAR_REFLECTION_DEFAULTS[name]
  return FIELDS.map(name => ({
    name,
    value: valueOf(name),
    spec: specOf(name),
    fallback: PLANAR_REFLECTION_DEFAULTS[name],
    ...(name === 'prefilterRoughnessDistance' && valueOf('prefilterRoughness') === 0
      ? { blocked: 'details.planarReflection.needs.blur' }
      : {}),
  }))
}

/** The Planar Reflection in the Details panel: its image, where it shows, and what it leaves out. */
export function PlanarReflectionSections({ actor }: { actor: Mirror }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, planarReflectionFields)
  return (
    <>
      <DescriptorSection
        title={t('details.planarReflection.title')}
        description={t('details.planarReflection.description')}
        scId="planarReflection"
        fields={fields}
        labelPrefix="details.planarReflection.fields."
        hintPrefix="details.planarReflection.fieldHints."
        onChange={(name, value) => patch({ [name]: value })}
        onPatch={patch}
      />
      <HiddenActorsSection actor={actor} />
    </>
  )
}

/** The kinds a mirror draws something of: the only ones worth leaving out of it. */
const DRAWN: ReadonlySet<ActorKind> = new Set<ActorKind>(['mesh', 'model', 'group'])
const isDrawn = (one: Actor) => DRAWN.has(one.kind)
const anyActor = () => true

/** The actors the mirror leaves out of its image: each on a line with its cross, one more chosen
 *  in the list under them. Mirrors edited together that leave out others show none. */
function HiddenActorsSection({ actor }: { actor: Mirror }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)(one => one.hiddenActors ?? [])
  const choices = useActorChoices(isDrawn)
  // An agent, or a script, may hide one of a kind the list does not offer: named all the same.
  const named = useActorChoices(anyActor)
  const hidden = actor.hiddenActors ?? []
  const write = (next: string[]) => patch({ hiddenActors: next.length ? next : undefined })
  const nameIn = new Map(named.map(({ value, label }) => [value, label]))
  const carried = useCarriedNames(hidden.filter(id => !nameIn.has(id)))
  const nameOf = (id: string) =>
    nameIn.get(id) ?? carried.get(id) ?? t('details.planarReflection.hiddenGone')
  return (
    <PropertySection
      title={t('details.planarReflection.hidden')}
      description={t('details.planarReflection.hiddenDescription')}
      scId="planarReflection.hidden"
    >
      {differ ? (
        <QuietNote>{t('details.planarReflection.hiddenDiffer')}</QuietNote>
      ) : (
        <>
          {hidden.map(id => (
            <PropertyLine
              key={id}
              label={nameOf(id)}
              root="div"
              hint={HINT_LEFT(t('details.planarReflection.hiddenRowHint'))}
              actions={
                <ToolButton
                  icon={mdiClose}
                  label={t('details.planarReflection.showAgain', { name: nameOf(id) })}
                  description={t('details.planarReflection.showAgainHint')}
                  tooltip={TIP_LEFT}
                  variant="row"
                  onClick={() => write(hidden.filter(one => one !== id))}
                />
              }
            >
              {null}
            </PropertyLine>
          ))}
          <SelectField<string>
            label={t('details.planarReflection.hide')}
            value={null}
            unnamedLabel={t('details.planarReflection.hideChoose')}
            options={choices.filter(choice => !hidden.includes(choice.value))}
            hint={HINT_LEFT(t('details.planarReflection.hideHint'))}
            scId="planarReflection.hidden.add"
            onChange={id => write([...hidden, id])}
          />
        </>
      )}
    </PropertySection>
  )
}
