#!/usr/bin/env tsx
// tonnage-cli: evaluate a package or reference case headlessly. Commands: see ./cli.ts.
import { run } from './cli';

process.exitCode = run(process.argv.slice(2), {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
