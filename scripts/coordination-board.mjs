#!/usr/bin/env node
import crypto from "node:crypto";
import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { lintBrief, parseBrief, parseHandoff } from "./lib/agent-brief.mjs";
import { secretLikeCategory } from "./lib/secret-classifier.mjs";
import {
  addEvidence,
  addHandoff,
  acquireCoordinationStateLock,
  assignTask,
  attachReport,
  createTask,
  readState,
  renewLease,
  resolveHandoff,
  setBrief,
  scopeConflicts,
  showTasks,
  transitionTask,
  writeInitialState,
  writeState
} from "./lib/coordination-runtime.mjs";

// Each command accepts only its own options, so a typo such as --owner-agnet
// fails instead of silently creating a task without an owner.
// R12: the board computes the artifact digest itself; a receipt only matches it.
function artifactDigest(state, taskId) {
  const artifact = state.tasks.find((task) => task.id === taskId)?.contract?.artifact;
  if (!artifact) return undefined;
  try { return crypto.createHash("sha256").update(fs.readFileSync(path.resolve(process.cwd(), artifact))).digest("hex"); } catch { return undefined; }
}

const COMMANDS = {
  init: [],
  create: ["id", "title", "owner-coordinator", "owner-agent", "owner-session", "write-repo", "write-paths", "strict-scope", "verifier-command", "artifact"],
  assign: ["task", "owner-agent", "owner-session", "owner-coordinator", "by"],
  claim: ["task", "owner-agent", "owner-session", "owner-coordinator", "by"],
  transition: ["task", "status", "verified-by", "reason", "by", "receipt-summary", "receipt-outcome", "receipt-artifact-sha256"],
  handoff: ["task", "source-coordinator", "target-coordinator", "question", "evidence", "conflict", "decision-needed", "verification-need"],
  "resolve-handoff": ["task", "handoff", "answer"],
  "attach-report": ["task", "report-id", "report-path"],
  brief: ["task", "brief", "brief-file"],
  "brief-check": ["brief", "brief-file", "worktree", "no-lint"],
  "handoff-check": ["handoff", "handoff-file"],
  "renew-lease": ["task", "minutes", "by"],
  "add-evidence": ["task", "evidence", "evidence-file"],
  show: ["task", "status", "owner"],
  ready: []
};
const STATELESS = new Set(["brief-check", "handoff-check"]);
const USAGE = `Usage: coordination-board <${Object.keys(COMMANDS).join("|")}> --state <path> [--json]`;

function parse(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help") return { help: true };
  if (!COMMANDS[command]) throw new Error(`Unknown command: ${command}. ${USAGE}`);
  const accepted = new Set([...COMMANDS[command], ...(STATELESS.has(command) ? [] : ["state"])]);
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) throw new Error(`Unexpected argument: ${token}`);
    const key = token.slice(2);
    if (key === "json" || key === "strict-scope" || key === "strictscope" || key === "allow-overlap" || (key === "no-lint" && command === "brief-check")) { options[key.replaceAll("-", "")] = true; continue; }
    if (key === "help") return { help: true };
    if (!accepted.has(key)) throw new Error(`${command} does not accept --${key}. Accepted: ${[...accepted].map((name) => `--${name}`).join(", ")}.`);
    // A value may itself start with "--" (evidence such as "--json works");
    // only another accepted option name counts as a missing value.
    const value = rest[index + 1];
    if (value === undefined || value === "" || (value.startsWith("--") && (accepted.has(value.slice(2)) || value === "--json"))) {
      throw new Error(`Missing value for --${key}.`);
    }
    options[key] = value;
    index += 1;
  }
  // An explicit --state wins; AGENTCHEF_BOARD_STATE names a shared board.
  if (!options.state && process.env.AGENTCHEF_BOARD_STATE) options.state = process.env.AGENTCHEF_BOARD_STATE;
  if (!options.state && !STATELESS.has(command)) throw new Error("--state (or AGENTCHEF_BOARD_STATE) is required; no machine-local default is used.");
  return { command, options };
}

// Briefs and evidence are short; a file is size-checked before it is read.
const MAX_TEXT_FILE_BYTES = 64 * 1024;

function textFrom(options, inline, file) {
  if (options[file]) {
    if (fs.statSync(options[file]).size > MAX_TEXT_FILE_BYTES) throw new Error(`--${file} is larger than ${MAX_TEXT_FILE_BYTES} bytes.`);
    return fs.readFileSync(options[file], "utf8");
  }
  if (options[inline] !== undefined) return options[inline];
  throw new Error(`--${file} <path> or --${inline} <text> is required.`);
}

function output(payload) {
  console.log(JSON.stringify(payload, null, 2));
}

function mutate(statePath, callback) {
  const lock = acquireCoordinationStateLock(statePath);
  try {
    const state = readState(statePath);
    const result = callback(state);
    writeState(statePath, state);
    return result;
  } finally {
    lock.release();
  }
}

try {
  const parsedArgs = parse(process.argv.slice(2));
  if (parsedArgs.help) {
    console.log(`${USAGE}\nready lists todo cards without active write-scope conflicts; this board schema has no dependency field. --strictscope remains accepted for compatibility; use --allow-overlap to opt out of strict write-scope checks.`);
  } else {
    const { command, options } = parsedArgs;
    let task;
    switch (command) {
      case "init": {
        const lock = acquireCoordinationStateLock(options.state);
        let state;
        try { state = writeInitialState(options.state); } finally { lock.release(); }
        output({ ok: true, state });
        break;
      }
      case "create":
        {
          let conflicts;
          task = mutate(options.state, (current) => {
            const created = createTask(current, { id: options.id, title: options.title, ownerCoordinator: options["owner-coordinator"], ownerAgent: options["owner-agent"], ownerSession: options["owner-session"], writeRepo: options["write-repo"], writePaths: options["write-paths"], verifierCommand: options["verifier-command"], artifact: options.artifact });
            conflicts = scopeConflicts(current, created, Date.now());
            if (!options.allowoverlap && conflicts.length) throw new Error(`Write scope conflicts with active cards: ${conflicts.map((entry) => entry.taskId).join(", ")}.`);
            return created;
          });
          output({ ok: true, task, scopeConflicts: conflicts });
        }
        break;
      case "assign":
      case "claim":
        task = mutate(options.state, (current) => {
          const target = current.tasks.find((entry) => entry.id === options.task);
          const conflicts = target ? scopeConflicts(current, target) : [];
          if (!options.allowoverlap && conflicts.length) throw new Error(`Write scope conflicts with active cards: ${conflicts.map((entry) => entry.taskId).join(", ")}.`);
          return assignTask(current, { taskId: options.task, ownerAgent: options["owner-agent"], ownerSession: options["owner-session"], ownerCoordinator: options["owner-coordinator"], by: options.by, allowOverlap: options.allowoverlap });
        });
        output({ ok: true, task });
        break;
      case "transition":
        task = mutate(options.state, (current) => transitionTask(current, { taskId: options.task, status: options.status, verifiedBy: options["verified-by"], reason: options.reason, by: options.by, receipt: { summary: options["receipt-summary"], outcome: options["receipt-outcome"], artifactSha256: options["receipt-artifact-sha256"] }, actualArtifactSha256: artifactDigest(current, options.task), allowOverlap: options.allowoverlap }));
        output({ ok: true, task });
        break;
      case "handoff":
        task = mutate(options.state, (current) => addHandoff(current, { taskId: options.task, sourceCoordinator: options["source-coordinator"], targetCoordinator: options["target-coordinator"], question: options.question, evidence: options.evidence, conflict: options.conflict, decisionNeeded: options["decision-needed"], verificationNeed: options["verification-need"] }));
        output({ ok: true, task });
        break;
      case "resolve-handoff":
        task = mutate(options.state, (current) => resolveHandoff(current, { taskId: options.task, handoffId: options.handoff, answer: options.answer }));
        output({ ok: true, task });
        break;
      case "attach-report":
        {
          let reportId = options["report-id"];
          let bytes;
          if (options["report-path"]) {
            const reportPath = path.resolve(options["report-path"]);
            const stateDirectory = fs.realpathSync(path.dirname(path.resolve(options.state)));
            const resolvedReport = fs.realpathSync(reportPath);
            const relative = path.relative(stateDirectory, resolvedReport);
            if (!relative || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("--report-path must resolve to a file inside the coordination state directory.");
            if (path.extname(resolvedReport).toLowerCase() !== ".md") throw new Error("--report-path must name a Markdown report (.md).");
            if (relative.split(path.sep)[0].toLowerCase() === "approvals") throw new Error("--report-path cannot be inside the approvals directory.");
            const descriptor = fs.openSync(resolvedReport, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
            let stat;
            let content;
            try {
              stat = fs.fstatSync(descriptor);
              if (!stat.isFile()) throw new Error("--report-path must name a file.");
              if (stat.size === 0) throw new Error("--report-path must not be empty.");
              if (stat.size > MAX_TEXT_FILE_BYTES) throw new Error(`--report-path is larger than ${MAX_TEXT_FILE_BYTES} bytes.`);
              content = fs.readFileSync(descriptor, "utf8");
            } finally {
              fs.closeSync(descriptor);
            }
            const category = secretLikeCategory(content);
            if (category) throw new Error(`Report contains a ${category} and was rejected.`);
            bytes = stat.size;
            const inferred = path.basename(resolvedReport);
            if (reportId !== undefined && reportId !== inferred) throw new Error("--report-id must match the --report-path filename.");
            reportId = reportId ?? inferred;
          }
          task = mutate(options.state, (current) => attachReport(current, { taskId: options.task, reportId, bytes }));
        }
        output({ ok: true, task });
        break;
      case "brief": {
        const text = textFrom(options, "brief", "brief-file");
        task = mutate(options.state, (current) => setBrief(current, { taskId: options.task, brief: text }));
        output({ ok: true, task });
        break;
      }
      case "brief-check":
      case "handoff-check": {
        // Checks a brief before it is sent, or a handoff when it comes back;
        // no board state is needed.
        const parsed = command === "brief-check"
          ? parseBrief(textFrom(options, "brief", "brief-file"))
          : parseHandoff(textFrom(options, "handoff", "handoff-file"));
        // Past field presence: a Done-when without a command, and referenced files absent from the worktree (when
        // --worktree names it). --no-lint keeps the presence-only check.
        const lint = command === "brief-check" && parsed.ok && !options.nolint
          ? lintBrief(parsed.fields, { fileExists: options.worktree ? (file) => fs.existsSync(path.join(path.resolve(options.worktree), file)) : null })
          : null;
        output({ ok: parsed.ok && (lint ? lint.ok : true), missing: parsed.missing, fields: Object.keys(parsed.fields), ...(lint ? { lint: { errors: lint.errors, warnings: lint.warnings, missingFiles: lint.missingFiles, doneCommands: lint.doneCommands } } : {}) });
        if (!parsed.ok || (lint && !lint.ok)) process.exitCode = 1;
        break;
      }
      case "renew-lease":
        task = mutate(options.state, (current) => renewLease(current, { taskId: options.task, minutes: options.minutes, by: options.by, allowOverlap: options.allowoverlap }));
        output({ ok: true, task });
        break;
      case "add-evidence": {
        const text = textFrom(options, "evidence", "evidence-file");
        task = mutate(options.state, (current) => addEvidence(current, { taskId: options.task, evidence: text }));
        output({ ok: true, task });
        break;
      }
      case "show":
        output({ ok: true, ...showTasks(readState(options.state), options.task, { status: options.status, owner: options.owner }) });
        break;
      case "ready": {
        const state = readState(options.state);
        // A queued card without a lease holds nothing yet; counting it would hide both of two overlapping todo cards.
        const holds = ({ taskId }) => { const other = state.tasks.find((entry) => entry.id === taskId); return other.status !== "todo" || Date.parse(other.leaseUntil || "") > Date.now(); };
        const ready = state.tasks.filter((entry) => entry.status === "todo" && !scopeConflicts(state, entry).some(holds))
          .sort((a, b) => (Number(a.priority ?? 0) - Number(b.priority ?? 0)) || String(a.createdAt).localeCompare(String(b.createdAt)));
        output({ ok: true, tasks: ready, note: "Board schema has no dependency field; todo cards are filtered by active write-scope conflicts." });
        break;
      }
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  }
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
}
