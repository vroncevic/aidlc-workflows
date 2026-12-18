#!/usr/bin/env bun
// aidlc-antigravity-adapter.ts — the Antigravity lifecycle hook shim (AUTHORED
// shell file; the aidlc-*.ts hook bodies beside it are PACKAGED core,
// byte-shared across every harness).
//
// Antigravity hooks (.agents/hooks.json) deliver camelCase protojson payloads on
// stdin and require strict camelCase protojson responses on stdout:
//   - SessionStart   -> aidlc-session-start.ts (returns {"injectSteps": [...]})
//   - PreInvocation  -> aidlc-record-human-turn.ts on invocationNum === 0
//                       (uses lastUserInput; returns {} or {"injectSteps": [...]})
//   - PreToolUse     -> deliver-stage-rules (invoke_subagent), state-transition-guard,
//                       review-freeze, plan-approval-guard, reviewer-scope
//                       (returns {"decision":"allow"|"deny","reason"?:...,"overwrite"?:...})
//   - PostToolUse    -> write-audit-log, run-sensors, rebuild-stage-graph, log-subagent
//                       (returns {})
//   - Stop           -> aidlc-continue-workflow.ts
//                       (returns {"decision":"allow"|"continue","reason"?:...})
//
// Usage:
//   bun .aidlc/hooks/aidlc-antigravity-adapter.ts <target>
//   aidlc engine adapter antigravity <target>
// where <target> in session-start | pre-invocation | pre-tool-use | post-tool-use | stop

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bunLaunchFlags } from "../tools/aidlc-runtime-paths.ts";

const HOOKS_DIR = dirname(fileURLToPath(import.meta.url));

interface AntigravityToolCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

interface AntigravityHookInput {
  conversationId?: string;
  workspacePaths?: string[];
  transcriptPath?: string;
  artifactDirectoryPath?: string;
  modelName?: string;
  lastUserInput?: string;
  hookEventName?: string;
  cwd?: string;
  toolCall?: AntigravityToolCall;
  stepIdx?: number;
  error?: string;
  invocationNum?: number;
  initialNumSteps?: number;
  executionNum?: number;
  terminationReason?: string;
  fullyIdle?: boolean;
  continuationActive?: boolean;
}

interface CoreHookResult {
  stdout: string;
  stderr: string;
  code: number;
}

function resolveProjectDir(payload: AntigravityHookInput): string {
  const compiled = Boolean(process.env.AIDLC_COMPILED_EXECUTABLE);
  const firstWorkspace = Array.isArray(payload.workspacePaths) ? payload.workspacePaths[0] : undefined;
  const candidates = [
    process.env.AIDLC_PROJECT_DIR,
    payload.cwd,
    firstWorkspace,
    process.cwd(),
    ...(compiled ? [] : [resolve(HOOKS_DIR, "..", "..")]),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0) {
      const abs = isAbsolute(candidate) ? candidate : resolve(process.cwd(), candidate);
      if (
        existsSync(join(abs, ".aidlc", "tools", "data", "harness.json")) ||
        existsSync(join(abs, ".aidlc", "tools", "aidlc.ts")) ||
        existsSync(join(abs, ".agents", "hooks.json")) ||
        existsSync(join(abs, "aidlc", "active-space"))
      ) {
        return abs;
      }
    }
  }
  if (compiled) {
    for (const fallback of [process.env.AIDLC_PROJECT_DIR, payload.cwd, firstWorkspace, process.cwd()]) {
      if (typeof fallback === "string" && fallback.length > 0) {
        return isAbsolute(fallback) ? fallback : resolve(process.cwd(), fallback);
      }
    }
  }
  return resolve(HOOKS_DIR, "..", "..");
}

function runCoreHook(
  projectDir: string,
  hookName: string,
  stdinPayload: Record<string, unknown>,
): CoreHookResult {
  const executable = process.env.AIDLC_COMPILED_EXECUTABLE;
  const entry = join(projectDir, ".aidlc", "tools", "aidlc.ts");
  let command: string[];
  if (executable) {
    command = [executable, "engine", "hook", hookName, "--project-dir", projectDir];
  } else {
    if (!existsSync(entry)) {
      return { stdout: "", stderr: "", code: 0 };
    }
    command = [
      process.execPath,
      ...bunLaunchFlags(),
      entry,
      "engine",
      "hook",
      hookName,
      "--project-dir",
      projectDir,
    ];
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.AIDLC_PROJECT_DIR = projectDir;
  env.CLAUDE_PROJECT_DIR = projectDir;
  env.AIDLC_HARNESS_DIR = ".aidlc";
  env.AIDLC_HARNESS_NAME = "antigravity";

  try {
    const res = Bun.spawnSync(command, {
      cwd: projectDir,
      stdin: Buffer.from(JSON.stringify(stdinPayload), "utf-8"),
      stdout: "pipe",
      stderr: "pipe",
      env,
    });
    return {
      stdout: res.stdout ? Buffer.from(res.stdout).toString("utf-8") : "",
      stderr: res.stderr ? Buffer.from(res.stderr).toString("utf-8") : "",
      code: res.exitCode ?? 0,
    };
  } catch {
    return { stdout: "", stderr: "", code: 0 };
  }
}

function mapTool(toolCall?: AntigravityToolCall): {
  tool_name: string;
  tool_input: Record<string, unknown>;
} {
  const rawName = (toolCall?.name ?? "").trim();
  const args = toolCall?.args ?? {};

  switch (rawName) {
    case "run_command":
      return {
        tool_name: "Bash",
        tool_input: {
          command: typeof args.CommandLine === "string" ? args.CommandLine : "",
        },
      };
    case "write_file":
      return {
        tool_name: "Write",
        tool_input: {
          file_path: typeof args.Path === "string" ? args.Path : "",
          content: typeof args.Content === "string" ? args.Content : "",
        },
      };
    case "edit_file":
    case "replace_file_content":
    case "multi_replace_file_content":
      return {
        tool_name: "Edit",
        tool_input: {
          file_path: typeof args.Path === "string"
            ? args.Path
            : typeof args.TargetFile === "string"
              ? args.TargetFile
              : "",
        },
      };
    case "read_file":
    case "view_file":
      return {
        tool_name: "Read",
        tool_input: {
          file_path: typeof args.Path === "string"
            ? args.Path
            : typeof args.AbsolutePath === "string"
              ? args.AbsolutePath
              : "",
        },
      };
    case "invoke_subagent":
      return {
        tool_name: "Task",
        tool_input: {
          subagent_type: typeof args.TypeName === "string" ? args.TypeName : "",
          prompt: typeof args.Prompt === "string" ? args.Prompt : "",
          description: typeof args.Role === "string" ? args.Role : "",
        },
      };
    default:
      return {
        tool_name: rawName || "Unknown",
        tool_input: args,
      };
  }
}

function safeSessionKey(sessionId: string): string {
  return (sessionId || "default").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
}

function sessionMarkerPath(projectDir: string, sessionId: string): string {
  return join(projectDir, "aidlc", ".aidlc-engine", "sessions", `agy-started-${safeSessionKey(sessionId)}.mark`);
}

function extractAdditionalContext(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as {
      additionalContext?: unknown;
      hookSpecificOutput?: { additionalContext?: unknown };
    };
    if (typeof parsed.hookSpecificOutput?.additionalContext === "string") {
      return parsed.hookSpecificOutput.additionalContext;
    }
    if (typeof parsed.additionalContext === "string") {
      return parsed.additionalContext;
    }
  } catch {
    // Ignore non-JSON advisory output.
  }
  return "";
}

function extractUpdatedPrompt(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      hookSpecificOutput?: { updatedInput?: { prompt?: unknown } };
      updatedInput?: { prompt?: unknown };
    };
    const prompt = parsed.hookSpecificOutput?.updatedInput?.prompt ?? parsed.updatedInput?.prompt;
    return typeof prompt === "string" && prompt.length > 0 ? prompt : null;
  } catch {
    return null;
  }
}

function ensureSessionStarted(projectDir: string, payload: AntigravityHookInput): string {
  const sessionId = payload.conversationId ?? "";
  if (!sessionId) return "";
  const marker = sessionMarkerPath(projectDir, sessionId);
  if (existsSync(marker)) return "";

  const res = runCoreHook(projectDir, "session-start", {
    hook_event_name: "SessionStart",
    session_id: sessionId,
    cwd: projectDir,
    source: "startup",
    transcript_path: payload.transcriptPath ?? "",
  });
  try {
    mkdirSync(dirname(marker), { recursive: true });
    writeFileSync(marker, new Date().toISOString(), "utf-8");
  } catch {
    // Advisory marker only.
  }
  return extractAdditionalContext(res.stdout);
}

function handleSessionStart(projectDir: string, payload: AntigravityHookInput): Record<string, unknown> {
  const ctx = ensureSessionStarted(projectDir, payload);
  if (!ctx) return {};
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: ctx,
        },
      },
    ],
  };
}

function handlePreInvocation(projectDir: string, payload: AntigravityHookInput): Record<string, unknown> {
  // Antigravity fires PreInvocation before every model call in a turn;
  // gate human-turn minting strictly to invocationNum === 0.
  if ((payload.invocationNum ?? 0) !== 0) {
    return {};
  }

  const sessionId = payload.conversationId ?? "";
  const ctx = ensureSessionStarted(projectDir, payload);

  const userPrompt = typeof payload.lastUserInput === "string" ? payload.lastUserInput : "";
  if (userPrompt.length > 0) {
    const dedupFile = join(
      projectDir,
      "aidlc",
      ".aidlc-engine",
      "sessions",
      `agy-turn-${safeSessionKey(sessionId)}.txt`,
    );
    const sig = `${payload.initialNumSteps ?? 0}:${userPrompt}`;
    let alreadyRecorded = false;
    try {
      if (existsSync(dedupFile) && readFileSync(dedupFile, "utf-8") === sig) {
        alreadyRecorded = true;
      }
    } catch {
      alreadyRecorded = false;
    }
    if (!alreadyRecorded) {
      runCoreHook(projectDir, "record-human-turn", {
        hook_event_name: "UserPromptSubmit",
        session_id: sessionId,
        cwd: projectDir,
        prompt: userPrompt,
        transcript_path: payload.transcriptPath ?? "",
      });
      try {
        mkdirSync(dirname(dedupFile), { recursive: true });
        writeFileSync(dedupFile, sig, "utf-8");
      } catch {
        // Advisory cache only.
      }
    }
  }

  if (ctx) {
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: ctx,
          },
        },
      ],
    };
  }
  return {};
}

function handlePreToolUse(projectDir: string, payload: AntigravityHookInput): Record<string, unknown> {
  const sessionId = payload.conversationId ?? "";
  const { tool_name, tool_input } = mapTool(payload.toolCall);
  const coreInput: Record<string, unknown> = {
    hook_event_name: "PreToolUse",
    session_id: sessionId,
    cwd: projectDir,
    tool_name,
    tool_input,
    tool_use_id: payload.toolCall?.id ?? "",
  };

  let overwritePrompt: string | null = null;

  if (tool_name === "Task") {
    const deliverRes = runCoreHook(projectDir, "deliver-stage-rules", coreInput);
    if (deliverRes.code === 2) {
      return {
        decision: "deny",
        reason: deliverRes.stderr.trim() || "Blocked by AI-DLC stage-rule delivery guard.",
      };
    }
    overwritePrompt = extractUpdatedPrompt(deliverRes.stdout);
  }

  const guards: string[] = [];
  if (tool_name === "Bash") {
    guards.push("state-transition-guard", "review-freeze", "plan-approval-guard");
  } else if (tool_name === "Write" || tool_name === "Edit") {
    guards.push("state-transition-guard", "review-freeze", "plan-approval-guard");
  } else if (tool_name === "Task") {
    guards.push("plan-approval-guard");
  } else if (tool_name === "Read") {
    guards.push("reviewer-scope");
  }

  for (const guard of guards) {
    const res = runCoreHook(projectDir, guard, coreInput);
    if (res.code === 2) {
      return {
        decision: "deny",
        reason: res.stderr.trim() || `Blocked by AI-DLC guard (${guard}).`,
      };
    }
  }

  if (overwritePrompt !== null) {
    return {
      decision: "allow",
      overwrite: {
        Prompt: overwritePrompt,
      },
    };
  }
  return { decision: "allow" };
}

function handlePostToolUse(projectDir: string, payload: AntigravityHookInput): Record<string, unknown> {
  const sessionId = payload.conversationId ?? "";
  const { tool_name, tool_input } = mapTool(payload.toolCall);
  const coreInput: Record<string, unknown> = {
    hook_event_name: "PostToolUse",
    session_id: sessionId,
    cwd: projectDir,
    tool_name,
    tool_input,
    tool_use_id: payload.toolCall?.id ?? "",
    tool_response: payload.error ? { error: payload.error } : {},
  };

  if (tool_name === "Write" || tool_name === "Edit") {
    runCoreHook(projectDir, "write-audit-log", coreInput);
    const filePath = typeof tool_input.file_path === "string" ? tool_input.file_path : "";
    if (filePath && existsSync(filePath)) {
      runCoreHook(projectDir, "run-sensors", coreInput);
    }
  } else if (tool_name === "Bash") {
    runCoreHook(projectDir, "rebuild-stage-graph", coreInput);
  } else if (tool_name === "Task") {
    runCoreHook(projectDir, "log-subagent", {
      ...coreInput,
      hook_event_name: "SubagentStop",
    });
  }

  return {};
}

function handleStop(projectDir: string, payload: AntigravityHookInput): Record<string, unknown> {
  if (payload.continuationActive) {
    return { decision: "allow" };
  }
  if (payload.terminationReason && payload.terminationReason !== "NO_TOOL_CALL") {
    return { decision: "allow" };
  }

  const res = runCoreHook(projectDir, "continue-workflow", {
    hook_event_name: "Stop",
    session_id: payload.conversationId ?? "",
    cwd: projectDir,
    stop_hook_active: Boolean(payload.continuationActive),
  });

  const trimmed = res.stdout.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { decision?: string; reason?: string };
      if (parsed.decision === "block") {
        return {
          decision: "continue",
          reason: parsed.reason ?? "AI-DLC is carrying on with the active workflow.",
        };
      }
    } catch {
      // Fail open on unparseable output.
    }
  }

  return { decision: "allow" };
}

export async function run(
  target: string,
  input: string,
  _extraArgs: string[] = [],
): Promise<number> {
  let payload: AntigravityHookInput = {};
  if (input.trim().length > 0) {
    try {
      payload = JSON.parse(input) as AntigravityHookInput;
    } catch {
      payload = {};
    }
  }

  const projectDir = resolveProjectDir(payload);
  let out: Record<string, unknown> = {};

  switch (target) {
    case "session-start":
      out = handleSessionStart(projectDir, payload);
      break;
    case "pre-invocation":
      out = handlePreInvocation(projectDir, payload);
      break;
    case "pre-tool-use":
      out = handlePreToolUse(projectDir, payload);
      break;
    case "post-tool-use":
      out = handlePostToolUse(projectDir, payload);
      break;
    case "stop":
      out = handleStop(projectDir, payload);
      break;
    default:
      out = {};
      break;
  }

  process.stdout.write(`${JSON.stringify(out)}\n`);
  return 0;
}

if (import.meta.main) {
  const target = process.argv[2] ?? "";
  const extraArgs = process.argv.slice(3);
  const rawInput = process.stdin.isTTY ? "" : await Bun.stdin.text();
  process.exit(await run(target, rawInput, extraArgs));
}
