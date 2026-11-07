import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { useMaterialEdits } from '../materialEdits'
import { materialFieldsOf, valuesOfEngine } from '../materialValues'
import type { ModelInfo } from '../modelInfo'

type CharacterMaterialProps = {
  path: string
  material: ModelInfo['materials'][number]
  /** Its source changed since the compile: what it wears is not known, which is no « no image ». */
  stale: boolean
}

/** One material on the rows a mesh's has, folded. Alone redrawn while its value moves. */
function CharacterMaterial({ path, material, stale }: CharacterMaterialProps) {
  const { t } = useTranslation()
  const held = useMaterialEdits(state => state.entries[path]?.[material.id])
  const now = held?.now ?? valuesOfEngine(material)
  return (
    <DescriptorSection
      title={material.name}
      description={
        material.maps.map(map => t(`character.info.slots.${map.slot}`)).join(' · ') ||
        (stale ? undefined : t('character.info.noMap'))
      }
      scId={`character.material.${material.id}`}
      defaultOpen={false}
      fields={materialFieldsOf(now, held?.saved ?? now, material.inSource)}
      onChange={(name, value) =>
        act('character.setMaterial', { model: path, material: material.id, [name]: value })
      }
    />
  )
}

/**
 * A model's materials in its Details. A change is live in its tab and one undo step; ⌘S writes them
 * into its source and recompiles.
 */
export function CharacterMaterials({
  path,
  materials,
  stale,
}: {
  path: string
  materials: ModelInfo['materials']
  stale: boolean
}) {
  const { t } = useTranslation()
  return (
    <PropertySection
      title={t('character.info.materials', { count: materials.length })}
      scId="character.materials"
    >
      {materials.map(material => (
        <CharacterMaterial key={material.id} path={path} material={material} stale={stale} />
      ))}
    </PropertySection>
  )
}
