// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { AmbientSoundSection, AudioVolumeSection } from './AmbientSoundSection'
import { DetailsTargetsContext } from './detailsTargets'

function sound(id: string, file: string): ActorOf<'ambientSound'> {
  const actor = createActor('ambientSound')
  if (actor.kind !== 'ambientSound') throw new Error('not a sound')
  return { ...actor, id, sound: file }
}

function room(fields: Partial<ActorOf<'audioVolume'>> = {}): ActorOf<'audioVolume'> {
  const actor = createActor('audioVolume')
  if (actor.kind !== 'audioVolume') throw new Error('not a volume')
  return { ...actor, ...fields }
}

const heading = (name: string) => screen.queryByRole('button', { name })

/** Opens the sections folded by default, so their rows are drawn. */
function unfold(...names: string[]) {
  for (const name of names) {
    const head = heading(name)
    if (head?.getAttribute('aria-expanded') === 'false') fireEvent.click(head)
  }
}

/** The sentence a row's greyed control opens its tooltip on; null while it takes changes. */
function waitingOn(handle: string): string | null {
  const control = document.querySelector(`[data-sc="field:${handle}"]`)
  if (!control) throw new Error(`no field ${handle}`)
  const greyed = control.closest('[aria-disabled="true"]')
  return greyed ? (greyed.getAttribute('data-tooltip-content') ?? '') : null
}

const SOUND_ROWS = [
  'ambientSound.playback.volume',
  'ambientSound.playback.loop',
  'ambientSound.playback.group',
  'ambientSound.attenuation.attenuate',
  'ambientSound.attenuation.falloffDistance',
  'ambientSound.air.airAbsorption',
  'ambientSound.occlusion.occlusion',
]

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
})

describe('an Ambient Sound in the Details panel', () => {
  it('greys its settings until it has a file, saying where to choose one', () => {
    render(<AmbientSoundSection actor={sound('a', '')} />)
    unfold('Absorption de l’air', 'Obstacles')
    for (const row of SOUND_ROWS)
      expect(waitingOn(row), row).toMatch(/^Choisissez d’abord un fichier dans « Fichier »/)
  })

  it('lets them be set once it has a file', () => {
    render(<AmbientSoundSection actor={sound('a', 'Audio/Wind.ogg')} />)
    unfold('Absorption de l’air', 'Obstacles')
    for (const row of SOUND_ROWS) expect(waitingOn(row), row).toBeNull()
  })

  it('lets them be set while one of the sounds edited together has a file', () => {
    const silent = sound('a', '')
    const heard = sound('b', 'Audio/Wind.ogg')
    render(
      <DetailsTargetsContext.Provider
        value={{ ids: ['b', 'a'], actors: [heard, silent], sameKind: true }}
      >
        <AmbientSoundSection actor={silent} />
      </DetailsTargetsContext.Provider>,
    )
    expect(waitingOn('ambientSound.playback.volume')).toBeNull()
  })
})

describe('an Audio Volume in the Details panel', () => {
  const ROOM_ROWS = [
    'audioVolume.priority',
    'audioVolume.reverb.apply',
    'audioVolume.reverb.volume',
    'audioVolume.reverbDetail.density',
    'audioVolume.zone.exteriorVolume',
  ]

  it('lets its reverb, its fine tuning and its walls be set while it is on', () => {
    render(<AudioVolumeSection actor={room()} />)
    unfold('Réverbération : réglages fins', 'Murs')
    for (const row of ROOM_ROWS) expect(waitingOn(row), row).toBeNull()
  })

  it('greys them while it is off, its switch and its box still at hand', () => {
    render(<AudioVolumeSection actor={room({ enabled: false })} />)
    unfold('Réverbération : réglages fins', 'Murs')
    for (const row of ROOM_ROWS)
      expect(waitingOn(row), row).toMatch(
        /^Activez d’abord « Activé », en haut de « Volume audio »/,
      )
    expect(waitingOn('audioVolume.enabled')).toBeNull()
  })

  it('greys the fine tuning, not the walls, while its reverb is off', () => {
    render(<AudioVolumeSection actor={room({ reverb: { apply: false } })} />)
    unfold('Réverbération : réglages fins', 'Murs')
    expect(waitingOn('audioVolume.reverb.apply')).toBeNull()
    expect(waitingOn('audioVolume.reverbDetail.density')).toMatch(/^Activez d’abord la réverb/)
    expect(waitingOn('audioVolume.zone.exteriorVolume')).toBeNull()
  })
})
