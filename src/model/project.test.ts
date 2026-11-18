import { describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import {
  AUDIO_EXTENSIONS,
  KIND_ROLES,
  MODEL_EXTENSIONS,
  assetKindOf,
  documentExtensionOf,
  documentStemOf,
  followSkyboxFolder,
  isModelSource,
  isScriptPath,
  isSoundPath,
} from './project'

/** One list per kind: the Content Browser, the pickers, play, the export and the compiler agree. */
describe('what a file is', () => {
  it('calls a .gltf of the skyboxes folder a sky, and any other one a model', () => {
    expect(assetKindOf('Skyboxes/Dusk.gltf')).toBe('skybox')
    expect(assetKindOf('Skyboxes/Evening/Dusk.GLTF')).toBe('skybox')
    expect(assetKindOf('Models/Dusk.gltf')).toBe('model')
    expect(assetKindOf('Dusk.gltf')).toBe('model')
    // A sky is no model source: the compiler is not offered it.
    expect(isModelSource('Skyboxes/Dusk.gltf')).toBe(false)
    expect(isModelSource('Models/Dusk.gltf')).toBe(true)
    // What else a skyboxes folder holds is what it is anywhere.
    expect(assetKindOf('Skyboxes/Dusk.hdr')).toBe('texture')
    expect(assetKindOf('Skyboxes/Mesh.glb')).toBe('model')
  })

  // ADS's `fileRole.ts`: a `.webm` is a film, whatever it holds.
  it('calls a film a video, and files it in the video role', () => {
    for (const name of ['a.mp4', 'a.WEBM', 'a.mov', 'a.mkv', 'a.avi', 'a.m4v'])
      expect(assetKindOf(`Rushes/${name}`)).toBe('video')
    expect(KIND_ROLES.video).toBe('video')
  })

  // What a project made before may already name: it reads as a film, and goes on sounding.
  it('still reads a sound from a .webm something names, though it lists as a film', () => {
    expect(AUDIO_EXTENSIONS).not.toContain('.webm')
    expect(isSoundPath('Audio/wind.webm')).toBe(true)
    expect(isSoundPath('Video/dusk.mp4')).toBe(false)
  })

  it('follows the skyboxes folder wherever the project keeps it', () => {
    followSkyboxFolder('Art/Skies')
    expect(assetKindOf('Art/Skies/Dusk.gltf')).toBe('skybox')
    expect(assetKindOf('Skyboxes/Dusk.gltf')).toBe('model')
    followSkyboxFolder(DEFAULT_ROLE_PATHS.skyboxes)
  })

  it('calls every format the browser plays a sound, wherever it is asked', () => {
    for (const extension of AUDIO_EXTENSIONS) {
      expect(assetKindOf(`Audio/Wind${extension}`)).toBe('audio')
      expect(isSoundPath(`Audio/Wind${extension.toUpperCase()}`)).toBe(true)
    }
    expect(isSoundPath('Audio/Wind.mid')).toBe(false)
  })

  it('calls every format the compiler reads a model, and a model source', () => {
    for (const extension of MODEL_EXTENSIONS) {
      expect(assetKindOf(`Models/Robot${extension}`)).toBe('model')
      expect(isModelSource(`Models/Robot${extension}`)).toBe(true)
    }
    expect(isModelSource('Models/Robot/native/full/manifest.json')).toBe(false)
    expect(assetKindOf('Models/Robot/native/full/manifest.json')).toBe('model')
  })

  // Cut at its last dot, a copy of `Hero.pawn.json` came out `Hero.pawn 2.json`: data, no avatar.
  it('keeps an avatar file of its earlier name whole: its extension, its name without it', () => {
    expect(assetKindOf('Pawns/Hero.pawn.json')).toBe('avatar')
    expect(documentExtensionOf('Hero.pawn.json')).toBe('.pawn.json')
    expect(documentStemOf('Pawns/Hero.pawn.json')).toBe('Hero')
  })

  it('runs a .ts or a .js script, never a declaration file', () => {
    expect(isScriptPath('Scripts/Spin.ts')).toBe(true)
    expect(isScriptPath('Scripts/Spin.JS')).toBe(true)
    expect(isScriptPath('Scripts/game.d.ts')).toBe(false)
    expect(assetKindOf('Scripts/game.d.ts')).toBe('script')
  })
})

describe('a model source', () => {
  it('is what the compiler reads, never the hidden copy an edit keeps', () => {
    expect(isModelSource('Models/Hero.glb')).toBe(true)
    expect(isModelSource('Models/Hero/.original.glb')).toBe(false)
  })
})
