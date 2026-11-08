import { describe, expect, it } from 'vitest'
import { companionChanges, withoutCompanions } from './companions'

describe('the files that go with another', () => {
  it('names a PNG’s layers file, and nothing for any other file', () => {
    expect(companionChanges('Images/Wall.jpg', 'Images/Brick.jpg')).toEqual([])
  })

  it('lands each beside the destination, under its name', () => {
    expect(companionChanges('Images/Wall.png', 'Textures/Brick.png')).toEqual([
      { from: 'Images/Wall.ora', to: 'Textures/Brick.ora' },
    ])
    expect(companionChanges('Images/Wall.png', 'Images/Wall.png')).toEqual([])
  })

  it('leaves out of a choice the files that go with another of it', () => {
    expect(
      withoutCompanions(['Images/Wall.png', 'Images/Wall.ora', 'Images/Other.ora', 'Images/A.jpg']),
    ).toEqual(['Images/Wall.png', 'Images/Other.ora', 'Images/A.jpg'])
  })
})
