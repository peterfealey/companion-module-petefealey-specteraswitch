import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import './prepare-tools.mjs'

const require = createRequire(import.meta.url)
const toolsDist = dirname(require.resolve('@companion-module/tools'))
const result = spawnSync(process.execPath, [join(toolsDist, 'scripts/build-connection.js'), ...process.argv.slice(2)], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
