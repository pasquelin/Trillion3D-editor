import type { SceneMaterial } from 'trillion3d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { materialEdits, useMaterialEdits } from './materialEdits'
import { profileEdits, pushCharacterStep, useProfileEdits } from './profileEdits'

const MODEL = 'Models/Crate/native/full/manifest.json'
const wood: SceneMaterial & { inSource: boolean } = {
  inSource: true,
  id: '0',
  name: 'Wood',
  baseColor: [1, 1, 1],
  opacity: 1,
  metalness: 0,
  roughness: 1,
  emissive: [0, 0, 0],
  alphaMode: 'opaque',
  alphaCutoff: 0.5,
  tiling: [1, 1],
  side: 'front',
}
const now = () => useMaterialEdits.getState().entries[MODEL]?.['0']?.now
const held = () => useMaterialEdits.getState().entries[MODEL] ?? {}

describe('the materials a tab changed', () => {
  const paint = vi.fn()

  beforeEach(() => {
    useMaterialEdits.setState({ entries: {} })
    useProfileEdits.setState({ entries: {} })
    paint.mockReset()
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(MODEL, [wood], paint)
  })

  it('paint its world at once, and are unsaved', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    expect(paint).toHaveBeenCalledWith('0', { roughness: 0.2 })
    expect(now()?.roughness).toBe(0.2)
    expect(materialEdits.isDirty(MODEL)).toBe(true)
    expect(materialEdits.changes(MODEL)).toEqual(new Map([['Wood', { roughness: 0.2 }]]))
  })

  it('are undone with the tab, its world and its mark following', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    profileEdits.undo(MODEL)

    expect(now()?.roughness).toBe(1)
    expect(paint).toHaveBeenLastCalledWith('0', { roughness: 1 })
    expect(materialEdits.isDirty(MODEL)).toBe(false)
  })

  it('stay unsaved when undone past a save: the file holds what was undone', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    materialEdits.markSaved(MODEL, held())
    expect(materialEdits.isDirty(MODEL)).toBe(false)

    profileEdits.undo(MODEL)

    expect(materialEdits.isDirty(MODEL)).toBe(true)
    expect(materialEdits.changes(MODEL)).toEqual(new Map([['Wood', { roughness: 1 }]]))
  })

  it('come back on the next world of a tab reopened with them unsaved', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    materialEdits.letGoOfWorld(MODEL)
    const next = vi.fn()

    materialEdits.seed(MODEL, [wood], next)

    expect(next).toHaveBeenCalledWith('0', { roughness: 0.2 })
    expect(now()?.roughness).toBe(0.2)
  })

  it('are read afresh from the next world when nothing is unsaved', () => {
    materialEdits.letGoOfWorld(MODEL)

    materialEdits.seed(MODEL, [{ ...wood, roughness: 0.6 }], vi.fn())

    expect(now()?.roughness).toBe(0.6)
  })

  it('are dropped by forget, the world back on the file', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    materialEdits.forget(MODEL)

    expect(paint).toHaveBeenLastCalledWith('0', { roughness: 1 })
    expect(materialEdits.isDirty(MODEL)).toBe(false)
  })

  it('stay unsaved when made while a save was writing', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    const written = held()
    materialEdits.change(MODEL, '0', { metalness: 0.9 })

    materialEdits.markSaved(MODEL, written)

    expect(materialEdits.changes(MODEL)).toEqual(new Map([['Wood', { metalness: 0.9 }]]))
  })

  it('are not lost to a world gone, which lists nothing', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    materialEdits.seed(MODEL, [], vi.fn())

    expect(now()?.roughness).toBe(0.2)
    expect(materialEdits.isDirty(MODEL)).toBe(true)
  })

  it('complete a world that first listed part of its table', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    materialEdits.seed(MODEL, [wood, { ...wood, id: '1', name: 'Steel' }], paint)

    expect(now()?.roughness).toBe(0.2)
    expect(materialEdits.idOf(MODEL, 'Steel')).toBe('1')
  })

  it('follow their material by its name when the source moved it in the table', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    materialEdits.letGoOfWorld(MODEL)
    const next = vi.fn()

    materialEdits.seed(
      MODEL,
      [
        { ...wood, id: '0', name: 'Steel' },
        { ...wood, id: '1' },
      ],
      next,
    )

    expect(next).toHaveBeenCalledWith('1', { roughness: 0.2 })
    expect(materialEdits.changes(MODEL)).toEqual(new Map([['Wood', { roughness: 0.2 }]]))
  })

  it('find a material by its id before its name', () => {
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(
      MODEL,
      [
        { ...wood, id: '0', name: '1' },
        { ...wood, id: '1', name: '0' },
      ],
      paint,
    )

    expect(materialEdits.idOf(MODEL, '1')).toBe('1')
  })

  it('paint a refused transparency apart, what is live still shown', () => {
    paint.mockImplementation((_id: string, patch: { alphaMode?: string }) => {
      if (patch.alphaMode) throw new Error('MATERIAL_CLASS_CHANGE')
    })

    materialEdits.change(MODEL, '0', { roughness: 0.2, alphaMode: 'blend' })

    expect(paint).toHaveBeenCalledWith('0', { roughness: 0.2 })
  })

  it('follow their file when it moves', () => {
    const elsewhere = 'Models/Box/native/full/manifest.json'
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    materialEdits.move(MODEL, elsewhere)

    expect(materialEdits.isDirty(elsewhere)).toBe(true)
    expect(materialEdits.isDirty(MODEL)).toBe(false)
    useMaterialEdits.setState({ entries: {} })
    materialEdits.letGoOfWorld(elsewhere)
  })

  it('survive a new world that lists only part of its table', () => {
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(MODEL, [wood, { ...wood, id: '1', name: 'Skin' }], paint)
    materialEdits.change(MODEL, '1', { roughness: 0.2 })
    materialEdits.letGoOfWorld(MODEL)

    materialEdits.seed(MODEL, [wood], vi.fn())

    expect(materialEdits.changes(MODEL)).toEqual(new Map([['Skin', { roughness: 0.2 }]]))
    expect(materialEdits.isDirty(MODEL)).toBe(true)
  })

  it('do not mix materials that share a name when carried to a new world', () => {
    const red = { ...wood, id: '1', name: 'Twice', inSource: false, roughness: 0.1 }
    const blue = { ...wood, id: '2', name: 'Twice', inSource: false, roughness: 0.9 }
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(MODEL, [wood, red, blue], paint)
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    materialEdits.letGoOfWorld(MODEL)

    materialEdits.seed(MODEL, [wood, red, blue], vi.fn())

    expect(materialEdits.now(MODEL, '1')?.roughness).toBe(0.1)
    expect(materialEdits.now(MODEL, '2')?.roughness).toBe(0.9)
  })

  it('keep their undo when their file moves', () => {
    const elsewhere = 'Models/Box/native/full/manifest.json'
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    profileEdits.move(MODEL, elsewhere)
    materialEdits.move(MODEL, elsewhere)

    profileEdits.undo(elsewhere)

    expect(materialEdits.now(elsewhere, '0')?.roughness).toBe(1)
    materialEdits.letGoOfWorld(elsewhere)
  })

  it('reach their material once a later list of the same world names it', () => {
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(MODEL, [wood, { ...wood, id: '1', name: 'Skin' }], paint)
    materialEdits.change(MODEL, '1', { roughness: 0.2 })
    materialEdits.letGoOfWorld(MODEL)
    const next = vi.fn()
    materialEdits.seed(MODEL, [wood], next)
    expect(next).not.toHaveBeenCalled()

    materialEdits.seed(MODEL, [wood, { ...wood, id: '1', name: 'Skin' }], next)

    expect(next).toHaveBeenCalledWith('1', { roughness: 0.2 })
  })

  it('leave nothing behind once forgotten, so the path is free', () => {
    materialEdits.forget(MODEL)

    expect(useMaterialEdits.getState().entries[MODEL]).toBeUndefined()
    expect(materialEdits.knows(MODEL)).toBe(false)
  })

  it('stay with their model when another comes to its old path', () => {
    const elsewhere = 'Models/Box/native/full/manifest.json'
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    profileEdits.move(MODEL, elsewhere)
    materialEdits.move(MODEL, elsewhere)
    materialEdits.seed(MODEL, [{ ...wood, roughness: 0.6 }], vi.fn())

    profileEdits.undo(elsewhere)

    expect(materialEdits.now(elsewhere, '0')?.roughness).toBe(1)
    expect(now()?.roughness).toBe(0.6)
    materialEdits.letGoOfWorld(elsewhere)
  })

  it('keep a change waiting when another material takes its rank', () => {
    materialEdits.change(MODEL, '0', { roughness: 0.2 })
    materialEdits.letGoOfWorld(MODEL)

    materialEdits.seed(MODEL, [{ ...wood, name: 'Other' }], vi.fn())

    expect(materialEdits.changes(MODEL)).toEqual(new Map([['Wood', { roughness: 0.2 }]]))
    expect(() => materialEdits.idOf(MODEL, 'Wood')).toThrow(/holds no material Wood/)
  })

  it('take their own steps with them when forgotten, the others staying', () => {
    pushCharacterStep(MODEL, 'notify', { apply: vi.fn(), revert: vi.fn() })
    materialEdits.change(MODEL, '0', { roughness: 0.2 })

    materialEdits.forget(MODEL)

    const steps = useProfileEdits.getState().entries[MODEL]?.history.past
    expect(steps?.map(step => step.id)).toEqual(['notify'])
  })

  it('refuse a material the tab does not hold', () => {
    expect(() => materialEdits.change(MODEL, '9', { roughness: 0 })).toThrow(/no material 9/)
  })

  it('are found by id or by name, and refused where the source cannot hold them', () => {
    materialEdits.letGoOfWorld(MODEL)
    materialEdits.seed(MODEL, [wood, { ...wood, id: '1', name: 'Twice', inSource: false }], paint)

    expect(materialEdits.idOf(MODEL, '0')).toBe('0')
    expect(materialEdits.idOf(MODEL, 'Wood')).toBe('0')
    expect(() => materialEdits.idOf(MODEL, 'Twice')).toThrow(/could not be saved/)
    expect(() => materialEdits.idOf(MODEL, 'Nowhere')).toThrow(/no material/)
  })

  it('survive a world that refuses a change in place', () => {
    paint.mockImplementation(() => {
      throw new Error('MATERIAL_CLASS_CHANGE')
    })

    materialEdits.change(MODEL, '0', { alphaMode: 'blend' })

    expect(now()?.alphaMode).toBe('blend')
  })
})
