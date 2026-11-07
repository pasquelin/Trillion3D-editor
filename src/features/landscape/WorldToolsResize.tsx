import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { ReliefLayer } from '@/model/world'
import { QuietButton } from './QuietButton'
import { editorTerrainFiles } from './terrainProject'
import type { TerrainEdges } from './terrainResize'
import { ComponentGridFields } from './WorldToolsComponentGrid'

const EDGES: readonly (keyof TerrainEdges)[] = ['minusX', 'plusX', 'minusZ', 'plusZ']

const NO_EDGES: TerrainEdges = { minusX: 0, plusX: 0, minusZ: 0, plusZ: 0 }

const RESAMPLE_GRID = { grain: 'world.resampleGrain', x: 'world.resampleX', z: 'world.resampleZ' }

/**
 * The Components tool, on the armed terrain: components added or removed along each side
 * (`terrain.grow`), and Change component size, which resamples (`terrain.resample`).
 */
export function WorldToolsResize({ terrain }: { terrain: ReliefLayer }) {
  const { t } = useTranslation()
  const samples = editorTerrainFiles.heightmap(terrain.heightmap.assetId)
  const held = {
    x: samples ? (samples.width - 1) / terrain.grain : 1,
    z: samples ? (samples.height - 1) / terrain.grain : 1,
  }
  const [edges, setEdges] = useState(NO_EDGES)
  const [grain, setGrain] = useState(terrain.grain)
  const [count, setCount] = useState(held)
  const locked = terrain.locked.sculpt || terrain.locked.placement
  const moved = EDGES.some(edge => edges[edge] !== 0)

  return (
    <>
      <PropertySection title={t('world.growTerrain')} scId="world.growTerrain">
        {EDGES.map(edge => (
          <NumberField
            key={edge}
            label={t(`world.grow_${edge}`)}
            hint={HINT_LEFT(t('world.growEdgeHint'))}
            value={edges[edge]}
            step={1}
            onChange={value => setEdges({ ...edges, [edge]: Math.round(value) })}
            onReset={edges[edge] === 0 ? undefined : () => setEdges({ ...edges, [edge]: 0 })}
            scId={`world.grow_${edge}`}
          />
        ))}
        <div className="flex justify-end">
          <QuietButton
            variant="primary"
            hint={t('world.growHint')}
            why={locked ? t('world.resizeLocked') : moved ? null : t('world.growNone')}
            onClick={() => {
              act('terrain.grow', { id: terrain.id, ...edges })
              setEdges(NO_EDGES)
            }}
          >
            {t('world.grow')}
          </QuietButton>
        </div>
      </PropertySection>
      <PropertySection title={t('world.resampleTerrain')} scId="world.resampleTerrain">
        <ComponentGridFields
          grain={grain}
          count={count}
          rest={held}
          scId={RESAMPLE_GRID}
          onGrain={setGrain}
          onCount={setCount}
        />
        <div className="flex justify-end">
          <QuietButton
            variant="primary"
            hint={t('world.resampleHint')}
            why={terrain.locked.sculpt ? t('world.resizeLocked') : null}
            onClick={() => act('terrain.resample', { id: terrain.id, grain, components: count })}
          >
            {t('world.resample')}
          </QuietButton>
        </div>
      </PropertySection>
    </>
  )
}
