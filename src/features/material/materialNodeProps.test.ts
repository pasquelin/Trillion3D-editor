import { describe, expect, it } from 'vitest'
import type { GraphNodeDoc } from '@/model/materialAsset'
import { nodePropChoices, nodePropMeans, nodePropTrack, nodePropWaitsOn } from './materialNodeProps'

const node = (
  kind: string,
  props: GraphNodeDoc['props'] = {},
  inputs: string[] = [],
): GraphNodeDoc => ({
  id: 'n',
  kind,
  x: 0,
  y: 0,
  props,
  inputs: Object.fromEntries(inputs.map(input => [input, { node: 'other', output: 0 }])),
})

/** Whether a property changes the result as the node stands. */
const nodePropActs = (one: GraphNodeDoc, prop: string) =>
  nodePropMeans(one, prop) && nodePropWaitsOn(one, prop) === undefined

describe('a material node’s properties that wait on something, greyed', () => {
  it('say what frees them: a wire to pull, a switch to turn on, a mode to change', () => {
    expect(nodePropWaitsOn(node('add', {}, ['a']), 'constA')).toEqual({ say: 'wired' })
    expect(nodePropWaitsOn(node('time', { overridePeriod: false }), 'period')).toEqual({
      turn: 'on',
      names: [{ key: 'material.props.overridePeriod' }],
    })
    expect(nodePropWaitsOn(node('textureSample', { mipMode: 'none' }), 'constMip')).toEqual({
      turn: 'change',
      names: [{ key: 'material.props.mipMode' }],
    })
    expect(nodePropWaitsOn(node('noise', { noiseFunction: 'gradient' }), 'repeatSize')).toEqual({
      turn: 'on',
      names: [{ key: 'material.props.tiling' }],
    })
    expect(nodePropWaitsOn(node('vectorNoise'), 'tileSize')).toEqual({
      turn: 'on',
      names: [{ key: 'material.props.tiling' }],
    })
    expect(nodePropWaitsOn(node('vectorNoise', { tiling: true }), 'tileSize')).toBeUndefined()
    expect(nodePropWaitsOn(node('noise'), 'relativeToCamera')).toEqual({ say: 'wirePosition' })
  })

  it('stay out where the mode the node chose leaves them no meaning', () => {
    expect(nodePropMeans(node('clamp', { mode: 'min' }), 'constMax')).toBe(false)
    expect(nodePropMeans(node('clamp', { mode: 'max' }), 'constMin')).toBe(false)
    expect(nodePropMeans(node('noise', { noiseFunction: 'simplex' }), 'quality')).toBe(false)
    expect(nodePropMeans(node('noise', { noiseFunction: 'simplex' }), 'tiling')).toBe(false)
    expect(nodePropMeans(node('noise', { noiseFunction: 'simplex' }), 'repeatSize')).toBe(false)
    expect(nodePropMeans(node('add', {}, ['a']), 'constA')).toBe(true)
  })
})

describe('a material node’s properties, each shown only while it changes the result', () => {
  it('stand in for an input only while nothing is wired to it', () => {
    expect(nodePropActs(node('add'), 'constA')).toBe(true)
    expect(nodePropActs(node('add', {}, ['a']), 'constA')).toBe(false)
    expect(nodePropActs(node('add', {}, ['a']), 'constB')).toBe(true)
    expect(nodePropActs(node('power', {}, ['exponent']), 'constExponent')).toBe(false)
    expect(nodePropActs(node('lerp', {}, ['alpha']), 'constAlpha')).toBe(false)
    expect(nodePropActs(node('fresnel', {}, ['baseReflectFraction']), 'constBaseReflectFraction'))
      // The input the property is named after, spelled with its own case.
      .toBe(false)
    expect(nodePropActs(node('noise', {}, ['filterWidth']), 'constFilterWidth')).toBe(false)
  })

  it('read a UV set only while no coordinate is wired, under either name', () => {
    expect(nodePropActs(node('textureSample'), 'constCoordinate')).toBe(true)
    expect(nodePropActs(node('textureSample', {}, ['uv']), 'constCoordinate')).toBe(false)
    expect(nodePropActs(node('panner', {}, ['coordinate']), 'constCoordinate')).toBe(false)
  })

  it('name a level or a bias only in the modes that read one', () => {
    expect(nodePropActs(node('textureSample', { mipMode: 'none' }), 'constMip')).toBe(false)
    expect(nodePropActs(node('textureSample', { mipMode: 'level' }), 'constMip')).toBe(true)
    expect(nodePropActs(node('textureSample', { mipMode: 'bias' }), 'constMip')).toBe(true)
    expect(nodePropActs(node('textureSample', { mipMode: 'bias' }, ['mip']), 'constMip')).toBe(
      false,
    )
  })

  it('clamp by the bound the mode keeps', () => {
    expect(nodePropActs(node('clamp', { mode: 'clamp' }), 'constMin')).toBe(true)
    expect(nodePropActs(node('clamp', { mode: 'clamp' }), 'constMax')).toBe(true)
    expect(nodePropActs(node('clamp', { mode: 'min' }), 'constMax')).toBe(false)
    expect(nodePropActs(node('clamp', { mode: 'max' }), 'constMin')).toBe(false)
  })

  it('give a period only to a time that repeats', () => {
    expect(nodePropActs(node('time', { overridePeriod: false }), 'period')).toBe(false)
    expect(nodePropActs(node('time', { overridePeriod: true }), 'period')).toBe(true)
    // A wave's period has no switch of its own.
    expect(nodePropActs(node('sine', { period: 1 }), 'period')).toBe(true)
  })

  it('search cells only in a Voronoi noise', () => {
    expect(nodePropActs(node('noise', { noiseFunction: 'simplex' }), 'quality')).toBe(false)
    expect(nodePropActs(node('noise', { noiseFunction: 'voronoi' }), 'quality')).toBe(true)
  })

  it('repeat only the noises that can, and only once asked', () => {
    const noise = (noiseFunction: string, tiling: boolean) =>
      node('noise', { noiseFunction, tiling })
    expect(nodePropActs(noise('simplex', true), 'tiling')).toBe(false)
    expect(nodePropActs(noise('fastGradient', true), 'tiling')).toBe(false)
    expect(nodePropActs(noise('gradient', false), 'tiling')).toBe(true)
    expect(nodePropActs(noise('gradient', false), 'repeatSize')).toBe(false)
    expect(nodePropActs(noise('gradient', true), 'repeatSize')).toBe(true)
    expect(nodePropActs(noise('simplex', true), 'repeatSize')).toBe(false)
  })

  it('measure a wired position from the camera, and only a wired one', () => {
    expect(nodePropActs(node('noise'), 'relativeToCamera')).toBe(false)
    expect(nodePropActs(node('noise', {}, ['position']), 'relativeToCamera')).toBe(true)
  })

  it('keep every other property', () => {
    expect(nodePropActs(node('noise'), 'scale')).toBe(true)
    expect(nodePropActs(node('scalarParameter'), 'name')).toBe(true)
  })
})

describe('a material node’s properties, by the control their values want', () => {
  it('offer the modes each node reads', () => {
    expect(nodePropChoices(node('textureSample'), 'mipMode')).toEqual(['none', 'level', 'bias'])
    expect(nodePropChoices(node('sparseVolumeTextureSample'), 'mipMode')).toEqual([
      'none',
      'level',
      'bias',
      'derivative',
    ])
    expect(nodePropChoices(node('sparseVolumeTextureSample'), 'address')).toEqual([
      'clamp',
      'wrap',
      'mirror',
    ])
    expect(nodePropChoices(node('clamp'), 'mode')).toEqual(['clamp', 'min', 'max'])
    expect(nodePropChoices(node('add'), 'constA')).toBeNull()
  })

  it('slide where the engine bounds them', () => {
    expect(nodePropTrack('levels')).toEqual({ min: 1, max: 10, step: 1 })
    expect(nodePropTrack('quality')).toEqual({ min: 1, max: 4, step: 1 })
    expect(nodePropTrack('attributes')).toEqual({ min: 0, max: 1, step: 1 })
    expect(nodePropTrack('scale')).toBeUndefined()
  })
})
