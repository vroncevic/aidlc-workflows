// harness/antigravity/manifest.ts — the Antigravity distribution row.
//
// Projects the harness-neutral core/ tree into dist/antigravity/.aidlc/ and
// emits Antigravity's native workspace surfaces into .agents/ (skills, rules,
// and hooks.json wired to .aidlc/hooks/aidlc-antigravity-adapter.ts).

import type { HarnessManifest } from "../../scripts/manifest-types.ts";
import onboardingFills from "./onboarding.fills.ts";
import emit from "./emit.ts";

const manifest: HarnessManifest = {
  name: "antigravity",
  productName: "Antigravity",
  configNextStep: "open this folder in Antigravity IDE or Antigravity 2.0, then run `/aidlc --doctor`",
  hookActivation: {
    recovery:
      "Open <folder> as a workspace in Antigravity so `.agents/hooks.json` runs, then send your next message.",
    notRunYet:
      "This is expected before your first Antigravity chat in this workspace. Open <folder> as a workspace in Antigravity so `.agents/hooks.json` fires, then run `/aidlc --doctor` again.",
    agentStep:
      "AI-DLC's Antigravity hooks have not run in this workspace yet. Do not retry and do not ask the " +
      "person to answer again. Show the person this line and end your turn: " +
      '"Open <folder> as a workspace in Antigravity so `.agents/hooks.json` runs, then type <entry> to carry on."',
  },
  newChatStep: { text: "open a new Antigravity conversation, then type <entry>" },
  harnessDir: ".aidlc",
  orchestratorSkillPath: ".agents/skills/aidlc/SKILL.md",
  tierFlavor: "antigravity",
  skipRunnerGen: true,
  rootIntegrations: [
    {
      path: ".gitattributes",
      policy: "managed-block",
      marker: "gitattributes",
      shared: "union",
    },
    {
      path: ".gitignore",
      policy: "managed-block",
      marker: "gitignore",
      shared: "union",
    },
    {
      path: "AGENTS.md",
      policy: "managed-block",
      marker: "agents",
      shared: "identical",
    },
  ],
  coreDirs: [
    { src: "tools", dst: "tools" },
    { src: "aidlc-common", dst: "aidlc-common" },
    { src: "knowledge", dst: "knowledge" },
    { src: "sensors", dst: "sensors" },
    { src: "scopes", dst: "scopes" },
    { src: "agents", dst: "agents" },
    { src: "hooks", dst: "hooks" },
  ],
  harnessFiles: [
    { src: "hooks/aidlc-antigravity-adapter.ts", dst: "hooks/aidlc-antigravity-adapter.ts" },
    { src: "dot-gitignore", dst: ".gitignore", projectRoot: true },
  ],
  onboarding: {
    dst: "AGENTS.md",
    projectRoot: true,
    harnessDst: "onboarding.md",
    fills: onboardingFills,
  },
  rulesRename: null,
  emit,
  plugin: {
    manifestDir: ".agents-plugin",
    kind: "store",
    installRoots: [".agents"],
    hostCatalogue: false,
  },
};

export default manifest;
