import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { z } from 'zod'
import { isPlainRecord } from '@shared/guards'

/** The HLOD sections' two readings: a few stages for everyone, every engine setting for experts. */
const PartitionMode = z.enum(['simple', 'expert'])
type PartitionMode = z.infer<typeof PartitionMode>

type PartitionModeState = { mode: PartitionMode; setMode: (mode: PartitionMode) => void }

/** Which one the HLOD sections show, the scene's and an actor's alike; kept across reloads. */
export const usePartitionMode = create<PartitionModeState>()(
  persist(set => ({ mode: 'simple', setMode: mode => set({ mode }) }), {
    name: 't3d-editor:hlodMode',
    partialize: state => ({ mode: state.mode }),
    // What the page's storage holds is read, never trusted: anything else is Simple.
    merge: (kept, current) => ({
      ...current,
      mode: PartitionMode.catch('simple').parse(isPlainRecord(kept) ? kept.mode : undefined),
    }),
  }),
)
