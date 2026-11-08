import { useTranslation } from 'react-i18next'
import { DescriptorSection } from '@/components/DescriptorSection'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { act } from '@/core/actions/registry'
import { useMaterialEdits } from '../materialEdits'
import { blendWaitsForSave, materialFieldsOf, valuesOfEngine } from '../materialValues'
import type { ModelInfo } from '../modelInfo'

type CharacterMaterialProps = {
  path: string
  material: ModelInfo['materials'][number]
}

/** One material on the rows a mesh's has, folded. Alone redrawn while its value moves. */
function CharacterMaterial({ path, material }: CharacterMaterialProps) {
  const { t } = useTranslation()
  const held = useMaterialEdits(state => state.entries[path]?.[material.id])
  const now = held?.now ?? valuesOfEngine(material)
  const saved = held?.saved ?? now
  return (
    <DescriptorSection
      title={material.name}
      scId={`character.material.${material.id}`}
      defaultOpen={false}
      fields={materialFieldsOf(now, saved, material.inSource)}
      onChange={(name, value) =>
        act('character.setMaterial', { model: path, material: material.id, [name]: value })
      }
    >
      {blendWaitsForSave(saved, now) && (
        <QuietNote>{t('character.material.blendAfterSave')}</QuietNote>
      )}
    </DescriptorSection>
  )
}

/**
 * A model's materials in its Details. A change is live in its tab and one undo step; ⌘S writes them
 * into its source and recompiles.
 */
export function CharacterMaterials({
  path,
  materials,
}: {
  path: string
  materials: ModelInfo['materials']
}) {
  const { t } = useTranslation()
  return (
    <PropertySection
      title={t('character.info.materials', { count: materials.length })}
      scId="character.materials"
    >
      {materials.map(material => (
        <CharacterMaterial key={material.id} path={path} material={material} />
      ))}
    </PropertySection>
  )
}
