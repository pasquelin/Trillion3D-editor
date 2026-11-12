import type { MaterialFile } from '@/model/materialAsset'

/**
 * The result of `vi.mock('@/engine/materialCheck', …)`'s factory: the engine says nothing is
 * wrong and counts nothing. `inspected` hears each file asked, for a test that reads what was
 * handed to the compiler.
 */
export function materialCheckMock(inspected: (file: MaterialFile) => void = () => {}) {
  return {
    inspectMaterial: async (file: MaterialFile) => {
      inspected(file)
      return []
    },
    costMaterial: async () => null,
    holdCheck: () => () => {},
    releaseCheck: () => {},
  }
}
