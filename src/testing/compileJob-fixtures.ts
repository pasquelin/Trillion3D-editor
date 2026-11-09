import type { CompileJob, CompileJobState } from '@/features/compile/compileStore'

/** A compile job of the store: a model of the open project's, `patch` over it. */
export const compileJob = (
  id: string,
  state: CompileJobState,
  patch: Partial<CompileJob> = {},
): CompileJob => ({
  id,
  source: 'Models/Crate.glb',
  target: 'Models/Crate',
  project: { id: 'project', storage: 'opfs' },
  options: {},
  place: false,
  runner: 'page',
  asked: null,
  state,
  phase: state,
  ratio: 0,
  completed: null,
  total: null,
  log: [],
  error: null,
  manifest: null,
  files: 0,
  bytes: 0,
  triangles: null,
  compileMs: null,
  peakBytes: null,
  started: 0,
  finished: null,
  ...patch,
})
