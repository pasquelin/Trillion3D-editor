import { runAction } from '@/core/actions/registry'

/** Runs an action a test expects to pass, and hands back its data; a refusal fails the test. */
export async function ok(name: string, input: unknown): Promise<unknown> {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}
