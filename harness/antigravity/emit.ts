// harness/antigravity/emit.ts — the Antigravity per-shell emission plugin.
//
// The unified packager copies core/ -> dist/antigravity/.aidlc/ and runs graph
// compile there, then calls this emit() for the .agents/ shell — Antigravity's
// native workspace customization root:
//   - .agents/hooks.json — Antigravity lifecycle hooks wired to
//     .aidlc/hooks/aidlc-antigravity-adapter.ts (copy) or `aidlc engine adapter
//     antigravity` (native release rewrite). Antigravity invokes hooks with cwd
//     set to `.agents/`, so each command steps up to the project root first.
//   - .agents/rules/aidlc.md — standing workspace rule pointing Antigravity to
//     `.agents/skills/aidlc/SKILL.md` and active-space memory.
//   - .agents/skills/ — the COMPLETE skill tree (orchestrator + generated
//     stage/scope runners + session skills), rendered through
//     aidlc-runner-gen.ts under AIDLC_HARNESS_DIR.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { EmitContext } from "../../scripts/manifest-types.ts";
const HOOK_TIMEOUT_SECONDS = 25;
const COMPOUND_HOOK_TIMEOUT_SECONDS = 45;

function emitHooksJson(harnessDir: string): string {
  const cmd = (target: string): string =>
    `cd .. && bun ${harnessDir}/hooks/aidlc-antigravity-adapter.ts ${target}`;
  const config = {
    "aidlc-lifecycle": {
      SessionStart: [
        {
          type: "command",
          command: cmd("session-start"),
          timeout: HOOK_TIMEOUT_SECONDS,
        },
      ],
      PreInvocation: [
        {
          type: "command",
          command: cmd("pre-invocation"),
          timeout: HOOK_TIMEOUT_SECONDS,
        },
      ],
      PreToolUse: [
        {
          matcher:
            "run_command|write_file|edit_file|replace_file_content|multi_replace_file_content|read_file|view_file|invoke_subagent",
          hooks: [
            {
              type: "command",
              command: cmd("pre-tool-use"),
              timeout: HOOK_TIMEOUT_SECONDS,
            },
          ],
        },
      ],
      PostToolUse: [
        {
          matcher:
            "run_command|write_file|edit_file|replace_file_content|multi_replace_file_content|invoke_subagent",
          hooks: [
            {
              type: "command",
              command: cmd("post-tool-use"),
              timeout: COMPOUND_HOOK_TIMEOUT_SECONDS,
            },
          ],
        },
      ],
      Stop: [
        {
          type: "command",
          command: cmd("stop"),
          timeout: COMPOUND_HOOK_TIMEOUT_SECONDS,
        },
      ],
    },
  };
  return `${JSON.stringify(config, null, 2)}\n`;
}

export default function emit(ctx: EmitContext): void {
  const { coreRoot, harnessRoot, distRoot, harnessDir, substituteToken } = ctx;
  const SHELL = join(distRoot, ".agents");
  const SKILLS_DST = join(SHELL, "skills");

  process.env.AIDLC_HARNESS_DIR = harnessDir;
  process.env.AIDLC_HARNESS_NAME = "antigravity";
  const gen = require(join(distRoot, harnessDir, "tools", "aidlc-runner-gen.ts")) as {
    runnableStages: () => Array<{ slug: string }>;
    renderStageRunner: (node: { slug: string }) => string;
    renderInitRunner: () => string;
    renderComposeRunner: () => string;
    defaultScopeBatch: (
      discovered?: Record<string, { name: string; description: string }>,
    ) => string[];
    discoverScopes: () => Record<string, { name: string; description: string }>;
    renderRunner: (scope: string, description: string) => string;
  };

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir).sort()) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  }

  const emissions: Array<{ path: string; content: () => string }> = [];

  // Rewrite onboarding skill paths from <harnessDir>/skills/ to .agents/skills/.
  for (const onboardingPath of [
    join(distRoot, "AGENTS.md"),
    join(distRoot, harnessDir, "onboarding.md"),
  ]) {
    if (existsSync(onboardingPath)) {
      const current = readFileSync(onboardingPath, "utf-8");
      emissions.push({
        path: onboardingPath,
        content: () => current.replaceAll(`${harnessDir}/skills/`, ".agents/skills/"),
      });
    }
  }

  // Antigravity hook wiring and workspace rule.
  emissions.push({
    path: join(SHELL, "hooks.json"),
    content: () => emitHooksJson(harnessDir),
  });
  emissions.push({
    path: join(SHELL, "rules", "aidlc.md"),
    content: () =>
      substituteToken(readFileSync(join(harnessRoot, "rules", "aidlc.md"), "utf-8")),
  });

  // (a) authored orchestrator skill — token-substituted from harness/antigravity/.
  for (const f of ["SKILL.md", "question-rendering.md", "composer.md", "tables.md"]) {
    emissions.push({
      path: join(SKILLS_DST, "aidlc", f),
      content: () =>
        substituteToken(readFileSync(join(harnessRoot, "skills", "aidlc", f), "utf-8")),
    });
  }

  // (b) generated stage runners + init + compose.
  for (const node of gen.runnableStages()) {
    emissions.push({
      path: join(SKILLS_DST, `aidlc-${node.slug}`, "SKILL.md"),
      content: () => gen.renderStageRunner(node),
    });
  }
  emissions.push({
    path: join(SKILLS_DST, "aidlc-init", "SKILL.md"),
    content: () => gen.renderInitRunner(),
  });
  emissions.push({
    path: join(SKILLS_DST, "aidlc-compose", "SKILL.md"),
    content: () => gen.renderComposeRunner(),
  });

  // (c) default-batch scope runners.
  const scopes = gen.discoverScopes();
  for (const scope of gen.defaultScopeBatch(scopes).filter((s) => s in scopes)) {
    emissions.push({
      path: join(SKILLS_DST, `aidlc-${scope}`, "SKILL.md"),
      content: () => gen.renderRunner(scope, scopes[scope].description),
    });
  }

  // (d) core session skills.
  for (const skill of [
    "aidlc-session-cost",
    "aidlc-replay",
    "aidlc-outcomes-pack",
    "aidlc-knowledge",
    "aidlc-issue-report",
  ]) {
    const srcDir = join(coreRoot, "skills", skill);
    if (!existsSync(srcDir)) continue;
    for (const file of walk(srcDir)) {
      const rel = relative(srcDir, file);
      emissions.push({
        path: join(SKILLS_DST, skill, rel),
        content: () => substituteToken(readFileSync(file, "utf-8")),
      });
    }
  }

  rmSync(SHELL, { recursive: true, force: true });
  for (const { path, content } of emissions) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content(), "utf-8");
  }
}
