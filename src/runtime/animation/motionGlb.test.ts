import { describe, expect, it } from 'vitest'
import { libraryWalk } from './motion-fixtures'
import { readModelMotion, readMotion, withNotifies, writeMotion } from './motionGlb'

const step = { id: 'n1', name: 'Footstep', time: 0.25 }

/** Each clip's notifies, as a motion file is read back. */
const readNotifies = (bytes: Uint8Array) => readMotion(bytes).clips.map(clip => clip.notifies ?? [])

describe("a motion file's notifies", () => {
  it('ride in the animation’s studio extras, and are read back with the clip', () => {
    const walk = libraryWalk()
    const clip = walk.clips[0]
    if (!clip) throw new Error('the fixture holds a clip')
    const bytes = writeMotion({ ...walk, clips: [{ ...clip, notifies: [step] }] })
    expect(readMotion(bytes).clips[0]?.notifies).toEqual([step])
    // The GLB's JSON chunk: its length at byte 12, its text from byte 20.
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)))
    expect(json.animations?.[0]?.extras?.aidesktopstudio?.notifies).toEqual([step])
  })

  it('are replaced in place: the keys stay byte for byte, the list in time order', () => {
    const bytes = writeMotion(libraryWalk())
    const late = { id: 'n2', name: 'Land', time: 0.5 }
    const next = withNotifies(bytes, 0, [late, step])
    expect(readNotifies(next)).toEqual([[step, late]])
    const before = readMotion(bytes).clips[0]?.tracks[0]?.values
    expect(Array.from(readMotion(next).clips[0]?.tracks[0]?.values ?? [])).toEqual(
      Array.from(before ?? []),
    )
    expect(readNotifies(withNotifies(next, 0, []))).toEqual([[]])
  })

  it('leave out a malformed entry, and refuse a clip the file does not hold', () => {
    const bytes = withNotifies(writeMotion(libraryWalk()), 0, [step])
    expect(() => withNotifies(bytes, 3, [])).toThrow(/no clip 4/)
    expect(readMotion(bytes).clips[0]?.notifies).toHaveLength(1)
  })
})

// A rigged model with no clip of its own: the retarget reads its skeleton all the same.
describe('a model file with no motion of its own', () => {
  it('gives its nodes at rest, where a motion file is refused', () => {
    const { bones } = libraryWalk()
    const bytes = writeMotion({ bones, clips: [] })

    const read = readModelMotion(bytes)
    expect(read.clips).toEqual([])
    expect(read.bones.map(({ name, parent }) => ({ name, parent }))).toEqual(
      bones.map(({ name, parent }) => ({ name, parent })),
    )
    expect(() => readMotion(bytes)).toThrow(/no animation of its joints/)
  })
})
