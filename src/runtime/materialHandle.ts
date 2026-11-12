import type { MaterialHandle, MaterialValue } from '@game'
import { colourVector, vectorOf } from '@/model/materialParameters'
import { messageOf } from '@shared/guards'
import type { WornMaterial } from './materialFiles'

/**
 * `self.material` — the material file a mesh actor wears, changed on this actor alone. A refusal
 * (no such parameter, a value of the wrong type) is a warning in the log, never an error: a script
 * that names a parameter wrong keeps running.
 */
export function materialHandle(worn: WornMaterial, warn: (text: string) => void): MaterialHandle {
  const set = (call: string, name: string, value: MaterialValue) => {
    try {
      worn.set(String(name), value)
    } catch (error) {
      warn(`material.${call}(${JSON.stringify(name)}): ${messageOf(error)}`)
    }
  }
  const find = (name: string) => worn.parameters().find(one => one.name === name)
  return {
    file: worn.path,
    get parameters() {
      return worn.parameters().map(one => one.name)
    },
    get: name => find(name)?.value,
    setScalar: (name, value) => set('setScalar', name, Number(value)),
    setVector: (name, value) => set('setVector', name, [...value].map(Number)),
    setColor(name, hex) {
      const held = find(name)
      // A vector parameter holds linear numbers; a plain material's colour holds the hex itself.
      if (held?.type === 'vector') {
        // Written at the length of the program built (`worn.parameters`): a vec3 takes no alpha,
        // a vec2 two components.
        const own = vectorOf(held.value)
        set('setColor', name, colourVector(String(hex), own))
      } else set('setColor', name, String(hex))
    },
    setTexture: (name, path) => set('setTexture', name, String(path)),
    setSwitch: (name, on) => set('setSwitch', name, Boolean(on)),
    reset: () => worn.reset(),
  }
}
