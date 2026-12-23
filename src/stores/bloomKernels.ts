import { create } from 'zustand'
import type { KernelReading } from '@/runtime/bloomKernel'
import { onProjectChange } from './project'

/**
 * Where the reading of each bloom kernel's picture is, by its project path, as the viewport that
 * draws with it says (`createPost`): what the bloom's rows and the settings window grey by. A
 * picture no viewport asked for has none.
 */
const useBloomKernels = create<Readonly<Record<string, KernelReading>>>(() => ({}))

// Another project may hold another picture at the same path.
onProjectChange(() => useBloomKernels.setState({}, true))

export const noteKernel = (path: string, reading: KernelReading): void =>
  useBloomKernels.setState({ [path]: reading })

/** The reading of the kernel at `path`: under way until a viewport says more, null without one. */
export const useKernelReading = (path: string | undefined): KernelReading | null =>
  useBloomKernels(state => (path ? (state[path] ?? 'reading') : null))
