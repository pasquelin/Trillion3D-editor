import { z } from 'zod'
import {
  effect,
  embers,
  flames,
  plume,
  settled,
  rateParameter,
  tintable,
} from './particleLibrary/recipes'
import {
  familiesFrom,
  idsOf,
  mergedFamilies,
  type IdIn,
  type TemplateFamily,
} from './templateFamily'
import { AMBIENT_SYSTEMS, LIQUID_SYSTEMS } from './particleLibrary/nature'
import { EXPLOSION_SYSTEMS, FIRE_SYSTEMS } from './particleLibrary/fireAndBlasts'
import {
  ELEMENT_SYSTEMS,
  INDUSTRY_SYSTEMS,
  MAGIC_SYSTEMS,
  SCIFI_SYSTEMS,
} from './particleLibrary/fantasyAndTech'
import { FESTIVE_SYSTEMS, GAMEPLAY_SYSTEMS, LOOT_SYSTEMS } from './particleLibrary/gameplay'
import { SMOKE_SYSTEMS, WEATHER_SYSTEMS } from './particleLibrary/atmosphere'
import { IMPACT_SYSTEMS, WEAPON_SYSTEMS } from './particleLibrary/weapons'
import { emptyParticleSystem, newEmitter, type ParticleSystem } from './particleSystem'

/** What the « Nouveau… » window's row opens on: light that adds up for fire, sparks and magic, covering grey for smoke and dust. */
const ESSENTIAL_SYSTEMS = {
  fire: () =>
    effect(
      [{ ...flames(1.1), linkRate: 'Rate' }, embers(1, { speed: [1.2, 2.6], push: [0.3, 0.8, 0] })],
      rateParameter(252),
    ),
  smoke: () => effect([plume(1)]),
  sparks: () =>
    effect([
      {
        name: 'Sparks',
        every: 1.2,
        bursts: [[0, 90]],
        life: [0.5, 1.1],
        size: 0.024,
        color: '#ffd27a',
        glow: 14,
        angle: 60,
        speed: [3, 6.5],
        gravity: 1,
        end: ['#ff4d00', 0],
        add: 0.02,
      },
      {
        name: 'Flash',
        every: 1.2,
        bursts: [[0, 3]],
        life: [0.1, 0.15],
        size: 0.35,
        color: '#ffe2a8',
        glow: 6,
        angle: 180,
        speed: [0, 0.1],
        end: ['#ff9a40', 0],
        add: 0.3,
      },
    ]),
  rain: () =>
    effect([
      {
        name: 'Rain',
        rate: 1200,
        life: [0.5, 0.55],
        size: 0.02,
        color: '#b9d4ff',
        opacity: 0.6,
        glow: 2,
        box: [[8, 0, 8], 16],
        dir: [0, -1, 0],
        angle: 12,
        speed: [6, 7],
        gravity: 1,
        end: ['#b9d4ff', 0.35],
        add: 0.02,
      },
    ]),
  dust: () =>
    effect([
      {
        name: 'Dust',
        rate: 40,
        life: [4, 7],
        size: 0.025,
        color: '#d9c7a3',
        opacity: 0.5,
        glow: 1.2,
        box: [[4, 2, 4], 10],
        angle: 180,
        speed: [0.02, 0.12],
        push: [0.05, 0.01, 0],
        end: ['#d9c7a3', 0],
        cover: 0.05,
      },
    ]),
  magic: () =>
    effect(
      [
        {
          name: 'Glow',
          every: 1.2,
          rate: 30,
          ramp: [
            [0, 1],
            [0.5, 0.3],
            [1, 1],
          ],
          life: [0.6, 1],
          size: 0.16,
          color: '#8f5bff',
          opacity: 0.35,
          glow: 1.5,
          sphere: [0.15, 4],
          angle: 180,
          speed: [0.05, 0.2],
          end: ['#3a7bff', 0],
          add: 0.2,
          linkColor: 'Color',
        },
        {
          name: 'Sparkles',
          rate: 60,
          life: [0.8, 1.6],
          size: 0.012,
          color: '#d8c4ff',
          glow: 12,
          sphere: [0.5, 6],
          angle: 180,
          speed: [0.2, 0.6],
          push: [0, 0.6, 0],
          end: ['#6aa8ff', 0],
          add: 0.02,
        },
      ],
      tintable('#8f5bff'),
    ),
  empty: () => emptyParticleSystem([newEmitter('emitter', 'Emitter')]),
}

/**
 * Everything a new particle system may start from, by family, in the order the library lists them
 * (`features/library`): each is built from the modules the engine plays and nothing else.
 */
const FAMILIES = {
  essentials: ESSENTIAL_SYSTEMS,
  fire: FIRE_SYSTEMS,
  explosions: EXPLOSION_SYSTEMS,
  weapons: WEAPON_SYSTEMS,
  impacts: IMPACT_SYSTEMS,
  smoke: SMOKE_SYSTEMS,
  weather: WEATHER_SYSTEMS,
  liquids: LIQUID_SYSTEMS,
  magic: MAGIC_SYSTEMS,
  elements: ELEMENT_SYSTEMS,
  scifi: SCIFI_SYSTEMS,
  industry: INDUSTRY_SYSTEMS,
  ambience: AMBIENT_SYSTEMS,
  gameplay: GAMEPLAY_SYSTEMS,
  loot: LOOT_SYSTEMS,
  festive: FESTIVE_SYSTEMS,
}

const TEMPLATES = mergedFamilies(FAMILIES)

export type ParticleTemplate = IdIn<typeof FAMILIES>

/** Read off the families, never relisted: a system added there is offered everywhere at once. */
export const PARTICLE_TEMPLATES: readonly ParticleTemplate[] = idsOf(TEMPLATES)

export const ParticleTemplate = z.enum(PARTICLE_TEMPLATES)

/** The families with the templates each holds, in the library's order. */
export const PARTICLE_FAMILIES: readonly TemplateFamily<ParticleTemplate>[] = familiesFrom(FAMILIES)

/** The template's system, built when asked for: nothing shared with the next one made. */
export const particleTemplate = (template: ParticleTemplate): ParticleSystem =>
  settled(structuredClone(TEMPLATES[template]()))
