import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'

/** Vite resolves extensionless imports; plain Node does not. */
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context)
  } catch (err) {
    if (err.code !== 'ERR_MODULE_NOT_FOUND') throw err
    for (const ext of ['.js', '.jsx', '/index.js']) {
      try {
        const candidate = await next(specifier + ext, context)
        if (existsSync(fileURLToPath(candidate.url))) return candidate
      } catch { /* try the next extension */ }
    }
    throw err
  }
}

/** Node cannot parse JSX, so hand .jsx files to esbuild first. */
export async function load(url, context, next) {
  if (!url.endsWith('.jsx')) return next(url, context)
  const source = readFileSync(fileURLToPath(url), 'utf8')
  const { code } = await transform(source, { loader: 'jsx', jsx: 'automatic', format: 'esm' })
  return { format: 'module', shortCircuit: true, source: code }
}
