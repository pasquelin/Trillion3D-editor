import { describe, expect, it } from 'vitest'
import { engineFilesOf, type ModuleFiles } from './engineFiles'

/** The engine's build, its source maps beside its code. */
const FILES = [
  'engine.js',
  'engine.js.map',
  'chunk-core-A.js',
  'chunk-session-B.js',
  'chunk-session-B.js.map',
  'physicsWorker.js',
  'joltPhysics.wasm',
  'chunk-panel-C.js',
  'chunk-shared-D.js',
  'cloudNoise.bin',
]

/** What only modules ask: the physics', the stats', a part both ask, the sky's table. */
const MODULE_FILES: ModuleFiles = {
  'chunk-session-B.js': ['physics'],
  'physicsWorker.js': ['physics'],
  'joltPhysics.wasm': ['physics'],
  'chunk-panel-C.js': ['stats'],
  'chunk-shared-D.js': ['physics', 'stats'],
  'cloudNoise.bin': ['sky'],
}

/** The engine's table: none requires another. */
const ENGINE: { name: string; requires: string[] }[] = [
  'sky',
  'stats',
  'physics',
  'terrain',
  'particles',
].map(name => ({ name, requires: [] }))

const left = (modules: Record<string, boolean> | undefined, engine = ENGINE) =>
  FILES.filter(file => !engineFilesOf(FILES, MODULE_FILES, modules, engine).includes(file))

describe('engineFilesOf', () => {
  it('keeps every file of a project that switches nothing off', () => {
    expect(engineFilesOf(FILES, MODULE_FILES, undefined, ENGINE)).toEqual(FILES)
    expect(engineFilesOf(FILES, MODULE_FILES, { physics: true }, ENGINE)).toEqual(FILES)
  })

  it('leaves out the files of a module switched off and their maps, a part another runs kept', () => {
    expect(left({ physics: false })).toEqual([
      'chunk-session-B.js',
      'chunk-session-B.js.map',
      'physicsWorker.js',
      'joltPhysics.wasm',
    ])
  })

  it('leaves out a part every module that asks it is off', () => {
    expect(left({ physics: false, stats: false })).toEqual([
      'chunk-session-B.js',
      'chunk-session-B.js.map',
      'physicsWorker.js',
      'joltPhysics.wasm',
      'chunk-panel-C.js',
      'chunk-shared-D.js',
    ])
  })

  it('never leaves out a file of no module, every module off', () => {
    const allOff = Object.fromEntries(ENGINE.map(({ name }) => [name, false]))
    expect(engineFilesOf(FILES, MODULE_FILES, allOff, ENGINE)).toEqual([
      'engine.js',
      'engine.js.map',
      'chunk-core-A.js',
    ])
  })

  it('keeps the files of a module off that a module on requires: it runs with it', () => {
    const engine = ENGINE.map(module =>
      module.name === 'terrain' ? { ...module, requires: ['physics'] } : module,
    )
    expect(left({ physics: false }, engine)).toEqual([])
    expect(left({ physics: false, terrain: false }, engine)).toHaveLength(4)
  })

  it('keeps the files of a module the engine’s table does not list while the project says nothing', () => {
    expect(engineFilesOf(['x.js'], { 'x.js': ['tomorrow'] }, { physics: false }, ENGINE)).toEqual([
      'x.js',
    ])
  })
})
