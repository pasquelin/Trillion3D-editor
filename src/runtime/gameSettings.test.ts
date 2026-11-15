import { describe, expect, it } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { gameSettings } from './gameSettings'

const PROJECT = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'modules',
  name: 'Modules',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
})

describe('the world a game is made with', () => {
  it('runs the physics where the project leaves its module on', () => {
    expect(gameSettings(PROJECT, emptyLevel('Main')).world.physics).toMatchObject({
      gravity: { x: 0, y: -9.81, z: 0 },
    })
  })

  // The option turns the physics on, its code fetched: a project that switched it off asks none.
  it('asks no physics of a project that switched its module off', () => {
    const off = { ...PROJECT, modules: { physics: false } }

    expect(gameSettings(off, emptyLevel('Main')).world).not.toHaveProperty('physics')
  })
})
