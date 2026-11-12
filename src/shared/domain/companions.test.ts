import { describe, expect, it } from 'vitest'
import { companionPlans, withoutCompanions } from './companions'

describe('the files that go with another', () => {
  it('names a PNG’s layers file, and nothing for any other file', () => {
    expect(companionPlans('Images/Wall.jpg', 'Images/Brick.jpg', 'move')).toEqual([])
  })

  it('lands each beside the destination, under its name', () => {
    expect(companionPlans('Images/Wall.png', 'Textures/Brick.png', 'move')).toEqual([
      { from: 'Images/Wall.ora', to: 'Textures/Brick.ora', replaces: false },
    ])
    expect(companionPlans('Images/Wall.png', 'Images/Wall.png', 'move')).toEqual([])
  })

  it('leaves out of a choice the files that go with another of it', () => {
    expect(
      withoutCompanions(
        ['Images/Wall.png', 'Images/Wall.ora', 'Images/Other.ora', 'Images/A.jpg'],
        'copy',
      ),
    ).toEqual(['Images/Wall.png', 'Images/Other.ora', 'Images/A.jpg'])
  })

  it('carries a scene’s HLOD folder with it', () => {
    expect(companionPlans('Scenes/Main.scene.json', 'Levels/Town.scene.json', 'move')).toEqual([
      { from: 'Scenes/Main_HLOD', to: 'Levels/Town_HLOD', replaces: true },
    ])
    expect(companionPlans('Scenes/Main.scene.json', 'Levels/Town.scene.json', 'copy')).toEqual([])
    expect(companionPlans('Models/a.glb', 'Models/b.glb', 'move')).toEqual([])
  })

  it('keeps a scene’s HLOD folder in a duplicate’s choice, a copy not carrying it', () => {
    expect(withoutCompanions(['Scenes/Main.scene.json', 'Scenes/Main_HLOD'], 'copy')).toEqual([
      'Scenes/Main.scene.json',
      'Scenes/Main_HLOD',
    ])
    expect(withoutCompanions(['Scenes/Main.scene.json', 'Scenes/Main_HLOD'], 'move')).toEqual([
      'Scenes/Main.scene.json',
    ])
  })
})
