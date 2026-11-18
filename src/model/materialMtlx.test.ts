import { describe, expect, it } from 'vitest'
import { readMaterialX } from '@shared/domain/materialXFile'
import {
  MaterialProperties,
  newFunction,
  newInstance,
  newMaterial,
  type MaterialFile,
} from './materialAsset'
import { linkFrom, pathFrom } from '@/vfs/types'
import { followMaterialText, materialText, MTLX_EDITOR_KEY, readMaterialText } from './materialMtlx'

describe('a material file in MaterialX', () => {
  it('writes the standard part ADS writes and reads the editor’s state back whole', () => {
    const material = {
      ...newMaterial({
        kind: 'physical',
        color: '#ff8000',
        roughness: 0.3,
        metalness: 1,
        map: 'Images/rock.png',
        normalMap: 'Images/rock_n.png',
        emissive: '#000000',
      }),
      properties: MaterialProperties.parse({
        blendMode: 'masked',
        twoSided: true,
        opacityMaskClipValue: 0.5,
      }),
    }
    const text = materialText(material, 'Materials/Rock.mtlx')
    expect(text).toContain('<materialx version="1.39"')
    expect(text).toContain('<standard_surface')
    expect(text).toContain('value="../Images/rock.png"')
    const document = readMaterialX(text)
    expect(document.images.map(image => image.input).sort()).toEqual(['base_color', 'normal'])
    expect(document.extra).toBeUndefined()
    const back = readMaterialText(text, 'Materials/Rock.mtlx')
    expect(back.asset).toEqual(material)
    expect(back.extra).toEqual([])
  })

  it('carries an instance: its parent and overrides in the studio attribute', () => {
    const instance = { ...newInstance('Materials/Rock.mtlx'), overrides: { Tint: [1, 0, 0, 1] } }
    const back = readMaterialText(
      materialText(instance, 'Materials/Red.mtlx'),
      'Materials/Red.mtlx',
    )
    expect(back.asset).toEqual(instance)
  })

  it('carries a material part whole, its standard part empty', () => {
    const fn = { ...newFunction(), description: 'A tint' }
    const text = materialText(fn, 'Functions/Tint.mtlx')
    expect(readMaterialText(text, 'Functions/Tint.mtlx').asset).toEqual(fn)
    expect(text).not.toContain('<input name="base_color"')
  })

  it('opens a material ADS wrote on its colour, roughness, metal and maps', () => {
    const ads = `<?xml version="1.0"?>
<materialx version="1.39" colorspace="lin_rec709" aidesktopstudiostate="{&quot;material&quot;:{&quot;color&quot;:&quot;#336699&quot;,&quot;roughness&quot;:0.8,&quot;metalness&quot;:0.2}}">
  <nodegraph name="NG_aidesktopstudio">
    <tiledimage name="image_base_color" type="color3">
      <input name="file" type="filename" value="../Images/wall.png" colorspace="srgb_texture" />
      <input name="uvtiling" type="vector2" value="1, 1" />
      <input name="uvoffset" type="vector2" value="0, 0" />
    </tiledimage>
    <output name="out_base_color" type="color3" nodename="image_base_color" />
  </nodegraph>
  <standard_surface name="SR_aidesktopstudio" type="surfaceshader">
    <input name="base_color" type="color3" nodegraph="NG_aidesktopstudio" output="out_base_color" />
  </standard_surface>
  <surfacematerial name="aidesktopstudio_material" type="material">
    <input name="surfaceshader" type="surfaceshader" nodename="SR_aidesktopstudio" />
  </surfacematerial>
</materialx>
`
    const { asset, extra } = readMaterialText(ads, 'Materials/Wall.mtlx')
    expect(extra).toEqual([])
    expect(asset).toMatchObject({
      type: 'material',
      surface: { color: '#336699', roughness: 0.8, metalness: 0.2, map: 'Images/wall.png' },
    })
  })

  it('says what a file from elsewhere holds beyond what the editor writes back', () => {
    const foreign = materialText(newMaterial(), 'Materials/A.mtlx')
      .replace(` ${'aidesktopstudiostate'}="`, ' data-x="')
      .replace(
        '<standard_surface name="SR_aidesktopstudio" type="surfaceshader">',
        '<standard_surface name="SR_aidesktopstudio" type="surfaceshader">\n    <input name="coat" type="float" value="1" />',
      )
    const { extra } = readMaterialText(foreign, 'Materials/A.mtlx')
    expect(extra).toContain('input:coat')
    expect(MTLX_EDITOR_KEY).toBe('trillion3d')
  })

  it('names a picture from the material’s own folder, as ADS does', () => {
    expect(linkFrom('Materials', 'Images/rock.png')).toBe('../Images/rock.png')
    expect(linkFrom('Materials/Rocks', 'Materials/rock.png')).toBe('../rock.png')
    expect(linkFrom('', 'Images/rock.png')).toBe('Images/rock.png')
    expect(pathFrom('Materials', '../Images/rock.png')).toBe('Images/rock.png')
    expect(pathFrom('', '../../escape.png')).toBeNull()
  })
})

describe('a material file saved before the engine’s names', () => {
  // Its state was parsed raw: its domain and its shading model, words its schema no longer lists,
  // refused the whole file, and a move carried it byte for byte, its pictures' links unfollowed.
  const path = 'Materials/Water.mtlx'
  const material: MaterialFile = {
    ...newMaterial(),
    domain: 'lightPattern',
    properties: MaterialProperties.parse({ shadingModel: 'thinWater' }),
  }
  const saved = materialText(material, path)
    .replace('lightPattern', 'lightFunction')
    .replace('thinWater', 'singleLayerWater')

  it('opens under the words they took', () => {
    expect(saved).toContain('singleLayerWater')
    const { asset } = readMaterialText(saved, path)
    expect(asset).toMatchObject({
      domain: 'lightPattern',
      properties: { shadingModel: 'thinWater' },
    })
  })

  it('follows a move, its state under the words they took', () => {
    const moved = followMaterialText(saved, 'Water/Water.mtlx', held => held)
    expect(moved).not.toBeNull()
    expect(readMaterialText(moved ?? '', 'Water/Water.mtlx').asset).toMatchObject({
      domain: 'lightPattern',
    })
  })
})
