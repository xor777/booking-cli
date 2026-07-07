#!/usr/bin/env node

import { runCli } from "../src/cli.js";

try {
  const exitCode = await runCli(process.argv.slice(2));
  if (Number.isInteger(exitCode) && exitCode !== 0) {
    process.exitCode = exitCode;
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`booking-cli: ${message}`);
  process.exitCode = 1;
}
