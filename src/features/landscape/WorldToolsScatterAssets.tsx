import { needSentence } from '@/features/details/fieldNeeds'
import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { AssetDropTarget } from '@/components/AssetDropTarget'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { Row } from '@/components/Row'
import { ToolButton } from '@/components/ToolButton'
import { tipOf } from '@/components/fieldDisabled'
import { TIP_LEFT } from '@/helpers/tooltip'
import { isCompiledManifest, modelNameOf } from '@/model/compiledModel'
import type { ScatterAsset, ScatterLayer } from '@/model/world'
import { writeLog } from '@/stores/editor'
import { act } from '@/core/actions/registry'
import { scatterWaits, type LayerWait } from './layerWaits'
import { useWorldLayers } from './worldLayers'

type Props = { scatter: ScatterLayer }

/**
 * The props a layer draws and their weights (AI Desktop Studio's `WorldToolsScatterAssets`): a
 * compiled model's `manifest.json` dropped from the Content Browser, named by its folder.
 */
export function WorldToolsScatterAssets({ scatter }: Props) {
  const { t } = useTranslation()
  const said = (wait: LayerWait | null) => (wait ? needSentence(t, wait, null) : undefined)
  const write = (assets: readonly ScatterAsset[]) =>
    act('terrain.updateScatter', { id: scatter.id, assets })
  const waits = scatterWaits(scatter, useWorldLayers())
  const held = said(waits.remove)
  const weighed = said(waits.weight)

  return (
    <PropertyLine label={t('world.assets')} root="div" hint={tipOf(t('world.assetsHint'), held)}>
      <div className="flex min-w-0 flex-col">
        {scatter.assets.map((entry, index) => (
          <Row
            key={entry.assetId}
            title={modelNameOf(entry.assetId)}
            hint={entry.assetId}
            tip={TIP_LEFT}
            actions={
              // Beside the field: an inline `NumberField` has no end column to draw `actions` in.
              <>
                <NumberField
                  label={t('world.assetWeight')}
                  hint={tipOf(t('world.assetWeightHint'), weighed)}
                  disabled={weighed !== undefined}
                  value={entry.weight}
                  min={0}
                  max={100}
                  step={0.1}
                  layout="inline"
                  onChange={weight =>
                    write(
                      scatter.assets.map((asset, at) =>
                        at === index ? { ...asset, weight } : asset,
                      ),
                    )
                  }
                />
                <ToolButton
                  icon={mdiClose}
                  label={t('world.removeAsset')}
                  description={[held, t('world.removeAssetHint')].filter(Boolean).join(' ')}
                  tooltip={TIP_LEFT}
                  disabled={held !== undefined}
                  onClick={() =>
                    write(scatter.assets.filter(asset => asset.assetId !== entry.assetId))
                  }
                />
              </>
            }
          />
        ))}
        <AssetDropTarget
          accepts={['model']}
          filesAreInternal
          exclusive
          onDrop={asset => {
            // The target has no greyed look: a drop on a locked layer is refused here, said why.
            if (held) {
              writeLog('warning', 'terrain', held)
              return
            }
            // A model the editor can draw is a compiled one: its folder's manifest.
            if (!isCompiledManifest(asset.id)) {
              writeLog('warning', 'terrain', t('world.dropAssetRefused'))
              return
            }
            write([
              ...scatter.assets.filter(entry => entry.assetId !== asset.id),
              { assetId: asset.id, weight: 1 },
            ])
          }}
          className="text-muted text-tiny min-w-0 rounded"
        >
          {t('world.dropAsset')}
        </AssetDropTarget>
      </div>
    </PropertyLine>
  )
}
