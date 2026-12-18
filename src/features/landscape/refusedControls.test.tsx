// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, renderHook, screen } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import type { ReliefLayer, ScatterLayer, WorldLayer } from '@/model/world'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import { useLandscapeStore, type ArmedWorld } from './landscapeStore'
import { useLandscapeAddRows, useLandscapeRemoveRows } from './LandscapeMenus'
import { useRegionStore } from './region'
import { useSculptSettings } from './sculptSettings'
import { WorldToolsGroundMaterials } from './WorldToolsGroundMaterials'
import { RegionFields } from './WorldToolsRegion'
import { WorldToolsScatterActions } from './WorldToolsScatterActions'
import { SculptToolFields } from './WorldToolsSculpt'

const relief = (patch: Partial<ReliefLayer> = {}) =>
  ({
    kind: 'relief',
    id: 't1',
    name: 'T',
    enabled: true,
    locked: { sculpt: false },
    origin: { x: 0, z: 0 },
    size: { x: 10, y: 1, z: 10 },
    edits: [],
    groundMaterials: [],
    groundWeights: null,
    ...patch,
  }) as unknown as ReliefLayer // the fields these panels read

const scatter = {
  kind: 'scatter',
  id: 's1',
  locked: false,
  origin: { x: 0, z: 0 },
  size: { x: 10, y: 1, z: 10 },
  mask: null,
} as unknown as ScatterLayer // as above

function open(layers: WorldLayer[]) {
  const level = emptyLevel('Scène')
  useLevelStore.setState({ level: { ...level, world: { ...level.world, layers } } as typeof level }) // the shape of `world` is the level's
}

const why = (control: Element | null) =>
  control?.closest('[aria-disabled="true"]')?.getAttribute('data-tooltip-content')

const field = (name: string) => document.querySelector(`[data-sc$="${name}"]`)

/** A greyed row's tooltip: what to do first, then what the row does (`tipOf`). */
const waitsThen = (reason: string, hint: string) => `${i18n.t(reason)} ${i18n.t(hint)}`

beforeEach(() => {
  useLandscapeStore.setState({ armedWorld: null })
  useRegionStore.setState({ region: null })
  useProjectStore.setState({ project: null })
})

describe('the region’s switches', () => {
  it('« Suivre la région » waits on a painted region', () => {
    render(<RegionFields />)
    expect(why(field('world.useRegion'))).toBe(
      waitsThen('world.regionEmpty', 'world.useRegionHint'),
    )
  })

  it('« Masque négatif » waits on the region too, then on « Suivre la région »', () => {
    render(<RegionFields />)
    expect(why(field('world.negativeRegion'))).toBe(
      waitsThen('world.regionEmpty', 'world.negativeRegionHint'),
    )
  })

  it('« Masque négatif » then waits on following it', () => {
    useRegionStore.setState({ region: { weights: new Float32Array([1]) } as never }) // what `regionHolds` reads
    useSculptSettings.setState({ useRegion: false })
    render(<RegionFields />)
    expect(why(field('world.useRegion'))).toBeUndefined()
    expect(why(field('world.negativeRegion'))).toBe(
      waitsThen('world.needFollowRegion', 'world.negativeRegionHint'),
    )
  })
})

describe('a paint layer', () => {
  it('its normal waits on the albedo, which alone makes the layer', () => {
    open([relief()])
    render(<WorldToolsGroundMaterials terrain={relief()} />)
    // What to do first, then what the field is for (rule 9).
    expect(why(field('world.groundNormal'))).toMatch(
      /^Choisissez d’abord une albédo : elle crée la couche\. La texture de relief fin/,
    )
    expect(why(field('world.groundAlbedo'))).toBeUndefined()
  })
})

describe('a scatter’s mask from the ground', () => {
  it('waits on a painted terrain under it', () => {
    open([relief(), scatter])
    render(<WorldToolsScatterActions scatter={scatter} />)
    expect(screen.getByRole('button', { name: 'Générer automatiquement' })).toHaveAttribute(
      'data-tooltip-content',
      'Peignez d’abord le sol du terrain sous cette dispersion.',
    )
    expect(why(field('world.scatterGroundMaterial'))).toBe(
      waitsThen('world.needGroundUnder', 'world.scatterGroundMaterialHint'),
    )
  })

  it('acts once the ground under it is painted', () => {
    const painted = relief({ groundWeights: { assetId: 'a' } } as Partial<ReliefLayer>) // the field read
    open([painted, scatter])
    render(<WorldToolsScatterActions scatter={scatter} />)
    expect(screen.getByRole('button', { name: 'Générer automatiquement' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })
})

describe('the Add and Remove menus', () => {
  const tipOf = (rows: readonly { key: string; tip: Record<string, string> }[], key: string) =>
    rows.find(row => row.key === key)?.tip['data-tooltip-content']

  it('say what to select first, not what the row does', () => {
    open([])
    const added = renderHook(() => useLandscapeAddRows()).result.current
    expect(tipOf(added, 'edit')).toBe('Sélectionnez d’abord un terrain.')
    expect(tipOf(added, 'paint')).toBe('Sélectionnez d’abord un terrain.')
    const removed = renderHook(() => useLandscapeRemoveRows()).result.current
    expect(tipOf(removed, 'edit')).toBe('Sélectionnez d’abord une retouche.')
    expect(tipOf(removed, 'paint')).toBe('Sélectionnez d’abord un terrain.')
    expect(tipOf(removed, 'layer')).toBe('Sélectionnez d’abord un calque.')
  })

  it('a first paint layer is made by its albedo', () => {
    open([relief()])
    useLandscapeStore.setState({ armedWorld: { kind: 'relief', id: 't1', editId: null } })
    const added = renderHook(() => useLandscapeAddRows()).result.current
    expect(tipOf(added, 'paint')).toBe(
      'Choisissez d’abord une albédo : elle crée la première couche.',
    )
    const removed = renderHook(() => useLandscapeRemoveRows()).result.current
    expect(tipOf(removed, 'paint')).toBe('Sélectionnez d’abord une couche de peinture.')
  })
})

describe('a layer’s hardness', () => {
  const painted = relief({
    groundWeights: { assetId: 'a' },
    groundMaterials: [{ channel: 'r', albedo: { assetId: 'a.png' }, normal: null }],
  } as Partial<ReliefLayer>) // the fields read
  const armed = {
    kind: 'relief',
    id: 't1',
    editId: null,
    materialChannel: 'r',
  } satisfies ArmedWorld

  it('waits on « Selon la dureté », which alone has Erosion read it', () => {
    open([painted])
    useLandscapeStore.setState({ armedWorld: armed })
    useSculptSettings.setState({ erosionUseLayerHardness: false })
    render(<WorldToolsGroundMaterials terrain={painted} />)
    expect(why(field('world.layerHardness'))).toBe(
      waitsThen('world.needErosionHardness', 'world.layerHardnessHint'),
    )
  })

  it('its physics waits on a physical material, which alone has the physics read it', () => {
    open([painted])
    useLandscapeStore.setState({ armedWorld: armed })
    render(<WorldToolsGroundMaterials terrain={painted} />)
    expect(why(field('world.layerFriction'))).toBe(
      waitsThen('world.needPhysicalMaterial', 'world.layerFrictionHint'),
    )
  })

  // How bodies slide and bounce on it is the simulation's alone; its name, a script reads too.
  it('draws no friction nor bounce while the project switches the physics off, its name kept', () => {
    open([painted])
    useLandscapeStore.setState({ armedWorld: armed })
    useProjectStore.setState({ project: projectOfModules({ physics: false }) })
    render(<WorldToolsGroundMaterials terrain={painted} />)
    expect(field('world.layerFriction')).toBeNull()
    expect(field('world.layerRestitution')).toBeNull()
    expect(field('world.layerRubber')).toBeNull()
    expect(field('world.layerPrint')).toBeNull()
    expect(field('world.layerPhysicalMaterial')).not.toBeNull()
  })

  // What a tyre leaves on it is the tyre marks' too: none drawn while they are off.
  it('draws no rubber nor print while the project switches the tyre marks off', () => {
    open([painted])
    useLandscapeStore.setState({ armedWorld: armed })
    useProjectStore.setState({ project: projectOfModules({ marks: false }) })
    render(<WorldToolsGroundMaterials terrain={painted} />)
    expect(field('world.layerRubber')).toBeNull()
    expect(field('world.layerPrint')).toBeNull()
    expect(field('world.layerFriction')).not.toBeNull()
  })

  it('draws a mask with its switch alone: none of a drawn layer’s rows', () => {
    const level = emptyLevel('Scène')
    useLevelStore.setState({
      level: {
        ...level,
        world: { ...level.world, layers: [painted] },
        landscape: {
          splines: [],
          splineEdits: [],
          layerInfos: [
            {
              terrainId: 't1',
              channel: 'r',
              physicalMaterial: 'Grass',
              hardness: 0,
              minimumWeight: 0,
              mask: true,
              blend: 'weight',
              friction: 0.7,
              restitution: 0,
              rubber: 1,
              print: 0,
            },
          ],
        },
      } as typeof level, // the shape of `world` is the level's
    })
    useLandscapeStore.setState({ armedWorld: armed })
    render(<WorldToolsGroundMaterials terrain={painted} />)
    expect(field('world.layerMask')).not.toBeNull()
    for (const row of [
      'world.layerPhysicalMaterial',
      'world.layerHardness',
      'world.layerMinimumWeight',
      'world.layerBlend',
      'world.layerFriction',
    ])
      expect(field(row)).toBeNull()
  })

  it('acts once it is ticked', () => {
    open([painted])
    useLandscapeStore.setState({ armedWorld: armed })
    useSculptSettings.setState({ erosionUseLayerHardness: true })
    render(<WorldToolsGroundMaterials terrain={painted} />)
    expect(why(field('world.layerHardness'))).toBeUndefined()
  })
})

describe('the Erosion tool’s switch', () => {
  it('waits on painted ground', () => {
    open([relief()])
    useLandscapeStore.setState({ armedWorld: { kind: 'relief', id: 't1', editId: null } })
    render(<SculptToolFields tool="erosion" />)
    expect(why(field('world.erosionUseLayerHardness'))).toBe(
      waitsThen('world.needGroundPaint', 'world.erosionUseLayerHardnessHint'),
    )
  })
})
