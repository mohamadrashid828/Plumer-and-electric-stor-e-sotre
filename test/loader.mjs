// Vite resolves extensionless imports; plain Node does not. This hook lets the
// test run the exact same source files the app bundles.
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
register('./resolve-hook.mjs', pathToFileURL('./test/'))
