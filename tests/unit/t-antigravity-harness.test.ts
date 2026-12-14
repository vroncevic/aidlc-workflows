// t-antigravity-harness: dist/antigravity packaging shape, hook adapter contract,
// and doctor verification.
//
// covers: file:harness/antigravity/manifest.ts, file:harness/antigravity/emit.ts, file:harness/antigravity/hooks/aidlc-antigravity-adapter.ts

import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../harness/fixtures.ts";
import { NATIVE_FIXTURE_SETUP_TIMEOUT_MS } from "../harness/test-budget.ts";

setDefaultTimeout(NATIVE_FIXTURE_SETUP_TIMEOUT_MS);

const DIST_COPY = join(REPO_ROOT, "dist", "antigravity");
const DIST_RELEASE = join(REPO_ROOT, "dist-release", "antigravity");

function runHook(
  projectDir: string,
  target: string,
  payload: Record<string, unknown>,
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync(
    process.execPath,
    [
      "--config=.aidlc/tools/aidlc-bunfig.toml",
      "--no-env-file",
      ".aidlc/hooks/aidlc-antigravity-adapter.ts",
      target,
    ],
    {
      cwd: projectDir,
      input: JSON.stringify(payload),
      encoding: "utf-8",
      env: { ...process.env },
    },
  );
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

describe("antigravity harness", () => {
  test("packages copy and release projections cleanly without opencode artifacts", () => {
    expect(existsSync(join(DIST_COPY, ".aidlc", "tools", "aidlc.ts"))).toBe(true);
    expect(existsSync(join(DIST_COPY, ".aidlc", "hooks", "aidlc-antigravity-adapter.ts"))).toBe(true);
    expect(existsSync(join(DIST_COPY, ".agents", "hooks.json"))).toBe(true);
    expect(existsSync(join(DIST_COPY, ".agents", "rules", "aidlc.md"))).toBe(true);
    expect(existsSync(join(DIST_COPY, ".agents", "skills", "aidlc", "SKILL.md"))).toBe(true);
    expect(existsSync(join(DIST_COPY, "opencode.json"))).toBe(false);

    const harnessMeta = JSON.parse(
      readFileSync(join(DIST_COPY, ".aidlc", "tools", "data", "harness.json"), "utf-8"),
    ) as { distribution?: string; name?: string; harnessDir?: string };
    expect(harnessMeta.distribution).toBe("antigravity");
    expect(harnessMeta.name).toBe("antigravity");
    expect(harnessMeta.harnessDir).toBe(".aidlc");

    const releaseHooks = readFileSync(join(DIST_RELEASE, ".agents", "hooks.json"), "utf-8");
    expect(releaseHooks).toContain("aidlc engine adapter antigravity session-start");
    expect(releaseHooks).not.toContain("bun ");
  });

  test("hook adapter records HUMAN_TURN, blocks unapproved code-generation writes, and passes doctor", () => {
    const dir = mkdtempSync(join(tmpdir(), "aidlc-antigravity-test-"));
    try {
      cpSync(DIST_COPY, dir, { recursive: true });
      const gitInit = spawnSync("git", ["init", "-q"], { cwd: dir, encoding: "utf-8" });
      expect(gitInit.status).toBe(0);

      // 1. SessionStart injects session context
      const startRes = runHook(dir, "session-start", {
        conversationId: "agy-test-conv-1",
        cwd: dir,
        workspacePaths: [dir],
        hookEventName: "SessionStart",
      });
      expect(startRes.status).toBe(0);
      const startJson = JSON.parse(startRes.stdout) as {
        injectSteps?: Array<{ systemMessage?: { systemMessage?: string } }>;
      };
      expect(startJson.injectSteps?.[0]?.systemMessage?.systemMessage).toContain("agy-test-conv-1");

      // 2. PreInvocation invocationNum > 0 is a no-op
      const skippedRes = runHook(dir, "pre-invocation", {
        conversationId: "agy-test-conv-1",
        cwd: dir,
        workspacePaths: [dir],
        hookEventName: "PreInvocation",
        invocationNum: 1,
        initialNumSteps: 1,
        lastUserInput: "ignored",
      });
      expect(skippedRes.status).toBe(0);
      expect(JSON.parse(skippedRes.stdout)).toEqual({});

      // 3. PreInvocation invocationNum === 0 records turn + create express intent
      const firstTurn = runHook(dir, "pre-invocation", {
        conversationId: "agy-test-conv-1",
        cwd: dir,
        workspacePaths: [dir],
        hookEventName: "PreInvocation",
        invocationNum: 0,
        initialNumSteps: 0,
        lastUserInput: "/aidlc express Build a demo CLI",
      });
      expect(firstTurn.status).toBe(0);

      const next1 = spawnSync(
        process.execPath,
        [
          "--config=.aidlc/tools/aidlc-bunfig.toml",
          "--no-env-file",
          ".aidlc/tools/aidlc.ts",
          "engine",
          "orchestrate",
          "next",
          "express",
          "Build a demo CLI",
        ],
        { cwd: dir, encoding: "utf-8", env: { ...process.env } },
      );
      expect(next1.status).toBe(0);
      const next1Json = JSON.parse(next1.stdout) as { message?: string };
      const reqMatch = (next1Json.message ?? "").match(/--request ([0-9a-f]+)/);
      expect(reqMatch).not.toBeNull();

      const create = spawnSync(
        process.execPath,
        [
          "--config=.aidlc/tools/aidlc-bunfig.toml",
          "--no-env-file",
          ".aidlc/tools/aidlc.ts",
          "engine",
          "intent",
          "create",
          "--scope",
          "express",
          "--request",
          reqMatch![1],
          "--label",
          "demo-cli",
        ],
        { cwd: dir, encoding: "utf-8", env: { ...process.env } },
      );
      expect(create.status).toBe(0);

      const setStrict = spawnSync(
        process.execPath,
        [
          "--config=.aidlc/tools/aidlc-bunfig.toml",
          "--no-env-file",
          ".aidlc/tools/aidlc.ts",
          "engine",
          "config",
          "set",
          "guard-policy",
          "strict",
        ],
        { cwd: dir, encoding: "utf-8", env: { ...process.env } },
      );
      expect(setStrict.status).toBe(0);

      // 4. PreInvocation after workflow creation mints HUMAN_TURN in audit shard
      const secondTurn = runHook(dir, "pre-invocation", {
        conversationId: "agy-test-conv-1",
        cwd: dir,
        workspacePaths: [dir],
        hookEventName: "PreInvocation",
        invocationNum: 0,
        initialNumSteps: 2,
        lastUserInput: "Approve",
      });
      expect(secondTurn.status).toBe(0);
      const intentsRoot = join(dir, "aidlc", "spaces", "default", "intents");
      const intentSlug = readFileSync(join(intentsRoot, "active-intent"), "utf-8").trim();
      const intentDir = join(intentsRoot, intentSlug);
      const auditDir = join(intentDir, "audit");
      const auditFiles = spawnSync("ls", [auditDir], { encoding: "utf-8" })
        .stdout.trim()
        .split("\n")
        .filter(Boolean);
      const auditCombined = auditFiles
        .map((f) => readFileSync(join(auditDir, f), "utf-8"))
        .join("\n");
      expect(auditCombined).toContain("**Event**: HUMAN_TURN");

      // 5. Jump to code-generation through the engine; PreToolUse denies unapproved workspace writes
      const enablePlanApproval = spawnSync(
        process.execPath,
        [
          "--config=.aidlc/tools/aidlc-bunfig.toml",
          "--no-env-file",
          ".aidlc/tools/aidlc.ts",
          "engine",
          "config",
          "set",
          "plan-approval",
          "on",
        ],
        { cwd: dir, encoding: "utf-8", env: { ...process.env } },
      );
      expect(enablePlanApproval.status).toBe(0);

      const jumpDir = spawnSync(
        process.execPath,
        [
          "--config=.aidlc/tools/aidlc-bunfig.toml",
          "--no-env-file",
          ".aidlc/tools/aidlc.ts",
          "engine",
          "orchestrate",
          "next",
          "--stage",
          "code-generation",
        ],
        { cwd: dir, encoding: "utf-8", env: { ...process.env } },
      );
      expect(jumpDir.status).toBe(0);

      const denyRes = runHook(dir, "pre-tool-use", {
        conversationId: "agy-test-conv-1",
        cwd: dir,
        workspacePaths: [dir],
        hookEventName: "PreToolUse",
        toolCall: {
          id: "tool-1",
          name: "write_file",
          args: {
            Path: join(dir, "src", "main.cpp"),
            Content: "int main() { return 0; }\n",
          },
        },
      });
      expect(denyRes.status).toBe(0);
      const denyJson = JSON.parse(denyRes.stdout) as { decision?: string; reason?: string };
      expect(denyJson.decision).toBe("deny");
      expect(denyJson.reason).toContain("code-generation-plan.md");

      // 6. Doctor passes cleanly on antigravity install
      const doctor = spawnSync(
        process.execPath,
        [
          "--config=.aidlc/tools/aidlc-bunfig.toml",
          "--no-env-file",
          ".aidlc/tools/aidlc.ts",
          "--doctor",
        ],
        { cwd: dir, encoding: "utf-8", env: { ...process.env } },
      );
      expect(doctor.status).toBe(0);
      expect(doctor.stdout).toContain("Project (.aidlc, Antigravity)");
      expect(doctor.stdout).toContain("0 problems");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
