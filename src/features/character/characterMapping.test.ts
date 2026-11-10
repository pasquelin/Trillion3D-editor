// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import type { MotionBone } from '@/runtime/animation/motion'
import type { RetargetProfiles } from '@/runtime/animation/retarget'
import { createMotionLibrary } from '@/runtime/animation/modelClips'
import { fetchedDocument } from '@/runtime/assetRead'
import { PROFILES_FILE, detectedProfile } from '@/runtime/animation/retargetProfile'
import { useProjectStore } from '@/stores/project'
import { createActor, emptyLevel } from '@/model/factory'
import { closeLevelDocuments, modelDocumentKey, parkLevelDocument } from '@/stores/level'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { readJson, writeJson } from '@/vfs/types'
import { MODEL_SAVE_ACTIONS } from '@/features/model/modelSave'
import { CHARACTER_ACTIONS } from './actions'
import { registerModelMotion, useCharacterViews } from './characterDocs'
import type { ModelMotion, MotionSource } from './modelMotion'
import { profileEdits, pushCharacterStep, useProfileEdits, useSavedProfiles } from './profileEdits'

const HERO = 'Models/Hero/Hero.glb'
const SOURCE = libraryBones()
/** The character: the library's skeleton with a clavicle whose name spells nothing. */
const TARGET = libraryBones(name => (name === 'LeftShoulder' ? 'clav_l' : name))

let fs: FileSystem
let shown: RetargetProfiles[] = []
let unregister = () => {}

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

/** The tab's motion player, as the mapping reads it: two skeletons and what was shown through what. */
function fakeMotion(bones: MotionBone[] = TARGET): ModelMotion {
  const motion = {
    path: HERO,
    ownClips: () => [],
    skeleton: () => bones,
    sourceSkeleton: async (source: MotionSource) => (source.kind === 'own' ? null : SOURCE),
    meshNames: async () => [],
    show: async (_source: MotionSource, settings: { profiles?: RetargetProfiles }) => {
      shown.push(settings.profiles ?? {})
      return { duration: 1, fit: null, clip: null }
    },
  }
  // A test double: the mapping reaches only these members of the player.
  return motion as unknown as ModelMotion
}

const targetProfile = () => profileEdits.profileOf(HERO, TARGET)
const look = () => ok('character.preview', { model: HERO, source: { library: 'Walk' } })

beforeAll(() => registerActions([...CHARACTER_ACTIONS, ...MODEL_SAVE_ACTIONS]))

beforeEach(async () => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  useProfileEdits.setState({ entries: {} })
  useSavedProfiles.setState({ saved: new Map() })
  useCharacterViews.setState({ views: {} })
  shown = []
  // The model open as a scene, with a bone: what tells a rigged model.
  parkLevelDocument(modelDocumentKey(HERO), HERO, {
    ...emptyLevel('Hero'),
    actors: [createActor('bone', { name: 'Hips' })],
  })
  unregister = registerModelMotion(fakeMotion())
  await look()
})

afterEach(() => {
  unregister()
  closeLevelDocuments()
  vi.unstubAllGlobals()
})

describe('the bone mapping of a character tab', () => {
  it('reads both skeletons once a motion made for another is shown', async () => {
    const mapping = await ok('character.mapping', { model: HERO })
    expect(mapping).toMatchObject({ dirty: false })
    const roles = (mapping as { roles: { role: string; source: string; target: string }[] }).roles
    expect(roles.find(one => one.role === 'LeftShoulder')).toMatchObject({
      source: 'LeftShoulder',
      target: null,
    })
  })

  it('pairs a bone by hand, shows the motion through it, and undoes in one step', async () => {
    await ok('character.mapBone', {
      model: HERO,
      side: 'target',
      role: 'LeftShoulder',
      bone: 'clav_l',
    })
    expect(targetProfile().roles.clav_l).toBe('LeftShoulder')
    expect(shown.at(-1)?.target?.roles.clav_l).toBe('LeftShoulder')
    expect(profileEdits.isDirty(HERO)).toBe(true)
    expect(useCharacterViews.getState().views[HERO]?.locked).toContain('LeftShoulder')
    await ok('character.undo', { model: HERO })
    expect(targetProfile().roles.clav_l).toBeUndefined()
    expect(profileEdits.isDirty(HERO)).toBe(false)
  })

  it('takes the role off the bone that held it, which matching by name leaves alone then', async () => {
    await ok('character.mapBone', { model: HERO, side: 'source', role: 'Head', bone: 'Neck' })
    const source = profileEdits.profileOf(HERO, SOURCE)
    expect(source.roles.Neck).toBe('Head')
    expect(source.ignored).toContain('Head')
  })

  it('gives « Auto » back the roles the names spell, a locked one kept as set', async () => {
    await ok('character.mapBone', { model: HERO, side: 'target', role: 'Neck', bone: '' })
    await ok('character.mapBone', { model: HERO, side: 'target', role: 'Head', bone: '' })
    // Both were locked by the hand that unmapped them: Neck is let go, Head kept.
    await ok('character.lockRole', { model: HERO, role: 'Neck', locked: false })
    await ok('character.autoMap', { model: HERO })
    expect(targetProfile().roles.Neck).toBe('Neck')
    expect(targetProfile().roles.Head).toBeUndefined()
  })

  it('turns a bone of the reference pose, an axis not given kept, and takes it back', async () => {
    await ok('character.setReferencePose', {
      model: HERO,
      side: 'target',
      bone: 'LeftUpperArm',
      rotation: { z: -60 },
    })
    const rest = targetProfile().restPose?.LeftUpperArm
    expect(rest?.rotation.z).toBeCloseTo((-60 * Math.PI) / 180, 6)
    expect(rest?.rotation.x).toBeCloseTo(0, 6)
    await ok('character.setReferencePose', {
      model: HERO,
      side: 'target',
      bone: 'LeftUpperArm',
      rotation: null,
    })
    expect(targetProfile().restPose?.LeftUpperArm).toBeUndefined()
  })

  it("aligns the character's limbs on the motion's, pointing as the motion's point at rest", async () => {
    unregister()
    const lowered = TARGET.map(bone =>
      bone.name === 'LeftUpperArm'
        ? { ...bone, q: [0, 0, -0.5, 0.8660254] satisfies typeof bone.q }
        : bone,
    )
    unregister = registerModelMotion(fakeMotion(lowered))
    await look()
    await ok('character.alignPose', { model: HERO })
    const turned = profileEdits.profileOf(HERO, lowered).restPose?.LeftUpperArm?.rotation
    expect(turned?.z).toBeCloseTo(0, 5)
    await ok('character.resetPose', { model: HERO, side: 'target' })
    expect(profileEdits.profileOf(HERO, lowered).restPose).toBeUndefined()
  })

  it("maps a chain of the character to another of the motion's, or to none", async () => {
    await ok('character.mapChain', { model: HERO, chain: 'LeftArm', source: 'RightArm' })
    await ok('character.mapChain', { model: HERO, chain: 'Spine', source: null })
    expect(targetProfile().chainSources).toEqual({ LeftArm: 'RightArm', Spine: null })
    await ok('character.mapChain', { model: HERO, chain: 'LeftArm' })
    expect(targetProfile().chainSources).toEqual({ Spine: null })
    await ok('character.setChain', {
      model: HERO,
      side: 'target',
      chain: 'Spine',
      start: 'Chest',
      end: 'UpperChest',
    })
    expect(targetProfile().chains?.Spine).toEqual({ start: 'Chest', end: 'UpperChest' })
  })
})

describe('skeleton profiles', () => {
  it('are saved in the project by signature, named, and read back for that skeleton', async () => {
    await ok('character.mapBone', {
      model: HERO,
      side: 'target',
      role: 'LeftShoulder',
      bone: 'clav_l',
    })
    const saved = await ok('character.saveProfile', { model: HERO })
    expect(saved).toMatchObject({ path: PROFILES_FILE })
    expect(profileEdits.isDirty(HERO)).toBe(false)
    const file = await readJson(fs, PROFILES_FILE)
    const signature = detectedProfile(TARGET).signature
    expect(file).toMatchObject({
      [signature]: { roles: { clav_l: 'LeftShoulder' }, provider: 'Hero' },
    })
    // Another tab of the same rig starts from the saved correction.
    profileEdits.forget(HERO)
    expect(targetProfile().roles.clav_l).toBe('LeftShoulder')
    const listed = await ok('character.listProfiles', {})
    expect(listed).toMatchObject({ profiles: [{ signature, provider: 'Hero' }] })
  })

  // ⌘S on the model's tab files them with it: corrections alone write no model, compile nothing.
  it('are filed by the model’s save, which writes no model when they are all that changed', async () => {
    await ok('character.mapBone', {
      model: HERO,
      side: 'target',
      role: 'LeftShoulder',
      bone: 'clav_l',
    })

    const saved = await ok('model.save', { path: HERO })

    expect(saved).toMatchObject({ path: HERO, compiles: [], profiles: { path: PROFILES_FILE } })
    expect(profileEdits.isDirty(HERO)).toBe(false)
    expect(await fs.stat(HERO)).toBeNull()
  })

  it('saved by two tabs at once both land in the file', async () => {
    const one = detectedProfile(TARGET)
    const two = detectedProfile(libraryBones(name => `y_${name}`))
    profileEdits.change(HERO, [one], 'one')
    profileEdits.change('Models/Other/native/full/manifest.json', [two], 'two')
    await Promise.all([
      profileEdits.save(HERO),
      profileEdits.save('Models/Other/native/full/manifest.json'),
    ])
    const file = await readJson(fs, PROFILES_FILE)
    expect(Object.keys(file ?? {}).sort()).toEqual([one.signature, two.signature].sort())
  })

  it('reuse one saved for another rig on the bones both name', async () => {
    const other = { ...detectedProfile(libraryBones(name => `x_${name}`)), provider: 'Other' }
    const corrected = { ...other, roles: { ...other.roles, clav_l: 'LeftShoulder' } }
    await writeJson(fs, PROFILES_FILE, { [other.signature]: corrected })
    await ok('character.applyProfile', { model: HERO, side: 'target', signature: other.signature })
    expect(targetProfile().roles.clav_l).toBe('LeftShoulder')
    expect(targetProfile().signature).toBe(detectedProfile(TARGET).signature)
  })

  it('are what play mode and the exported game retarget with: the file beside the game', async () => {
    const profile = detectedProfile(TARGET)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith(PROFILES_FILE)
          ? new Response(JSON.stringify({ [profile.signature]: profile }))
          : new Response('', { status: 404 }),
      ),
    )
    // As an exported game reads its files: fetched beside it.
    const url = async (path: string) => `https://game.test/${path}`
    const assets = { url, read: async (path: string) => fetchedDocument(await url(path), path) }
    const library = createMotionLibrary(assets)
    expect([...((await library.profiles?.()) ?? new Map()).keys()]).toEqual([profile.signature])
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    )
    const none = createMotionLibrary(assets)
    expect((await none.profiles?.())?.size).toBe(0)
  })
})

describe("the tab's history", () => {
  it('holds steps that are no profile, undone and redone, the profiles still saved', async () => {
    let written = 0
    pushCharacterStep(HERO, 'notify', { apply: () => written++, revert: () => written-- })
    expect(written).toBe(1)
    expect(profileEdits.isDirty(HERO)).toBe(false)
    await ok('character.undo', { model: HERO })
    expect(written).toBe(0)
    await ok('character.redo', { model: HERO })
    expect(written).toBe(1)
  })
})
