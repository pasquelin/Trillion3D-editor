// @vitest-environment jsdom
// The settings' registry comes with these tables, and it reads the page's address.
import { describe, expect, it } from 'vitest'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import type { Condition, Test } from './conditions'
import { gateKey, type Gate, type GateSource } from './gate'
import { descriptorAt } from '../registry'
import { HIDDEN_FIELDS } from './tables/hidden'
import { GATES } from './tables'
import { SESSION_NOTES } from './tables/sessionNotes'
import { GATE_LINES } from './useGateLines'
import schemaText from '../../../../public/engine/schema.json?raw'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

const SETTINGS: ReadonlyMap<string, FieldSchema> = new Map(
  [...schema.families.map(family => family.fields), schema.world].flatMap(fields =>
    Object.entries(fields),
  ),
)

function fieldsOf(source: GateSource): ReadonlyMap<string, FieldSchema> | null {
  if (source === 'settings') return SETTINGS
  if (source === 'physics') return new Map(Object.entries(schema.objects.physicsWorld))
  if (source === 'compiler') return new Map(Object.entries(schema.compiler.properties))
  return null
}

const known = (source: GateSource, name: string): boolean => {
  const fields = fieldsOf(source)
  return fields ? fields.has(name) : descriptorAt(name) !== null
}

/** The leaves of a condition. */
function leaves(condition: Condition): Condition[] {
  if ('all' in condition) return condition.all.flatMap(leaves)
  if ('any' in condition) return condition.any.flatMap(leaves)
  if ('not' in condition) return leaves(condition.not)
  return [condition]
}

/** A test's values against what its field declares: `equals: 'quartr'` would never hold. */
function valuesFit(field: FieldSchema | undefined, test: Test): boolean {
  if (!field) return false
  const asked = 'equals' in test ? [test.equals] : 'among' in test ? test.among : []
  const choices = field.enum ?? field.anyOf?.flatMap(one => one.enum ?? [])
  return asked.every(value => {
    if (typeof value === 'boolean') return field.type !== 'string' && field.type !== 'number'
    return !choices?.length || typeof value === 'number' || choices.includes(value)
  })
}

const problemsOf = ({ source = 'settings', fields, when, reason }: Gate): string[] => {
  const label = `${reason} [${source}]`
  const problems: string[] = []
  if (fields.length === 0) problems.push(`${label}: no field`)
  if (new Set(fields).size !== fields.length) problems.push(`${label}: a field twice`)
  for (const field of fields) {
    if (!known(source, field)) problems.push(`${label}: no field ${field}`)
    if (HIDDEN_FIELDS.has(gateKey(source, field)))
      problems.push(`${label}: ${field} is hidden, a gate on it is dead`)
  }
  for (const leaf of leaves(when)) {
    if ('setting' in leaf) {
      if (!SETTINGS.has(leaf.setting)) problems.push(`${label}: no master ${leaf.setting}`)
      else if (!valuesFit(SETTINGS.get(leaf.setting), leaf.is))
        problems.push(`${label}: ${leaf.setting} never holds that value`)
      if (HIDDEN_FIELDS.has(gateKey('settings', leaf.setting)))
        problems.push(`${label}: the master ${leaf.setting} is hidden, so it cannot be changed`)
      if (source === 'settings' && fields.includes(leaf.setting))
        problems.push(`${label}: ${leaf.setting} waits on itself`)
    }
    if ('skyField' in leaf) {
      const [part, field] = leaf.skyField
      if (!schema.sky[part]?.[field]) problems.push(`${label}: no field ${field} in ${part}`)
    }
    if ('airLight' in leaf)
      for (const field of Object.keys(leaf.airLight))
        if (!schema.objects.light[field] && field !== 'castShadow')
          problems.push(`${label}: no field ${field} on a light`)
    if ('line' in leaf) {
      if (!GATE_LINES.some(line => line === leaf.line))
        problems.push(`${label}: \`useGateLines\` does not read ${leaf.line}`)
      if (leaf.line === 'debug.diagnosticView') {
        const asked =
          'equals' in leaf.is ? [leaf.is.equals] : 'among' in leaf.is ? leaf.is.among : []
        for (const mode of asked)
          if (!schema.diagnostics.some(view => view.mode === mode))
            problems.push(`${label}: no diagnostic view ${String(mode)}`)
      }
    }
    if ('compiler' in leaf && !schema.compiler.properties[leaf.compiler.split('.')[0] ?? ''])
      problems.push(`${label}: no compiler field ${leaf.compiler}`)
    if ('physics' in leaf && !schema.objects.physicsWorld[leaf.physics])
      problems.push(`${label}: no physics field ${leaf.physics}`)
  }
  return problems
}

describe('the gate tables', () => {
  it('name only what the schema holds, and values their fields take', () => {
    expect(GATES.flatMap(problemsOf)).toEqual([])
  })

  it('never make two settings wait on each other: neither could be turned on again', () => {
    const masters = new Map<string, Set<string>>()
    for (const { source = 'settings', fields, when } of GATES) {
      if (source !== 'settings') continue
      const named = leaves(when).flatMap(leaf => ('setting' in leaf ? [leaf.setting] : []))
      for (const field of fields) {
        const held = masters.get(field) ?? new Set<string>()
        for (const name of named) held.add(name)
        masters.set(field, held)
      }
    }
    const cycles: string[] = []
    const done = new Set<string>()
    const walk = (name: string, path: readonly string[]): void => {
      const at = path.indexOf(name)
      if (at >= 0) cycles.push([...path.slice(at), name].join(' → '))
      if (at >= 0 || done.has(name)) return
      for (const master of masters.get(name) ?? []) walk(master, [...path, name])
      done.add(name)
    }
    for (const name of masters.keys()) walk(name, [])
    expect(cycles).toEqual([])
  })

  it('hide only what the schema holds', () => {
    const missing = [...HIDDEN_FIELDS].filter(key => {
      const [source = '', name = ''] = key.split(':')
      return !known(source as GateSource, name) // written by `gateKey`: a source, then a name
    })
    expect(missing).toEqual([])
  })

  it('note only what the schema holds', () => {
    expect(Object.keys(SESSION_NOTES).filter(name => !SETTINGS.has(name))).toEqual([])
  })
})
