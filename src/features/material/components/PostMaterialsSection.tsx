import { mdiClose, mdiPlus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { PostSettings } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { useMaterialFiles, WEARABLE } from '../useMaterialTypes'
import { MaterialFileField } from './MaterialFileField'

type PostMaterial = NonNullable<PostSettings['materials']>[number]

const NONE: readonly PostMaterial[] = []

/**
 * The Post Process Materials, in World Settings: the post-process material files the level's
 * image goes through, each with its weight — the array of weighted blendables of a post-process
 * volume. Every change is `material.setPostMaterials`.
 */
export function PostMaterialsSection() {
  const { t } = useTranslation()
  const materials = useLevelStore(state => state.level?.settings.post?.materials) ?? NONE
  const write = (next: readonly PostMaterial[]) =>
    act('material.setPostMaterials', { materials: next }, 'ui')
  const change = (at: number, patch: Partial<PostMaterial>) =>
    write(materials.map((one, i) => (i === at ? { ...one, ...patch } : one)))
  // A post-process draws a material or an instance: never a function.
  const { files } = useMaterialFiles(WEARABLE)

  const add = () => {
    const picker = mountedAssetPicker()
    if (!picker) return
    void picker({ accepts: ['material'], label: t('material.postMaterial'), paths: files }).then(
      path => {
        if (path !== null) write([...materials, { path, weight: 1 }])
      },
    )
  }

  return (
    <PropertySection
      title={t('material.sections.postMaterials')}
      description={t('material.postMaterialsDescription')}
      scId="world.postMaterials"
      actions={
        <ToolButton
          icon={mdiPlus}
          label={t('material.addPostMaterial')}
          description={t('material.addPostMaterialHint')}
          tooltip={TIP_LEFT}
          variant="header"
          acts
          onClick={add}
        />
      }
    >
      {materials.length === 0 && (
        <p className="text-muted m-0 text-xs">{t('material.noPostMaterials')}</p>
      )}
      {materials.map((one, at) => (
        <div key={`${one.path}:${at}`} className="flex flex-col">
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <MaterialFileField
                label={t('material.postMaterial')}
                hint={t('material.postMaterialHint')}
                value={one.path}
                takes={WEARABLE}
                scId={`world.postMaterials.${at}`}
                onChange={path =>
                  path ? change(at, { path }) : write(materials.filter((_, i) => i !== at))
                }
              />
            </div>
            <ToolButton
              icon={mdiClose}
              label={t('material.removePostMaterial')}
              description={t('material.removePostMaterialHint')}
              tooltip={TIP_LEFT}
              variant="header"
              acts
              onClick={() => write(materials.filter((_, i) => i !== at))}
            />
          </div>
          {/* `model/level.ts`: the level refuses 0 and anything past 1. */}
          <SliderField
            label={t('material.postMaterialWeight')}
            hint={HINT_LEFT(t('material.postMaterialWeightHint'))}
            scId={`world.postMaterials.${at}.weight`}
            value={one.weight}
            min={0.01}
            max={1}
            step={0.01}
            onReset={one.weight === 1 ? undefined : () => change(at, { weight: 1 })}
            onChange={weight => change(at, { weight })}
            {...EDIT_GESTURE}
          />
        </div>
      ))}
    </PropertySection>
  )
}
