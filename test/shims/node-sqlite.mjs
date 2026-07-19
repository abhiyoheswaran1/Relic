// Vitest/Vite alias target for `node:sqlite`.
//
// `node:sqlite` is a recent Node builtin that is not listed in
// `module.builtinModules`, so Vite's resolver does not recognise it and tries
// to load it as a file. `createRequire` resolves `node:` builtins directly, so
// this shim hands back the real module. Production code (run by tsx/node) imports
// `node:sqlite` normally and never touches this file.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sqlite = require('node:sqlite');

export const DatabaseSync = sqlite.DatabaseSync;
export const StatementSync = sqlite.StatementSync;
export default sqlite;
