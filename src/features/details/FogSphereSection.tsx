import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { FOG_SPHERE_DEFAULTS, FOG_SPHERE_RANGES, type FogSphereSettings } from '@/model/fogSphere'
import type { ActorOf } from '@/model/level'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'
import { useCommonFields, usePatch } from './detailsTargets'

type FogField = keyof FogSphereSettings

const DENSITY: PropertySpec = { control: 'number', min: 0, step: 0.01 }

const SPECS: Record<FogField, PropertySpec> = {
  radialDensity: DENSITY,
  heightDensity: DENSITY,
  heightFalloff: { control: 'number', ...FOG_SPHERE_RANGES.heightFalloff, step: 10 },
  heightOffset: { control: 'number', step: 0.05 },
  scatteringDistribution: {
    control: 'slider',
    ...FOG_SPHERE_RANGES.scatteringDistribution,
    step: 0.001,
  },
  albedo: { control: 'color' },
  emissive: { control: 'color' },
  emissiveIntensity: { control: 'number', min: 0, step: 0.1 },
  startDistance: { control: 'number', min: 0, step: 0.5 },
  sortPriority: { control: 'slider', ...FOG_SPHERE_RANGES.sortPriority, step: 1 },
}

/**
 * What a row waits on: the coverages of the two densities multiply (`resolveFogSphere`), so with
 * either at 0 nothing shows and the rest changes nothing — the density at 0 stays live, the way
 * out —; a strength multiplies a colour, which black leaves at nothing.
 */
function waitOf(fog: FogSphereSettings, name: FogField): string | undefined {
  // A density at 0 is never greyed, the other at 0 or not.
  if ((name === 'radialDensity' || name === 'heightDensity') && fog[name] === 0) return undefined
  if (name !== 'radialDensity' && fog.radialDensity === 0) return 'details.fogSphere.needs.radial'
  if (name !== 'heightDensity' && fog.heightDensity === 0) return 'details.fogSphere.needs.height'
  if (name === 'emissiveIntensity' && fog.emissive === FOG_SPHERE_DEFAULTS.emissive)
    return 'details.fogSphere.needs.emissive'
  return undefined
}

/** A Fog Sphere's settings as descriptors, in the order they are read. */
export function fogSphereFields(actor: ActorOf<'fogSphere'>): PropertyField[] {
  const fog: FogSphereSettings = { ...FOG_SPHERE_DEFAULTS, ...actor }
  const row = (name: FogField): PropertyField => {
    const blocked = waitOf(fog, name)
    return {
      name,
      value: fog[name],
      spec: SPECS[name],
      fallback: FOG_SPHERE_DEFAULTS[name],
      ...(blocked ? { blocked } : {}),
    }
  }
  return [
    row('radialDensity'),
    row('heightDensity'),
    row('heightFalloff'),
    row('heightOffset'),
    row('albedo'),
    row('scatteringDistribution'),
    row('emissive'),
    row('emissiveIntensity'),
    row('startDistance'),
    row('sortPriority'),
  ]
}

/** The Fog Sphere in the Details panel: its fog, its light, and where it shows. */
export function FogSphereSection({ actor }: { actor: ActorOf<'fogSphere'> }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const fields = useCommonFields(actor, fogSphereFields)
  return (
    <DescriptorSection
      title={t('details.fogSphere.title')}
      description={t('details.fogSphere.description')}
      scId="fogSphere"
      fields={fields}
      labelPrefix="details.fogSphere.fields."
      hintPrefix="details.fogSphere.fieldHints."
      onChange={(name, value) => patch({ [name]: value })}
      onPatch={patch}
    />
  )
}
