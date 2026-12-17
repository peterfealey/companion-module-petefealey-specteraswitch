import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// tools 3.2.1 expects tar 7's stream return. Use patched tar 8 (which returns
// a promise) and its file option, awaiting archive completion. Keep the tiny
// compatibility adjustment explicit and fail if the upstream implementation
// changes. Only the installed build tool is adjusted; shipped code is untouched.
// Run during build too: Bitfocus's workflow invokes companion-module-build
// directly after the build script, without running our package script.
const require = createRequire(import.meta.url)
const toolsDist = dirname(require.resolve('@companion-module/tools'))
const path = join(toolsDist, 'scripts/lib/build-util.js')
const source = await readFile(path, 'utf8')
const before = `await tar
        .create({
        gzip: true,
        cwd: 'pkg',
    }, [innerFolderName])
        .pipe(fs.createWriteStream(tgzFile));`
const after = `await tar.create({ gzip: true, cwd: 'pkg', file: tgzFile }, [innerFolderName]);`
if (source.includes(before)) await writeFile(path, source.replace(before, after))
else if (!source.includes(after)) throw new Error('Review the tar compatibility adjustment for the updated Companion build tool.')
