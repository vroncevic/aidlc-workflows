---
description: AI-DLC workspace rule for Antigravity
---

# AI-DLC Workflow Integration (Antigravity)

This workspace uses AI-DLC installed under `{{HARNESS_DIR}}/` with Antigravity skills in `.agents/skills/` and lifecycle hooks in `.agents/hooks.json`.

- Whenever the user writes `/aidlc ...`, `aidlc ...`, or asks to start, resume, check, park, or manage an AI-DLC workflow, read and follow `.agents/skills/aidlc/SKILL.md`.
- Always route lifecycle steps through `{{INVOKE}} engine orchestrate next` and `{{INVOKE}} engine orchestrate report`.
- Active space memory and guardrails live under `aidlc/.aidlc-engine/active-memory/{org,team,project}.md` (mirroring `aidlc/spaces/<active-space>/memory/`).
- Never bypass Plan Approval, stage approval gates, or direct state-file transitions.
