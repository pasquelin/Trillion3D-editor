import { z } from 'zod'

/** Where an engine setting is written: the whole project, or over it, the open level only. */
export const Scope = z.enum(['project', 'level'])
export type Scope = z.infer<typeof Scope>
