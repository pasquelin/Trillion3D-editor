import { z } from 'zod'
import { HEX_COLOR } from '@shared/domain/color'
import { currentNames } from '@shared/legacyNames'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { inputFor } from '@/stores/settingsDraft'
import { descriptorAt, SETTING_REGISTRY } from './registry'
import type { SettingDescriptor } from './settingDescriptor'

/** Any value a line of Settings can hold. */
const Scalar = z.union([z.string(), z.number(), z.boolean()])
type Scalar = z.infer<typeof Scalar>

/** What a line of Settings takes, read from its descriptor as its control reads it. */
function valueOf(descriptor: SettingDescriptor): z.ZodType<Scalar> {
  switch (descriptor.kind) {
    case 'boolean':
      return z.boolean()
    case 'text':
      return z.string()
    case 'color':
      return z.string().regex(HEX_COLOR, 'a colour as #rrggbb')
    case 'number':
    case 'slider':
      return z
        .number()
        .min(descriptor.min ?? -Infinity)
        .max(descriptor.max ?? Infinity)
    case 'choice': {
      // Options known only at run time (the project's scenes, the GPU's views) are checked by the
      // action the line writes through.
      const values = descriptor.options?.map(option => option.value)
      return values
        ? z.literal(values, {
            error: `one of ${values.map(value => JSON.stringify(value)).join(', ')}`,
          })
        : Scalar
    }
  }
}

/** `value` as its line takes it, a word of its list sent under an earlier name included. */
function readValue(descriptor: SettingDescriptor, value: Scalar) {
  const schema = valueOf(descriptor)
  return schema.safeParse(currentNames(schema, value))
}

const SETTING_PATHS = SETTING_REGISTRY.map(descriptor => descriptor.path)

export const SETTINGS_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'editor.setSetting',
    title: 'actions.editor.setSetting',
    description:
      'Sets one line of the Settings window, as Apply does: path names it (appearance.theme dark/light/system, appearance.density comfortable/compact, appearance.accent #rrggbb, appearance.fontScale 0.85 to 1.4, appearance.reduceMotion, general.language system or a language code, general.autosave, the 3D view, the debug views, the project, the sound classes audio.<class>.volume/maxCount/rule…); value is what its control offers, checked against it; null or absent puts the line back to its default. A line kept elsewhere is written through its own action (general.autosave through project.update, the navigation through editor.setNavigation). Returns { path, value }.',
    input: z
      .object({
        path: z.enum(SETTING_PATHS),
        value: Scalar.nullable().optional(),
      })
      .superRefine(({ path, value }, context) => {
        const descriptor = descriptorAt(path)
        if (!descriptor) return
        if (value === null || value === undefined) {
          if (descriptor.source.noDefault)
            context.addIssue({ code: 'custom', path: ['value'], message: `${path} has no default` })
          return
        }
        const fits = readValue(descriptor, value)
        if (!fits.success)
          for (const issue of fits.error.issues)
            context.addIssue({ code: 'custom', path: ['value'], message: issue.message })
      }),
    risk: 'files',
    run: async ({ path, value }, source) => {
      const descriptor = descriptorAt(path)
      if (!descriptor) throw new Error(`No setting ${path}`)
      const { target, write, fallback } = descriptor.source
      const chosen =
        value === null || value === undefined ? fallback : readValue(descriptor, value).data
      if (write) await write(chosen)
      else await runPart(target.action, inputFor(target, chosen), source)
      return { path, value: chosen ?? null }
    },
  }),
]
