// harness/antigravity/onboarding.fills.ts — Antigravity onboarding-doc fills.
// The packager fills core/templates/onboarding-harness.md into
// dist/antigravity/.aidlc/onboarding.md while root AGENTS.md stays neutral,
// identical to the other sharing harnesses.

import type { OnboardingFills } from "../../scripts/onboarding.ts";

const fills: OnboardingFills = {
  invoke: "/aidlc",
  slots: {
    title_block: `# AI-DLC on Antigravity

This project uses AI-DLC (AI-Driven Development Life Cycle) for structured development, running on the **Antigravity harness**. The engine ships in \`.aidlc/\` while Antigravity discovers skills, rules, and lifecycle hooks from \`.agents/\`. Run \`/aidlc\` followed by a scope or project description to begin. Run \`/aidlc --doctor\` to validate your setup, \`/aidlc --version\` to print the framework version, \`/aidlc --stage <slug>\` to jump to a specific stage, \`/aidlc --phase <name>\` to jump to a phase, \`/aidlc --depth <level>\` to override depth, \`/aidlc --test-strategy <level>\` to override test volume, and \`/aidlc --review <class>\` to cap stage reviews (adversarial, advisory, none). Run \`/aidlc compose "<task>"\` to get a plan tailored to that task.`,

    prereq_bullets: `- **Antigravity IDE, Antigravity 2.0, or Antigravity CLI (\`agy\`)**: open the project folder as an active workspace so Antigravity discovers \`.agents/skills/\`, \`.agents/rules/\`, and \`.agents/hooks.json\`.
- **bun**: Required for the CLI tools and hook scripts (tracking progress, writing the decision log, deciding what runs next). Install via \`curl -fsSL https://bun.sh/install | bash\` and ensure \`bun\` is on \`PATH\` (for example via \`~/.local/bin/bun\`).
- **Model/provider**: model access comes with your Antigravity session. Select your Gemini model in Antigravity's model picker; AI-DLC pins no per-agent model overrides here.`,

    prereq_bullets_tail: "",

    agents_note: `On Antigravity the conductor adopts inline personas directly from \`.aidlc/agents/aidlc-<role>-agent.md\` and delegates autonomous stages through \`invoke_subagent\`, with active-stage rules delivered by the \`PreToolUse\` hook.`,

    structure_extra: "",

    sections_before_resumption: `## What's different on this harness

This is the same AI-DLC core that ships to every harness: the same ordered steps, the same approval gates, and the same written record of what was decided, rendered onto Antigravity. On Antigravity:

- Approval gates and questions render as **numbered prose options** (with \`Other\`); the questions FILE with \`[Answer]:\` tags remains the source of truth.
- Hooks ride **\`.agents/hooks.json\`** wired to \`.aidlc/hooks/aidlc-antigravity-adapter.ts\`: \`SessionStart\` injects active workflow context via \`injectSteps\`, \`PreInvocation\` records human turns (\`lastUserInput\`) on \`invocationNum === 0\`, \`PreToolUse\` enforces Plan Approval, State Transition, Review Freeze, Reviewer Scope, and stage-rule delivery (\`decision: "deny"\` / \`overwrite\`), \`PostToolUse\` runs audit logging, sensors, and stage-graph rebuilds, and \`Stop\` enforces forwarding-loop continuation (\`decision: "continue"\`).
- Skills live in **\`.agents/skills/\`** and workspace rules in **\`.agents/rules/aidlc.md\`** plus root **\`AGENTS.md\`**.
- There is **no statusline**; use \`/aidlc --status\` and the progress lines at gates.
- A workflow's \`aidlc/\` workspace tree is harness-neutral: you can collaborate across teammates using Antigravity, GitHub Copilot, Claude Code, Cursor, Codex, Kiro, or opencode on the same repository.
`,

    sections_after_resumption: "",
  },
};

export default fills;
