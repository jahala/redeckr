import { existsSync } from 'node:fs'

/** Stop the engine tests before the first one when there is no engine. */
export default function requireEngine(): void {
  if (existsSync(new URL('../public/engine/engine.json', import.meta.url))) return
  throw new Error('These tests need the conversion engine. Run “npm run engine” first.')
}
