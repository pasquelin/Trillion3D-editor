import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ActorOf } from '@/model/level'
import { WEARABLE } from '../useMaterialTypes'
import { MaterialFileField } from './MaterialFileField'

/**
 * A mesh's material slot: the material file it wears, or none, and the way to make one of the
 * mesh's own material (« Extract to a material file »), which the actor then wears. While a file
 * is worn, the mesh's own material is kept underneath, untouched, for when the file is let go.
 */
export function MaterialSlotSection({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const worn = actor.materialFile ?? null
  return (
    <PropertySection title={t('material.sections.slot')} scId="material.slot">
      <MaterialFileField
        label={t('material.file')}
        hint={t('material.fileHint')}
        value={worn}
        takes={WEARABLE}
        scId="material.file"
        onChange={path => act('material.assign', { actorId: actor.id, path }, 'ui')}
      />
      {!worn && (
        <Button
          className="w-full"
          onClick={() => act('material.extract', { actorId: actor.id, open: true }, 'ui')}
          {...HINT_LEFT(t('material.extractHint'))}
        >
          {t('material.extract')}
        </Button>
      )}
    </PropertySection>
  )
}
