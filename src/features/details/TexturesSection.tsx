import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import type { ImageTemplate } from '@/features/image/imageTemplates'
import type { PhysicalSlot, TextureSlot } from '@/model/level'
import { PictureField } from './PictureField'

type Slot = TextureSlot | PhysicalSlot

/**
 * What a new picture of each slot starts as: the value that changes nothing, so a map made blank
 * draws the surface as it was until it is painted — a flat normal, a mid roughness, no metal and
 * no glow (black), full light (white).
 */
const BLANK: Record<Slot, ImageTemplate> = {
  map: 'texture',
  normalMap: 'normal',
  roughnessMap: 'roughness',
  metalnessMap: 'mask',
  aoMap: 'texture',
  emissiveMap: 'mask',
  clearcoatMap: 'texture',
  clearcoatRoughnessMap: 'roughness',
  clearcoatNormalMap: 'normal',
  sheenColorMap: 'texture',
  sheenRoughnessMap: 'roughness',
  specularIntensityMap: 'texture',
}

export type TexturesSectionProps = {
  /** What the section's handles start with: `<scope>.textures`, `<scope>.<slot>`. */
  scope: string
  /** The slots the material reads (`slotsOf`); none, and there is no section. */
  slots: readonly Slot[]
  /** The project path a slot holds. */
  value: (slot: Slot) => string | null
  /** Whether the actors edited together hold different images there. */
  mixed?: (slot: Slot) => boolean
  onChange: (slot: Slot, path: string | null) => void
  /** What a slot waits on, as a translation key (`materialWaitsOn`): greyed, and says so. */
  waits?: (slot: Slot) => string | undefined
}

/**
 * A material's maps, in a section of their own under its flat values: the same words on a mesh and
 * in a material file. Each slot takes an image dropped from the Content Browser on its row.
 */
export function TexturesSection({
  scope,
  slots,
  value,
  mixed,
  onChange,
  waits,
}: TexturesSectionProps) {
  const { t } = useTranslation()
  if (slots.length === 0) return null
  return (
    <PropertySection title={t('inspector.textures')} scId={`${scope}.textures`}>
      {slots.map(slot => {
        const waiting = waits?.(slot)
        return (
          <PictureField
            key={slot}
            label={t(`inspector.fields.${slot}`)}
            hint={t(`inspector.fieldHints.${slot}`)}
            value={value(slot)}
            mixed={mixed?.(slot)}
            scId={`${scope}.${slot}`}
            onChange={path => onChange(slot, path)}
            blocked={waiting ? t(waiting) : undefined}
            template={BLANK[slot]}
          />
        )
      })}
    </PropertySection>
  )
}
