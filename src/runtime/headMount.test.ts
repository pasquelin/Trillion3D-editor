import { describe, expect, it } from 'vitest'
import type { Object3D } from 'trillion3d'
import type { Vec3 } from '@/model/level'
import { testEngine } from '@/testing/engine-fixtures'
import { createHeadMount } from './headMount'

/** A node named `name` holding `children`, as a model's tree hangs its bones. */
function node(name: string, ...children: Object3D[]): Object3D {
  const made = testEngine.object.group()
  made.name = name
  for (const child of children) made.add(child)
  return made
}

const close = (actual: Vec3, expected: Vec3) =>
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 5))

/** A body under its actor's group, as `scene.load` hangs it: hips 1 m up, the head 0.6 m above. */
function body() {
  const head = node('Head')
  head.position.set(0, 0.3, 0)
  const neck = node('Neck', head)
  neck.position.set(0, 0.3, 0)
  const hips = node('Hips', node('Spine', neck))
  hips.position.set(0, 1, 0)
  const model = Object.assign(node('Model', hips), { animations: [] })
  const group = node('Group')
  return { group, model, hips, neck }
}

describe('the head a seated camera hangs from', () => {
  const ahead: Vec3 = [0, 1.6, -0.3]

  it('leaves the point where it is until a body has loaded, and while its head rests', () => {
    const { group, model } = body()
    const mount = createHeadMount(testEngine, [group])
    expect(mount(ahead)).toEqual(ahead)
    group.add(model)
    close(mount(ahead), ahead)
  })

  it('carries the point as far as the animation lifts and leans the head', () => {
    const { group, model, hips } = body()
    group.add(model)
    group.position.set(5, 0, -3)
    const mount = createHeadMount(testEngine, [group])
    // A model of its own tree rests as it stood when first read; a compiled one, as its file says.
    const seat: Vec3 = [5, 1.6, -3.3]
    mount(seat)
    // A jump's clip lifts the hips 20 cm and leans them 10 cm forward.
    hips.position.set(0, 1.2, -0.1)
    close(mount(seat), [5, 1.8, -3.4])
  })

  it('swings the point with the head when the animation nods it, so the face never comes over it', () => {
    const { group, model, neck } = body()
    group.add(model)
    const mount = createHeadMount(testEngine, [group])
    mount(ahead)
    // The neck, 1.3 m up, nods the head a quarter turn forward: the head comes down before it.
    neck.rotation.set(-Math.PI / 2, 0, 0)
    close(mount(ahead), [0, 1.0, -0.3])
  })

  it('leaves the point where it is for a body whose skeleton names no head', () => {
    const group = node('Group', Object.assign(node('Model', node('Root')), { animations: [] }))
    expect(createHeadMount(testEngine, [group])(ahead)).toEqual(ahead)
  })

  it('waits, frame after frame, for a body still loading: its head carries the point once it lands', () => {
    const headless = node('Group', Object.assign(node('Model', node('Root')), { animations: [] }))
    const { group, model, hips } = body()
    const mount = createHeadMount(testEngine, [headless, group])
    expect(mount(ahead)).toEqual(ahead)
    expect(mount(ahead)).toEqual(ahead)
    group.add(model)
    mount(ahead)
    hips.position.set(0, 1.2, 0)
    close(mount(ahead), [0, 1.8, -0.3])
  })
})
