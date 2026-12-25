import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import type { Actor, ActorKind, ActorOf } from '@/model/level'
import {
  PLANAR_REFLECTION_DEFAULTS,
  PLANAR_REFLECTION_RANGES,
  type PlanarReflectionField,
} from '@/model/planarReflection'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { ActorListSection } from './ActorListSection'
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
const DRAWN: ReadonlySet<ActorKind> = new Set<ActorKind>(['mesh', 'model', 'group', 'water'])
const isDrawn = (one: Actor) => DRAWN.has(one.kind)

/** The actors the mirror leaves out of its image. */
function HiddenActorsSection({ actor }: { actor: Mirror }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const differ = useDiffer(actor)(one => one.hiddenActors ?? [])
  return (
    <ActorListSection
      ids={actor.hiddenActors ?? []}
      differ={differ}
      offered={isDrawn}
      onChange={ids => patch({ hiddenActors: ids.length ? ids : undefined })}
      scId="planarReflection.hidden"
      words={{
        title: t('details.planarReflection.hidden'),
        description: t('details.planarReflection.hiddenDescription'),
        differ: t('details.planarReflection.hiddenDiffer'),
        gone: t('details.planarReflection.hiddenGone'),
        rowHint: t('details.planarReflection.hiddenRowHint'),
        remove: name => t('details.planarReflection.showAgain', { name }),
        removeHint: t('details.planarReflection.showAgainHint'),
        add: t('details.planarReflection.hide'),
        choose: t('details.planarReflection.hideChoose'),
        addHint: t('details.planarReflection.hideHint'),
      }}
    />
  )
}
