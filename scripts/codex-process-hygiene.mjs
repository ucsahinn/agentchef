#!/usr/bin/env node
import process from "node:process";
import { invokedDirectly } from "./lib/invoked-directly.mjs";
import {
  runProcessHygieneCli
} from "../plugins/agentchef/scripts/codex-process-hygiene.mjs";

export * from "../plugins/agentchef/scripts/codex-process-hygiene.mjs";

if (invokedDirectly(import.meta.url)) {
  try {
    process.exitCode = await runProcessHygieneCli(process.argv.slice(2));
  } catch (error) {
    console.error(`Codex process hygiene error: ${error.message}`);
    process.exitCode = 1;
  }
}
