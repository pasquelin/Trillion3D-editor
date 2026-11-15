import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { projectModules } from '@/engine/openProjectModules'
import { CREATABLES, creationOf, kindFacts } from '@/features/document/creatable'
import { englishReady, i18n } from '@/i18n/i18n'
import { entriesOf, familiesOf, familyKey, libraryKindsIn, searchLibrary } from './libraryCatalog'

const isCreatable = z.enum(CREATABLES)

export const LIBRARY_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'library.list',
    title: 'actions.library.list',
    description:
      'Lists the library of starting points: particle effects (fire, explosions at every size, muzzle flashes, impacts, weather…), level sequences (camera moves, shakes, story beats, dialogue, lights, objects), materials and post-processes (metals, fabrics, rain on the lens…), interfaces, control maps, foliage types, scenes, animation graphs and scripts. Without input: each kind, its families and their counts. With kind: every template of it, id and name. With family or search: the matching templates, with the sentence that says what each does. Each kind gives the action and the input field that make a template: { kind: "particleSystem", action: "particleSystem.create", field: "template" } and the id "explosionMedium" mean particleSystem.create { template: "explosionMedium" }; an action names the file after its template unless given a name. A kind of an engine module the project switched off (particle effects while the particles are off, modules.list) is left out, and refused when named.',
    input: z.object({
      kind: isCreatable.optional().describe('Only this kind of document'),
      family: z.string().optional().describe('Only this family, e.g. "explosions"'),
      search: z.string().optional().describe('Words the name or the description must hold'),
    }),
    risk: 'read',
    // A kind asked by name of a module the project switched off is refused, saying so; unnamed,
    // its starting points are left out.
    module: ({ kind }) => [kind && kindFacts(kind).module],
    run: async ({ kind, family, search }) => {
      // An agent reads English, whatever the interface says to its author.
      await englishReady()
      const t = (key: string) => i18n.t(key, { lng: 'en' })
      const kinds = kind ? [kind] : libraryKindsIn(projectModules())
      // Sentences only for what was narrowed down: for all 1,400, 100,000 tokens of an agent's context.
      const narrowed = family !== undefined || search !== undefined
      const found = (search ? searchLibrary(kinds, search, 'en') : kinds.flatMap(entriesOf)).filter(
        entry => family === undefined || entry.family === family,
      )
      return kinds.flatMap(shown => {
        const entries = found.filter(entry => entry.kind === shown)
        if (narrowed && entries.length === 0) return []
        const { action, field } = creationOf(shown)
        return [
          {
            kind: shown,
            action,
            field,
            ...(!narrowed && {
              families: familiesOf(shown).map(one => ({
                id: one.id,
                name: t(familyKey(one.id)),
                count: one.templates.length,
              })),
            }),
            ...((kind !== undefined || narrowed) && {
              templates: entries.map(entry => ({
                id: entry.id,
                family: entry.family,
                name: t(entry.caption),
                ...(narrowed && { description: t(entry.hint) }),
              })),
            }),
          },
        ]
      })
    },
  }),
]
