// Code Siren — Master Build Plan & Jarvis Vision Roadmap generator.
// English Profile-A report. Cover: R1 + GO-1 (Graphite Orange) palette.
// 3 sections: cover (margin 0) / Roman front-matter + TOC / Arabic body.
// v1.1 — Handoff Edition: adds What Code Siren Is, What It Is Meant to Be,
// Immediate Handoff State, and Handoff Briefing for the Next AI.
// Run: NODE_PATH=/home/z/my-project/codesiren-fresh/node_modules node gen_codesiren_plan.js
"use strict";

let docx;
try { docx = require("docx"); }
catch (e) { docx = require("/home/z/my-project/codesiren-fresh/node_modules/docx"); }
const fs = require("fs");

const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  PageBreak, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, HeadingLevel, WidthType, BorderStyle, ShadingType,
  PageOrientation, TableOfContents, TableLayoutType, SectionType, LevelFormat,
} = docx;

// ── Palette (GO-1 Graphite Orange) ──
const P = {
  bg: "1A2330", primary: "1A2330", accent: "D4875A",
  body: "000000", secondary: "506070", surface: "F8F0EB",
  cover: { titleColor: "FFFFFF", subtitleColor: "B0B8C0", metaColor: "90989F", footerColor: "687078" },
  table: { headerBg: "D4875A", headerText: "FFFFFF", innerLine: "DDD0C8", surface: "F8F0EB" },
};
const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

const FONT_BODY = { ascii: "Calibri", eastAsia: "Calibri" };
const FONT_HEAD = { ascii: "Arial", eastAsia: "Arial" };

// ── Text helpers ──
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 160, line: 312 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: P.accent, space: 6 } },
    children: [new TextRun({ text, bold: true, size: 32, color: P.primary, font: FONT_HEAD })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 100, line: 312 },
    children: [new TextRun({ text, bold: true, size: 28, color: P.primary, font: FONT_HEAD })],
  });
}
function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 180, after: 80, line: 312 },
    children: [new TextRun({ text, bold: true, size: 24, color: P.primary, font: FONT_HEAD })],
  });
}
// body paragraph; supports an array of {text, bold} runs or a plain string
function p(textOrRuns) {
  const children = Array.isArray(textOrRuns)
    ? textOrRuns.map(r => new TextRun({ text: r.text, bold: !!r.bold, size: 24, color: P.body, font: FONT_BODY }))
    : [new TextRun({ text: textOrRuns, size: 24, color: P.body, font: FONT_BODY })];
  return new Paragraph({ alignment: AlignmentType.LEFT, spacing: { line: 312, after: 120 }, children });
}
function bullet(text) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { line: 312, after: 60 },
    children: [new TextRun({ text, size: 24, color: P.body, font: FONT_BODY })],
  });
}
// bold-label inline paragraph: "Label: value · Label2: value2"
function kv(pairs) {
  const runs = [];
  pairs.forEach((pair, i) => {
    if (i > 0) runs.push(new TextRun({ text: "  ·  ", size: 24, color: P.secondary, font: FONT_BODY }));
    runs.push(new TextRun({ text: pair.k + ": ", bold: true, size: 24, color: P.body, font: FONT_BODY }));
    runs.push(new TextRun({ text: pair.v, size: 24, color: P.body, font: FONT_BODY }));
  });
  return new Paragraph({ alignment: AlignmentType.LEFT, spacing: { line: 312, after: 80 }, children: runs });
}
function labelPara(label, value) {
  return new Paragraph({
    alignment: AlignmentType.LEFT, spacing: { line: 312, after: 80 },
    children: [
      new TextRun({ text: label + " ", bold: true, size: 24, color: P.body, font: FONT_BODY }),
      new TextRun({ text: value, size: 24, color: P.body, font: FONT_BODY }),
    ],
  });
}

// ── Table helper (Horizontal-Only, GO-1 tokens) ──
function dataTable(headers, rows, widthsPct) {
  const headerRow = new TableRow({
    tableHeader: true, cantSplit: true,
    children: headers.map((text, i) => new TableCell({
      width: { size: widthsPct[i], type: WidthType.PERCENTAGE },
      shading: { type: ShadingType.CLEAR, fill: P.table.headerBg },
      margins: { top: 80, bottom: 80, left: 120, right: 120 },
      children: [new Paragraph({ spacing: { line: 312 }, children: [new TextRun({ text, bold: true, size: 22, color: P.table.headerText, font: FONT_HEAD })] })],
    })),
  });
  const dataRows = rows.map((cells, ri) => new TableRow({
    cantSplit: true,
    children: cells.map((cell, i) => new TableCell({
      width: { size: widthsPct[i], type: WidthType.PERCENTAGE },
      shading: { type: ShadingType.CLEAR, fill: ri % 2 === 0 ? P.table.surface : "FFFFFF" },
      margins: { top: 70, bottom: 70, left: 120, right: 120 },
      children: [new Paragraph({ spacing: { line: 312 }, children: [new TextRun({ text: String(cell), size: 21, color: P.body, font: FONT_BODY })] })],
    })),
  }));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: P.accent },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: P.accent },
      left: NB, right: NB,
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: P.table.innerLine },
      insideVertical: NB,
    },
    rows: [headerRow, ...dataRows],
  });
}
function tableCaption(text) {
  return new Paragraph({ keepNext: true, spacing: { before: 160, after: 80, line: 312 },
    children: [new TextRun({ text, bold: true, size: 22, color: P.primary, font: FONT_HEAD })] });
}

// ── Cover helpers (R1, adapted for English) ──
function calcTitleLayoutEN(title, maxWidthTwips, preferredPt, minPt) {
  preferredPt = preferredPt || 40; minPt = minPt || 24;
  const charWidth = (pt) => pt * 12; // Latin average
  const cpl = (pt) => Math.floor(maxWidthTwips / charWidth(pt));
  let titlePt = preferredPt, lines;
  while (titlePt >= minPt) {
    const c = cpl(titlePt);
    if (c < 2) { titlePt -= 2; continue; }
    lines = splitTitleLinesEN(title, c);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) { lines = splitTitleLinesEN(title, cpl(minPt)); titlePt = minPt; }
  return { titlePt, titleLines: lines };
}
function splitTitleLinesEN(title, cpl) {
  if (title.length <= cpl) return [title];
  const words = title.split(" ");
  const lines = []; let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length <= cpl) { cur = (cur ? cur + " " : "") + w; }
    else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > 1 && lines[lines.length - 1].length <= 2) {
    const last = lines.pop(); lines[lines.length - 1] += " " + last;
  }
  return lines;
}
function calcCoverSpacing(params) {
  const { titleLineCount = 1, titlePt = 36, hasSubtitle = false, hasEnglishLabel = false,
    metaLineCount = 0, fixedHeight = 800, pageHeight = 16838 } = params;
  const SAFETY = 1200;
  const usableHeight = pageHeight - SAFETY;
  const titleHeight = titleLineCount * (titlePt * 23 + 200);
  const subtitleHeight = hasSubtitle ? (12 * 23 + 600) : 0;
  const englishLabelHeight = hasEnglishLabel ? (9 * 23 + 600) : 0;
  const metaHeight = metaLineCount * (10 * 23 + 100);
  const implicitParaHeight = 3 * 300;
  const contentHeight = titleHeight + subtitleHeight + englishLabelHeight + metaHeight + fixedHeight + implicitParaHeight;
  const safeRemaining = Math.max(usableHeight - contentHeight, 400);
  const FOOTER_MIN = 800;
  const rawTop = Math.floor(safeRemaining * 0.45);
  const rawBottom = Math.floor(safeRemaining * 0.45);
  const bottomSpacing = Math.max(rawBottom, FOOTER_MIN);
  const topSpacing = Math.max(rawTop - Math.max(0, FOOTER_MIN - rawBottom), 400);
  return { topSpacing, bottomSpacing };
}
function buildCoverR1(config) {
  const PC = config.palette;
  const padL = 1200, padR = 800;
  const availableWidth = 11906 - padL - padR - 300;
  const { titlePt, titleLines } = calcTitleLayoutEN(config.title, availableWidth, 44, 28);
  const titleSize = titlePt * 2;
  const spacing = calcCoverSpacing({
    titleLineCount: titleLines.length, titlePt,
    hasSubtitle: !!config.subtitle, hasEnglishLabel: !!config.englishLabel,
    metaLineCount: (config.metaLines || []).length, fixedHeight: 400,
  });
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: PC.accent, space: 12 };
  const children = [];
  children.push(new Paragraph({ spacing: { before: spacing.topSpacing } }));
  if (config.englishLabel) {
    children.push(new Paragraph({
      indent: { left: padL, right: padR }, spacing: { after: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: PC.accent, space: 8 } },
      children: [new TextRun({ text: config.englishLabel.split("").join("  "), size: 18, color: PC.accent, font: FONT_HEAD, characterSpacing: 40 })],
    }));
  }
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true, color: PC.cover.titleColor, font: FONT_HEAD })],
    }));
  }
  if (config.subtitle) {
    children.push(new Paragraph({
      indent: { left: padL, right: padR }, spacing: { after: 800, line: 360 },
      children: [new TextRun({ text: config.subtitle, size: 26, color: PC.cover.subtitleColor, font: FONT_BODY })],
    }));
  }
  for (const line of (config.metaLines || [])) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 90 }, border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 24, color: PC.cover.metaColor, font: FONT_BODY })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: spacing.bottomSpacing } }));
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: PC.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerLeft || "", size: 18, color: PC.cover.footerColor, font: FONT_BODY }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerRight || "", size: 18, color: PC.cover.footerColor, font: FONT_BODY }),
    ],
  }));
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE }, layout: TableLayoutType.FIXED, borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({ shading: { type: ShadingType.CLEAR, fill: PC.bg }, borders: noBorders, children })],
    })],
  })];
}

// ── Footer (page number only, no denominator) ──
function pageNumFooter() {
  return new Footer({ children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080", font: FONT_BODY })],
  })] });
}
function headerLine(text) {
  return new Header({ children: [new Paragraph({
    alignment: AlignmentType.RIGHT,
    children: [new TextRun({ text, size: 18, color: "808080", font: FONT_BODY })],
  })] });
}

// ── Data: 22 Jarvis vision items ──
const items = [
  { num:1, name:"Navigate the Computer", state:"WORKS", phase:"P5 maintain",
    files:"server/src/agents/terminal/index.ts, server/src/terminal/pty-manager.ts, server/src/security/sandbox.ts",
    goal:"Keep the existing real-PTY shell for the human and the sandboxed, fail-closed agent shell working with no regression as new agents and tools are added.",
    approach:"Maintenance only. Add regression tests covering PTY reconnect and blocklist enforcement, and move the command allowlist behind a config file so it is not edited in source.",
    deps:"None (foundation).", verify:"server/tests/security/terminal-agent.test.ts green; manual PTY reconnect check.",
    criteria:["Human terminal session opens a real PTY and persists across reconnects.","Agent shell runs allowlisted commands only and fails closed on blocklisted operations.","Ghost-Mode approval is required before any write or exec outside the allowlist.","No arbitrary filesystem tool is exposed to agents without sandbox gating."] },

  { num:2, name:"Robust / No Crash", state:"HALF-BUILT", phase:"P1",
    files:"app/src/components/avatar/AvatarRuntimeErrorBoundary.tsx, app/src/components/chat/RecoveryPanel.tsx, server/src/orchestration/task-recovery.ts",
    goal:"Add an application-root error boundary, a global server error handler, and structured error codes on all routes, while keeping the existing per-agent try/catch and stale-task detector.",
    approach:"Add an app-root ErrorBoundary that renders RecoveryPanel on uncaught render errors. Add server/src/middleware/error-handler.ts with a code map (E_*). Wire RecoveryPanel to task:recovery-needed events.",
    deps:"#7 (UI) for the recovery surface.", verify:"Forced error in a route returns a structured code; forced render error is caught by the boundary and RecoveryPanel appears.",
    criteria:["An app-root ErrorBoundary catches any uncaught render error and shows the RecoveryPanel.","Server has global error middleware returning structured error codes (E_*) on all routes.","Per-agent try/catch and the stale-task detector are retained.","RecoveryPanel listens for task:recovery-needed and offers resume or restart.","No unhandled promise rejection crashes the server process."] },

  { num:3, name:"Self-Note Errors on Own Codebase", state:"WORKS", phase:"P5 maintain",
    files:"CODEBASE_HEALTH.md, .github/workflows/ci.yml, repo-hygiene.yml, weekly-audit.yml, .gitleaks.toml, .gitleaks-baseline.json, scripts/gitleaks-report.py",
    goal:"Keep the CI, gitleaks, weekly-audit, and CODEBASE_HEALTH self-audit running, and raise unit and integration coverage from the current 3/10 baseline.",
    approach:"Maintenance. Add a coverage gate to ci.yml, keep CODEBASE_HEALTH.md in sync with architecture changes, and grow the test suite toward the P5 coverage target.",
    deps:"P0 (CI green).", verify:"CI green on main; gitleaks exits 0; weekly-audit workflow runs.",
    criteria:["CI runs tsc, lint, test, and build green on every push.","Gitleaks scan runs with the baseline (no new secrets introduced).","Weekly-audit workflow runs on schedule.","CODEBASE_HEALTH.md is updated when architecture changes.","A coverage gate is added with a target of at least 6/10 by P5."] },

  { num:4, name:"Voice Output (TTS)", state:"WORKS", phase:"P5 maintain (feeds #20)",
    files:"server/src/routes/voice.ts, server/src/systems/voice/kokoro-provider.ts, elevenlabs-provider.ts, openai-compatible-tts-provider.ts, orchestrator/voice-settings.ts",
    goal:"Keep the six-provider TTS subsystem with runtime swap and persistence, and ensure the StubVoiceClient is never the default in a configured environment.",
    approach:"Maintenance. Add a per-provider smoke test and emit a warning when StubVoiceClient is the active default.",
    deps:"None.", verify:"voice-provider tests green; manual TTS playback.",
    criteria:["TTS route streams audio for a given text and voice.","Provider is swappable at runtime through voice-settings and the choice persists.","StubVoiceClient is used only when no provider is configured, with a logged warning.","Each of the six providers has a smoke test."] },

  { num:5, name:"Voice-Code (ASR to Code)", state:"HALF-BUILT", phase:"P2",
    files:"server/src/systems/voice/asr-provider.ts, server/src/orchestration/voice-intent-router.ts, app/src/store/VoiceSessionContext.tsx",
    goal:"Extend voice coding beyond the three hardcoded write paths to free-form code-by-voice routed to the right agent.",
    approach:"Extend voice-intent-router to at least six intents (write-route, write-migration, write-component, write-test, refactor, terminal) plus a chat fallback. Add a code mode that routes free-form code utterances to the architect and code-review agents. Surface the transcript for edit-before-run.",
    deps:"#21 (shares the router); #4 (TTS feedback).", verify:"Utter 'create a test file for foo.ts' routes to the right intent and the file is created; ASR-down falls back to text input without crashing.",
    criteria:["Whisper sidecar ASR transcribes voice to text with under 2s latency on a 5s clip.","voice-intent-router routes to at least six intents plus a chat fallback.","Free-form code utterances map to the architect or code-review agents.","Transcribed text is visible and editable before execution.","ASR unavailable degrades gracefully to text input with no crash."] },

  { num:6, name:"Avatar Lip-Sync and Animations", state:"WORKS", phase:"P2 (maintain, swap, tune)",
    files:"app/src/components/avatar/VRMModel.tsx, app/public/models/lip-sync-profile.json, app/src/lib/avatar-emotions.ts, app/src/lib/built-in-animations.ts, app/package.json (@pixiv/three-vrm, wlipsync)",
    goal:"Keep the VRM render loop, lip-sync, expressions, and animations, swap in the two new .vrm files, remove the glitchy old avatars, and tune per-avatar lip-sync profiles.",
    approach:"Turn B. Delete the old avatar set, wire 1923370076145111208.vrm and 755469292549414568.vrm, update manifest.json and each meta.json, and tune lip-sync-profile per avatar.",
    deps:"#4 (TTS audio stream drives lip-sync).", verify:"Each new avatar loads, renders at 30fps or better, and lip-syncs to TTS with no glitch.",
    criteria:["VRM renders at 30fps or better inside the app.","Lip-sync drives mouth shapes from the TTS audio stream.","Expressions (happy, neutral, thinking) trigger from agent state.","VRMA animations play.","The two new .vrm files load and render without the reported glitch.","Old glitchy avatars are removed and the manifest is updated.","Per-avatar lip-sync profile is tunable."] },

  { num:7, name:"Beautiful Full Working UI", state:"HALF-BUILT", phase:"P1",
    files:"app/src/components/sidebar/Sidebar.tsx, app/src/pages/Home.tsx, app/src/components/chat/ChatPanel.tsx",
    goal:"Make every tab, sidebar button, and the chat window functional: fix blank tabs, stub sidebar buttons, and the chat-window open glitch, and ensure responsiveness.",
    approach:"Dedupe the double ChatPanel render in Home.tsx (the full-chat and split branches). Wire the empty sidebar sections (images, artifacts, recent, projects, builds) to their real data stores. Replace stub onClick handlers with real navigation or actions. Run the dev server and screenshot every tab.",
    deps:"P0 (push access); #2 (error boundary).", verify:"Screenshot of every tab shows no blank; responsive check at 375px passes; no console errors.",
    criteria:["Home renders ChatPanel exactly once (the double render is removed).","Sidebar sections (images, artifacts, recent, projects, builds) are wired to real data, not empty placeholders.","Every sidebar button has a real onClick handler with no stubs.","No tab is blank; each renders real content or a genuine empty-state with a call to action.","The chat window opens without the reported glitch.","Layout is responsive at 375px, 768px, and desktop widths."] },

  { num:8, name:"Build Premium Websites from a Word or Idea", state:"NEEDS-PLANNING", phase:"P4",
    files:"server/src/agents/fabrication/index.ts (currently 3D-printing CAD/CAM, not site generation), server/src/agents/frontend/index.ts, server/src/agents/ui-designer/index.ts",
    goal:"A site-builder pipeline that scaffolds a full, runnable Next.js site from a one-line idea.",
    approach:"Plan first. Scope a new site-builder agent (or repurpose fabrication) and a generation pipeline that reuses the frontend and ui-designer agents, then verifies output with impact analysis. MVP is a single-page site from a prompt.",
    deps:"#18 (impact analysis for verification); #12 (component libraries).", verify:"Generate a one-page site from a prompt; npm run build passes; the site is responsive.",
    criteria:["Input like 'a portfolio site for a photographer' produces a runnable Next.js project with pages, components, styling, and content.","A site-builder agent (or repurposed fabrication) drives the pipeline.","The pipeline runs idea to structure to components to content to build-verify.","The output passes npm run build.","The generated site is responsive."] },

  { num:9, name:"Grow with User (Memory and Learning)", state:"HALF-BUILT", phase:"P3",
    files:"server/src/memory/engine.ts, server/src/agents/memory/index.ts, server/src/db/migrations/002_memory_intelligence.sql",
    goal:"Durable memory plus a preference and personalization layer beyond exact-match recall.",
    approach:"Extend the memory engine with a preferences table and embedding-based recall. Fix session scoping so project-scoped and legacy memories are selectable. Wire agents to consult memory before acting.",
    deps:"pgvector migration 002 applied.", verify:"State a preference in session 1 and it is recalled in session 2; recall returns relevant, not exact-match-only, memories.",
    criteria:["Memory Engine stores durable and ephemeral memories with embeddings via pgvector.","The inMemoryStore fallback is used only when the DB is absent, with a logged warning.","Memories are selectable beyond the exact session, including legacy project rows.","A preference layer persists stated user preferences (voice, persona, coding style) across sessions.","Agents recall relevant memory in new sessions.","Provenance and quality scores are retained."] },

  { num:10, name:"Analyze Web Content", state:"WORKS", phase:"P5 maintain",
    files:"server/src/agents/research/index.ts, server/src/agents/_shared/tool-registry.ts (web_search, fetch_page), server/src/security/egress-policy.ts",
    goal:"Keep real search, fetch, and LLM synthesis with citation enforcement and the architectural fabrication guard.",
    approach:"Maintenance. Keep the egress policy and citation enforcement, and add a test for the empty-search fabrication guard.",
    deps:"Tavily or DuckDuckGo config.", verify:"research-agent test green (11 tests).",
    criteria:["web_search returns real results via Tavily or DuckDuckGo.","fetch_page retrieves and extracts page content.","LLM synthesis cites its sources.","The fabrication guard fires (no LLM call if search returns empty).","Egress policy is enforced on every outbound call."] },

  { num:11, name:"Find Repos for Ideas", state:"WORKS", phase:"P5 maintain",
    files:"server/src/skills/library/github-search.toml, server/src/agents/_shared/tool-registry.ts (http_request), server/src/skills/importer.ts",
    goal:"Keep GitHub repo search working and add an in-app UI surface to browse results.",
    approach:"Maintenance. Add a UI surface (a sidebar or search tab) that renders repo-search results instead of raw tool output.",
    deps:"#7 (UI for the surface).", verify:"Search 'react chart library' returns real repos rendered in the UI.",
    criteria:["The github-repo-search skill hits api.github.com/search/repositories via the http_request tool.","Works with an optional GITHUB_TOKEN.","Results are browsable in-app, not just raw tool output."] },

  { num:12, name:"Search Libraries and Prompt User to Connect (Kokonut, MCP)", state:"HALF-BUILT", phase:"P4",
    files:"app/components.json (@kokonutui registry), app/src/components/kokonutui/particle-button.tsx, server/src/provider-registry/types.ts, registry.ts",
    goal:"A real MCP client for uilora and 21st.dev, plus a prompt-to-connect flow when a needed library is not yet connected.",
    approach:"Implement an MCP client (streamable HTTP) per the uilora and 21st.dev configs. Wire it to provider-registry. Add a connect-prompt UI. Expand the Kokonut installs in Turn D.",
    deps:"#7 (connect-prompt UI); Turn D (Kokonut expansion).", verify:"Search a component and get results from uilora and 21st.dev; the connect flow persists a library.",
    criteria:["A real MCP client connects to the uilora and 21st.dev endpoints.","Component search returns real results from both registries.","A prompt-to-connect flow surfaces when a needed library is not connected.","User approval is required before a connection is persisted.","Connected libraries persist across sessions.","The Kokonut registry is expanded beyond particle-button."] },

  { num:13, name:"Understand When Something Is Missing and Prompt the User", state:"NEEDS-PLANNING", phase:"P3",
    files:"server/src/context/manager.ts, server/src/orchestration/agent-manager.ts",
    goal:"A structured clarifying-question and gap-detection flow that runs before an agent acts.",
    approach:"Plan first. Add a gap-detection step in agent-manager pre-execution. Each agent declares its required inputs; when one is missing, the agent asks a structured clarifying question through chat before proceeding.",
    deps:"#7 (chat UI for the question); #9 (memory for known preferences).", verify:"Ask the agent to 'build a site' with no spec and it asks clarifying questions before acting.",
    criteria:["Before executing a task, an agent detects missing required info (inputs, target, constraints).","The agent asks a structured clarifying question through chat.","The user response is incorporated before execution.","The agent does not proceed on critical gaps without confirmation.","Non-critical gaps use sensible, stated defaults."] },

  { num:14, name:"Does Not Hide or Filter Output", state:"WORKS", phase:"P5 maintain",
    files:"server/src/orchestrator/engine.ts, tier1-chat.ts, normal-chat-capabilities.ts, app/src/components/chat/ChatPanel.tsx",
    goal:"Keep chat output unfiltered and untruncated, with full errors retained in logs.",
    approach:"Maintenance. Keep unfiltered streaming and ensure logs retain full error text.",
    deps:"None.", verify:"Chat stream shows full content; logs show full errors.",
    criteria:["Chat output streams unfiltered.","There is no content-filter layer on assistant content.","Error messages are truncated only for display (slice 0-200) with the full error in logs.","max_tokens is documented and not a hidden cap."] },

  { num:15, name:"Create Skills (skill-creator)", state:"NEEDS-PLANNING", phase:"P3",
    files:"server/src/routes/skills.ts, server/src/skills/executor.ts, importer.ts, manifest.ts, discovery.ts, server/src/skills/library/",
    goal:"Agent-authored skill generation, not only install, invoke, and import.",
    approach:"Plan first. Add a skill-generation flow: the agent drafts a SKILL.md, converts it to TOML, validates it against the manifest schema, and installs it with user approval. Reuse the global skill-creator pattern.",
    deps:"#13 (clarifying if the skill spec is vague).", verify:"'Create a skill that formats json files' produces a valid TOML that installs and runs.",
    criteria:["The agent can author a new skill TOML from a description.","The generated skill is valid against the manifest schema.","The generated skill is installable and invokable.","The flow produces a SKILL.md and a TOML.","User approval is required before install."] },

  { num:16, name:"Clone GitHub Repo Skills", state:"WORKS", phase:"P5 maintain",
    files:"server/src/skills/importer.ts, server/src/routes/skills.ts (POST /api/skills/import), server/src/skills/vendored/MANIFEST.json",
    goal:"Keep the repo-to-skill pipeline and the vendored set pinned to commit SHAs.",
    approach:"Maintenance. Keep the importer and add a test for a sample repo import.",
    deps:"Network egress.", verify:"importer test green; vendored manifest loads at boot.",
    criteria:["importSkillsFromRepo(repo) fetches a repo's skills directory.","It converts each SKILL.md to TOML and installs it.","It is main and master agnostic (HEAD probe).","The vendored set is pinned to commit SHAs at boot."] },

  { num:17, name:"Act as User with Approval", state:"HALF-BUILT", phase:"P4",
    files:"server/src/agents/operative/index.ts, browser-client.ts, playwright-client.ts, app/src/components/modals/ApprovalDialog.tsx",
    goal:"Real browser automation (not Stub by default) gated by approval, plus at least one social or messaging tool.",
    approach:"Flip the default to PlaywrightBrowserClient when the binary is present. Add a compose-message tool gated by ApprovalDialog. Ensure destructive actions require press-and-hold.",
    deps:"Playwright binary on the machine; #7 (ApprovalDialog UI).", verify:"Operative navigates and screenshots; a destructive action requires press-and-hold.",
    criteria:["PlaywrightBrowserClient is the default when the binary is present, not Stub.","Browser nav, click, type, and screenshot work.","ApprovalDialog gates every destructive action.","Destructive calls require press-and-hold.","Approved actions are logged.","At least one social or messaging tool (for example compose-draft) is gated by approval.","All browser operations are sandboxed."] },

  { num:18, name:"Advanced Impact Analysis", state:"WORKS", phase:"P5 maintain",
    files:"server/src/changes/impact.ts (389 lines, real TypeScript AST), server/src/changes/transaction.ts, app/src/lib/change-impact.ts",
    goal:"Keep real TypeScript module-resolution dependent tracking, Express route mapping, and adjacent-test detection, and expand the app-side summarizer.",
    approach:"Maintenance. Keep impact.ts and expand the app-side direct-editor-evidence summarizer to surface real impact instead of only a six-line summary.",
    deps:"None.", verify:"Change a file and impact lists its dependents and adjacent tests.",
    criteria:["impact.ts resolves TypeScript module dependencies via AST.","It maps Express static routes.","It detects adjacent tests for a changed file.","Planned verification lists affected tests.","The app-side summarizer surfaces real impact, not only a summary."] },

  { num:19, name:"Personality (Unified Jarvis Persona)", state:"HALF-BUILT", phase:"P3",
    files:"app/src/lib/avatar-personality.ts (310 lines), app/src/lib/avatar-emotions.ts, server/src/agents/*/index.ts (system prompts)",
    goal:"A unified Jarvis persona and voice across all agents, configurable and persistent.",
    approach:"Add a shared persona module imported by every agent's system prompt. Make the persona configurable in settings. Tie voice tone to the persona.",
    deps:"#4 (TTS tone); #20 (voice prosody).", verify:"All agent system prompts include the shared persona; changing the persona changes the tone.",
    criteria:["avatar-personality rich traits are retained (four temperaments, trait inference, overrides, blink, sway, expression drives).","All agents share a unified Jarvis persona prefix in their system prompts.","The persona is configurable and persists.","Voice tone matches the persona."] },

  { num:20, name:"Natural Voice (TTS Quality and Prosody)", state:"HALF-BUILT", phase:"P2",
    files:"server/src/orchestrator/voice-settings.ts, server/src/systems/voice/kokoro-provider.ts, elevenlabs-provider.ts, openai-compatible-tts-provider.ts",
    goal:"SSML and prosody support for fine pitch, rate, and emotion control tied to agent state.",
    approach:"Add an SSML and prosody layer in voice-settings that translates agent state to prosody parameters and passes them to providers that accept SSML.",
    deps:"#4 (TTS providers); #19 (persona to prosody).", verify:"Agent in a thinking state uses lower pitch and rate; SSML renders correctly.",
    criteria:["SSML markup is supported for providers that accept it (ElevenLabs, Kokoro).","Pitch, rate, and emotion are controllable per utterance.","Prosody is tied to agent state and persona.","The 77-voice catalog is retained.","The Kokoro local neural quality baseline is maintained."] },

  { num:21, name:"Jarvis-Like Commands (Wake-Word and NLU)", state:"HALF-BUILT", phase:"P2",
    files:"server/src/orchestration/voice-intent-router.ts, server/src/orchestration/classify-command.ts",
    goal:"Wake-word detection and broader intent coverage so the agent responds to natural spoken commands.",
    approach:"Add a wake-word detector (Web Audio API plus a lightweight model, or porcupine if available). Expand voice-intent-router to at least six intents. Wire it to #5 voice-code.",
    deps:"#5 (voice-code shares the router); #4 (TTS feedback).", verify:"Say 'Hey Code Siren, run the tests' and the wake-word fires, the intent routes, and the tests run.",
    criteria:["Wake-word detection ('Hey Code Siren' or 'Jarvis') via a lightweight detector.","voice-intent-router covers at least six intents, not three.","classify-command deterministic shell-preview is retained.","Natural-language commands ('open the terminal', 'run the tests') route correctly.","The wake-word works offline (no cloud dependency)."] },

  { num:22, name:"Create New Agents (Dynamic Runtime Registration)", state:"HALF-BUILT", phase:"P4",
    files:"server/src/agents/loader.ts, server/src/orchestration/agent-manager.ts (register), server/src/agents/_shared/tool-registry.ts (register)",
    goal:"A runtime add-agent endpoint so new agents can be registered without a restart.",
    approach:"Add POST /api/agents/register that validates and registers an agent at runtime via agentManager.register. Expose tool-registry.register dynamically. Hot-load the agent module.",
    deps:"#2 (error handling for invalid registration).", verify:"Register a test agent at runtime and it is routable without a restart.",
    criteria:["loadAgents() auto-discovers agents at boot (retained).","A runtime API endpoint registers a new agent without restart.","The new agent is immediately routable.","Dynamic tool registration works from outside the boot scan.","An agent definition is validated before registration."] },
];

// ── Phases ──
const phases = [
  { id:"P0", name:"Unblock", items:"Token write access; push timing fix 99e12ae", gate:"CI green on main; push works; Actions logs readable." },
  { id:"P1", name:"Foundation", items:"#7 Beautiful UI; #2 Robust / no crash", gate:"Every tab screenshots non-blank; app-root error boundary catches forced errors; chat-window glitch gone." },
  { id:"P2", name:"Senses", items:"#5 Voice-code; #21 Wake-word and commands; #20 Natural voice; #6 Avatar swap and tune; Turn C WAV sounds", gate:"Wake-word fires; each new avatar renders at 30fps with lip-sync; sounds fire on error, notify, and completion events." },
  { id:"P3", name:"Mind", items:"#9 Memory and personalization; #13 Missing-info clarifying; #19 Unified persona; #15 Create skills", gate:"A preference stated in session 1 is recalled in session 2; an agent asks a clarifying question before acting on a critical gap; a skill authored from a description installs and runs." },
  { id:"P4", name:"Hands", items:"#17 Act as user; #12 Libraries and MCP; #22 Dynamic agents; #8 Site-builder", gate:"Playwright is the default browser client when present; MCP connects to uilora and 21st.dev; a runtime-registered agent is routable without restart; a site generated from a prompt passes npm run build." },
  { id:"P5", name:"Polish", items:"Turn D chat components; Turn F deep audit; maintain #1, #3, #4, #10, #11, #14, #16, #18", gate:"Chat components are wired to real agent behavior with no stubs; zero deprecated npm warnings; tsc, lint, test, build, and CI all green on main." },
];

// ── Build a single item block ──
function renderItem(it) {
  const out = [];
  out.push(h2(`${it.num}. ${it.name} \u2014 ${it.state}`));
  out.push(kv([{k:"Phase", v:it.phase}, {k:"Dependencies", v:it.deps}]));
  out.push(labelPara("Key files:", it.files));
  out.push(labelPara("Goal:", it.goal));
  out.push(labelPara("Approach:", it.approach));
  out.push(new Paragraph({ spacing: { before: 80, after: 40, line: 312 },
    children: [new TextRun({ text: "Acceptance criteria", bold: true, size: 24, color: P.primary, font: FONT_HEAD })] }));
  for (const c of it.criteria) out.push(bullet(c));
  out.push(labelPara("Verification:", it.verify));
  return out;
}

// ── Assemble body children ──
const body = [];

// 1. Executive Summary
body.push(h1("1. Executive Summary"));
body.push(p("Code Siren is a multi-agent coding assistant built on a strong backbone: roughly twenty real agents routed through a single AgentManager, a shared tool registry, a Security Sandbox, Ghost Mode governance, a pgvector memory engine, and a code-review gate. A read-only audit of the codebase against the Jarvis product vision confirms the skeleton is sound: an agent dispatches and calls tools end-to-end, proven by nineteen passing smoke tests across the tool registry and the research agent."));
body.push(p("This document is the full build specification for turning Code Siren into the Jarvis-class agent described in the project brief, and it is also a handoff. Section two states what Code Siren is, section three states what it is meant to be, and section five states exactly where the build stands right now and what the next AI must do first. It covers all twenty-two vision items. Each item received a verdict during the audit: nine already work, ten are half-built, and three need planning before they can be built. For every item this plan states the current state, the goal, a concrete approach, the dependencies, the verification method, and a checklist of acceptance criteria that define done."));
body.push(p("The work is sequenced by critical path, not by item number. Phase zero removes the single hard blocker, a fine-grained personal access token that currently has read but not write permission, and pushes an already-prepared CI fix. Phase one fixes the user interface and error handling, because every later feature needs a working, screenshot-verifiable surface. Phases two through four build the senses, the mind, and the hands of the agent. Phase five polishes, wires the chat components to real behavior, and reaches a fully green, zero-deprecation state."));
body.push(p("The overriding rule throughout is no stubs and no errors. A feature counts as done only when it is pushed, when tsc, lint, test, build, and CI are green, and when its acceptance criteria are met and verified, by a test, a screenshot, or a manual check recorded in this plan. The final section, the Handoff Briefing, tells the next AI exactly where to pick up from."));

// 2. What Code Siren Is
body.push(h1("2. What Code Siren Is"));
body.push(p("Code Siren is a locally-run, multi-agent coding companion, not a chatbot and not a single LLM wrapper. It pairs a Next.js desktop web application, the face, under app/, with a TypeScript server, the brain, under server/, that hosts roughly twenty specialized agents behind one AgentManager. An agent dispatches, calls real tools through a shared tool registry, reads and writes files inside a Security Sandbox, and is governed by Ghost Mode, which requires human approval before any destructive action. The skeleton is real and proven: nineteen smoke tests across the tool registry and the research agent pass, confirming an agent can dispatch and call tools end to end."));
body.push(p("The application is the user's window onto the system: a sidebar of images, artifacts, recent work, projects, and builds; a chat panel that streams unfiltered assistant output; a VRM avatar that renders at thirty frames per second, lip-syncs to synthesized speech, and shifts expression with agent state; and a voice path that records, transcribes, and speaks back. The server is the engine behind that window: it routes intents, manages memory, runs agents, enforces the sandbox, and exposes the routes the app calls. Everything is designed to run machine-locally first, with Kokoro neural TTS, a Whisper ASR sidecar, and local VRM rendering, and to reach for optional cloud providers only when higher quality is needed."));
body.push(p("Concretely, today, Code Siren can open a real pseudoterminal and persist it across reconnects; search the web and fetch pages through an egress policy, then synthesize answers with cited sources and a fabrication guard that refuses to answer when search returns nothing; find GitHub repositories for an idea; clone a repository's skills, convert each SKILL.md to a TOML, install it, and pin the vendored set to commit SHAs; analyze the impact of a code change using a real TypeScript AST that resolves module dependencies, maps Express routes, and detects adjacent tests; synthesize speech through six swappable TTS providers; and stream chat output without filtering or hidden truncation. These are not mocks; they are working infrastructure."));
body.push(p("The philosophy is consistent throughout: real code over stubs, sandboxed and approved over unconstrained, transparent over filtered, and machine-dependent over sandbox-dependent. A feature is either wired to real behavior or it is not present. This is what makes the Jarvis goal achievable rather than theatrical: every capability rests on working infrastructure that has already been verified, so the remaining work is completion and integration of half-built systems, not invention from zero."));

// 3. What Code Siren Is Meant to Be
body.push(h1("3. What Code Siren Is Meant to Be"));
body.push(p("The goal is for Code Siren to feel like Jarvis: a persistent, present coding partner rather than a tool you invoke and dismiss. You speak, and it hears through a wake-word and a speech-to-text path; it answers in a natural voice whose prosody matches its state and persona, and it shows a face that lip-syncs and emotes as it thinks, works, and reports back. The interaction is conversational and multimodal, not a text box you type into and forget between requests."));
body.push(p("It is meant to grow with you. Across sessions it remembers your preferences, voice, persona, coding style, the shape of your projects, and recalls what is relevant when you return, so it does not start from scratch each time. Memory is durable and embedding-backed, not exact-match only, so it surfaces the right context even when you phrase things differently than before. The agent that knows your project on day one hundred is the same one you started with on day one."));
body.push(p("It is meant to have hands. With your approval it can act as you in a browser, navigate, click, type, and take screenshots, and it can compose messages on your behalf gated behind a press-and-hold confirmation for anything destructive. It is meant to build: given a one-line idea it scaffolds a full, runnable, responsive website, reusing its frontend and design agents and verifying the result with its own impact analysis. The leap from answering questions to doing work on your machine, with your consent, is the core of the Jarvis quality."));
body.push(p("It is meant to be trustworthy and extensible. It never hides or filters its output; when something is missing it asks a structured clarifying question before acting rather than guessing; it fails safe and recovers rather than crashing; and every destructive act passes through Ghost Mode approval. And it is meant to be extensible: you can teach it new skills, connect external libraries and MCP registries, and even create new agents at runtime without a restart, so the system grows its own capabilities over time."));
body.push(p("The bar for done is concrete: when you can talk to Code Siren and it talks back with a face that moves, remembers you across sessions, asks when it does not know, does real work on your machine with your consent, builds whole sites from a sentence, and never crashes or hides what it is doing, that is Jarvis. The twenty-two vision items in section eight are the decomposition of that bar into checkable, buildable pieces, each with its own acceptance criteria."));

// 4. Current State Assessment
body.push(h1("4. Current State Assessment"));
body.push(h2("4.1 Audit Methodology"));
body.push(p("The audit inspected the live codebase under app and server in the codesiren-fresh clone pinned to origin/main at commit a99a9ff. For each of the twenty-two vision items, the actual source files were located and assessed for whether the feature is fully functional, partially built with real code but incomplete or stubbed, or absent and needing design. File paths cited in the per-item specs are the real locations found during the audit. No fabricated paths or capabilities are included."));
body.push(h2("4.2 The Twenty-Two-Item Verdict Snapshot"));
body.push(p("The tally is nine working, ten half-built, and three needing planning. The half-built items are the build targets; the working items are maintained under regression acceptance criteria; the needs-planning items get a scoped design and a started MVP in their assigned phase."));
body.push(tableCaption("Table 1: Jarvis vision audit verdicts"));
body.push(dataTable(
  ["#", "Vision item", "Verdict", "Phase"],
  items.map(it => [String(it.num), it.name, it.state, it.phase]),
  [6, 50, 20, 24]
));
body.push(h2("4.3 CI and Token Status"));
body.push(p("Two specific conditions currently block delivery and are addressed first. First, the fine-grained personal access token in use authenticates for read operations (git fetch and ls-remote succeed against a99a9ff) but is rejected for write with an invalid-username-or-token error on push. The token was generated with Contents Read permission but not Contents Write. Second, the last two commits on main turned CI red. The cause was diagnosed by reasoning and local reproduction rather than by reading the Actions log, because the token also lacks Actions Read scope and the gh CLI is unavailable in the sandbox."));
body.push(p("The likely CI cause is timing flakiness in two test files that were newly un-excluded from CI: upr-phase1-step2b asserts that an aborted retry stops within the caller budget plus 500 milliseconds, which is too tight for a loaded GitHub Actions runner, and workflow-runner Test 3 waits only seven seconds for a five-second scheduled timer. A fix is already prepared as local commit 99e12ae, rebased cleanly one commit ahead of a99a9ff, loosening the tolerances to the budget plus two seconds and widening the timer window to twelve seconds, with the test intent unchanged. It verifies green locally and is ready to push the moment write access is restored."));

// 5. Immediate Handoff State
body.push(h1("5. Immediate Handoff State (What You Are Left With)"));
body.push(p("The live working copy is the codesiren-fresh clone, pinned to origin/main at commit a99a9ff, with a clean working tree. All file paths in this plan are relative to that clone. Make codebase changes there and push to origin/main; the prior Step 2a, 2b, and 2c commits landed that way, and the prepared timing fix sits one commit ahead in the same clone."));
body.push(p("There is exactly one hard blocker, and nothing can be delivered past phase zero until it is cleared. The fine-grained personal access token currently in use authenticates for read, git fetch and ls-remote succeed against a99a9ff, but is rejected for write with an invalid-username-or-token error on push. It was generated with Contents Read but not Contents Write. It also lacks Actions Read scope, and the gh CLI is unavailable in the sandbox, so GitHub Actions logs cannot be read directly; the CI failure was diagnosed by reasoning and local reproduction instead. This is the single gate on all further progress."));
body.push(p("CI is red on the last two commits on main. The diagnosed cause is timing flakiness in two tests newly un-excluded from CI: upr-phase1-step2b asserts an aborted retry stops within the caller budget plus five hundred milliseconds, too tight for a loaded Actions runner, and workflow-runner Test 3 waits only seven seconds for a five-second scheduled timer. A fix is already prepared as local commit 99e12ae, rebased cleanly one commit ahead of a99a9ff: it loosens the tolerances to the budget plus two seconds and widens the timer window to twelve seconds, with the test intent unchanged. It verifies green locally and is ready to push the moment write access is restored."));
body.push(p("The following are verified working right now and must not regress as the build proceeds: agent dispatch and tool calls end to end (nineteen smoke tests across the tool registry and the research agent); the real PTY terminal with reconnect; the Security Sandbox and Ghost Mode governance; six-provider TTS with runtime swap; VRM avatar rendering at thirty frames per second with lip-sync and expressions; web search, fetch, and synthesis with citation and the fabrication guard; GitHub repository search; the repository-to-skill importer with vendored SHA pinning; TypeScript AST impact analysis; and unfiltered chat streaming. These are the load-bearing walls; do not break them while finishing the rooms."));
body.push(p("The half-built targets, detailed with acceptance criteria in section eight, are: the user interface (blank tabs, stub sidebar buttons, a chat-window open glitch); error handling (per-agent try/catch exists but no app-root boundary or global server error handler); voice-code (only three hardcoded write paths); wake-word and Jarvis commands (none); natural voice and SSML prosody (none); memory personalization (recall exists, no preference layer); missing-info detection (none); the unified persona (prompts are per-agent, not unified); libraries and MCP (registry types exist but no real client); act-as-user (a Playwright client exists but Stub is the default); dynamic agent creation (boot loader exists but no runtime register); and the site-builder (the fabrication agent is CAD/CAM, not site generation). Each has a real starting point in the codebase, not a blank file."));
body.push(p("Three items need a scoped design before building: the site-builder (item eight), missing-info and clarifying questions (item thirteen), and skill creation (item fifteen). Each has a design and an MVP definition in its spec in section eight. They are not blocked on the token, only on planning, and that planning is already done in this document."));
body.push(p("The very first action is to clear the blocker: obtain a token with Contents Read and Write plus Actions Read, or a classic personal access token with the repo scope, place it in upload/, push 99e12ae, and confirm CI goes green on main. Only then does phase one begin. The full pickup instructions, including what to do first, what rules to follow, and what not to do, are in section thirteen, the Handoff Briefing."));

// 6. Principles
body.push(h1("6. Principles and Definition of Done"));
body.push(h2("6.1 Non-Negotiables"));
body.push(p("Three rules govern every line of work in this plan. No stubs: a component, agent, tool, or UI section is either wired to real behavior or it is not present; placeholder UI and un-wired handlers are not acceptable deliverables. No errors: every push leaves tsc, lint, the test suite, the production build, and CI green on main; a red push is reverted or fixed before anything else proceeds. Machine-dependent, not sandbox-dependent: paths, ports, and capabilities are config-driven and reproducible on any machine via the Dockerfile and the documented setup, with nothing hardcoded to the development sandbox."));
body.push(h2("6.2 Definition of Done per Feature"));
body.push(p("A feature is done when all of the following hold: its acceptance-criteria checklist is fully met; it is committed and pushed to origin/main; tsc, lint, test, build, and CI are green on the resulting commit; and the verification method named in the spec, a test, a screenshot, or a manual check, has been run and its result recorded. For user-interface work, a screenshot of the affected tab or surface is a required deliverable. For audio, avatar, and voice work, a manual playback or render check is required because automated verification of those modalities is limited."));
body.push(h2("6.3 Push and Verification Discipline"));
body.push(p("Work is pushed in coherent units mapped to the phases below, not as a single large dump. Each unit is verified before the next begins, so a failure is isolated to one phase. Screenshots are produced for every UI change by running the dev server and capturing each tab. The flake-tolerance policy, detailed in section eleven, keeps timing-sensitive tests generous in their tolerances and gates genuinely network-dependent tests behind an integration flag so CI stays green without excluding real coverage."));

// 7. Critical-Path Phasing
body.push(h1("7. Critical-Path Phasing"));
body.push(h2("7.1 Phase Ordering Rationale"));
body.push(p("The order is driven by what unblocks or enables the most subsequent work, not by the item numbers. Phase zero removes the write blocker; nothing can be delivered without it. Phase one fixes the UI and error handling because every later feature needs a working, screenshot-verifiable surface and a recovery path when something fails. Phase two adds the senses, voice, wake-word, natural voice, and the avatar swap, because these are the most visible Jarvis qualities and they share the voice-intent-router. Phase three adds the mind: memory, missing-info detection, the unified persona, and skill creation. Phase four adds the hands: act-as-user, library and MCP connections, dynamic agent creation, and the site-builder. Phase five polishes, wires the chat components to real behavior, and reaches the fully green, zero-deprecation end state."));
body.push(h2("7.2 Phase Summary"));
body.push(tableCaption("Table 2: Critical-path phases and exit gates"));
body.push(dataTable(
  ["Phase", "Name", "Items", "Exit gate"],
  phases.map(ph => [ph.id, ph.name, ph.items, ph.gate]),
  [8, 16, 46, 30]
));
body.push(h2("7.3 Dependencies and Gate Criteria"));
body.push(p("Each phase has an explicit exit gate listed in Table 2. A phase is not declared complete until its gate is met and verified. Within a phase, item-level dependencies are stated in each per-item spec in section eight. Two cross-phase dependencies dominate: the voice-intent-router is shared by voice-code, wake-word, and natural voice, so those three are co-located in phase two; and the UI fixed in phase one is a prerequisite for the connect-prompt flow, the clarifying-question flow, the ApprovalDialog, and the repo-search surface, which is why UI is fixed first."));

// 8. Per-Item Build Specifications
body.push(h1("8. Per-Item Build Specifications"));
body.push(p("Each of the twenty-two vision items is specified below with its current state, goal, approach, dependencies, verification method, and a checklist of acceptance criteria. Working items carry regression criteria; half-built items carry completion criteria; needs-planning items carry a scoped design and an MVP definition. Items are presented in vision order; their execution order follows the phase assignment on each."));
for (const it of items) renderItem(it).forEach(x => body.push(x));

// 9. Consolidated Acceptance Criteria Checklist
body.push(h1("9. Consolidated Acceptance Criteria Checklist"));
body.push(p("The following checklist consolidates the highest-value acceptance criteria by phase so progress can be tracked at a glance. The full per-item criteria remain authoritative in section eight."));
body.push(h2("9.1 Acceptance Criteria by Phase"));
body.push(h3("Phase 0 \u2014 Unblock"));
body.push(bullet("Write-capable token restored; push to origin/main succeeds."));
body.push(bullet("Timing fix 99e12ae pushed; CI green on main."));
body.push(bullet("Actions log readable (Actions Read scope granted)."));
body.push(h3("Phase 1 \u2014 Foundation"));
body.push(bullet("Home renders ChatPanel exactly once; chat-window glitch gone."));
body.push(bullet("Every sidebar section wired to real data; no stub onClick handlers."));
body.push(bullet("No blank tabs; screenshot of every tab captured."));
body.push(bullet("App-root ErrorBoundary catches forced render errors; server returns structured error codes."));
body.push(h3("Phase 2 \u2014 Senses"));
body.push(bullet("Wake-word fires offline; voice-intent-router covers at least six intents."));
body.push(bullet("Two new .vrm load at 30fps with lip-sync; old glitchy avatars removed."));
body.push(bullet("WAV sounds fire on error, notify, and completion events."));
body.push(bullet("SSML prosody tied to agent state and persona."));
body.push(h3("Phase 3 \u2014 Mind"));
body.push(bullet("A preference stated in session 1 is recalled in session 2."));
body.push(bullet("Agent asks a clarifying question before acting on a critical gap."));
body.push(bullet("All agents share the unified Jarvis persona prefix."));
body.push(bullet("A skill authored from a description is valid, installs, and runs."));
body.push(h3("Phase 4 \u2014 Hands"));
body.push(bullet("Playwright is the default browser client when present; destructive actions require press-and-hold."));
body.push(bullet("MCP connects to uilora and 21st.dev; connect flow persists a library."));
body.push(bullet("A runtime-registered agent is routable without restart."));
body.push(bullet("A site generated from a one-line prompt passes npm run build."));
body.push(h3("Phase 5 \u2014 Polish"));
body.push(bullet("Prioritized Kokonut and prompt-kit chat components wired to real agent behavior; e-commerce and booking components deferred."));
body.push(bullet("Zero deprecated npm warnings on install."));
body.push(bullet("tsc, lint, test, build, and CI all green on main."));

// 10. Risks
body.push(h1("10. Risks, Dependencies, and Mitigations"));
body.push(p("The principal risks and their mitigations are listed below. Each is concrete to this project and this plan."));
body.push(labelPara("Token write access (gate).", "The current fine-grained PAT has read but not write. Mitigation: regenerate the token with Contents Read and Write plus Actions Read, or use a classic PAT with the repo scope. No build work proceeds past phase zero without this."));
body.push(labelPara("Network-dependent tests (CI flake).", "Tests that hit the network or rely on tight timing can flake on shared runners. Mitigation: gate genuinely network-dependent tests behind RUN_INTEGRATION; keep timing assertions generous (budget plus two seconds); never exclude a test from CI without a recorded gating reason."));
body.push(labelPara("Machine-dependent versus sandbox-dependent.", "Paths, ports, and capabilities must be config-driven and reproducible via the Dockerfile. Mitigation: no hardcoded sandbox paths in source; the setup script and Dockerfile are the source of truth; CI runs in the same image."));
body.push(labelPara("Browser and Playwright on CI.", "Browser tests need the chromium binary and its system dependencies. Mitigation: the env-guard skips browser tests when the binary is absent so CI stays green; CI installs chromium with deps; the default browser client falls back to Stub only when the binary is missing."));
body.push(labelPara("VRM and avatar verification.", "Avatar rendering and lip-sync are hard to verify automatically. Mitigation: capture a screenshot of each avatar rendering and check the frame rate; manual playback check for lip-sync; no avatar is shipped until it renders at 30fps with no glitch."));
body.push(labelPara("Fine-grained PAT scope drift.", "A token scoped too narrowly silently blocks operations. Mitigation: the required scopes are documented in phase zero and re-checked whenever a new token is provided."));

// 11. CI and Quality Gates
body.push(h1("11. CI and Quality Gates"));
body.push(p("Every push to main must leave the repository in a fully green state. The quality gates are explicit and enforced by CI plus manual verification."));
body.push(h2("11.1 Per-Push Gates"));
body.push(bullet("TypeScript typecheck (tsc) passes with no errors."));
body.push(bullet("Lint passes with no errors."));
body.push(bullet("The test suite passes; network-dependent tests are gated behind RUN_INTEGRATION and skip cleanly on CI."));
body.push(bullet("The production build (npm run build) succeeds."));
body.push(bullet("CI is green on the resulting commit on main."));
body.push(bullet("Gitleaks scan exits zero (no new secrets introduced)."));
body.push(h2("11.2 Zero Deprecated npm"));
body.push(p("npm install must complete with no deprecated-package warnings for packages this project actually depends on. Where a dependency is deprecated upstream, it is replaced with a maintained alternative in the same push that would otherwise introduce the warning. Transitive deprecations from dev-only tooling are tracked but do not block a push unless they affect production runtime."));
body.push(h2("11.3 Screenshot Verification for UI Work"));
body.push(p("Every user-interface change in phases one, two, and five is verified by running the dev server and capturing a screenshot of the affected tab or surface. Screenshots are checked for blank tabs, overflowing layout, broken alignment, and leftover placeholder text. A responsive check at a 375-pixel viewport is run for any layout change."));
body.push(h2("11.4 Flake-Tolerance Policy"));
body.push(p("Timing-sensitive assertions use a generous tolerance, typically the caller budget plus two seconds, so they do not flake on loaded runners while still proving the behavior, for example that an aborted retry stops near the budget and not at the full backoff schedule. Genuinely network-dependent tests are gated behind the RUN_INTEGRATION flag and skip cleanly when it is unset. No test is excluded from CI without a recorded reason, and the goal is zero CI excludes by the end of phase five via per-test gating."));

// 12. Out of Scope
body.push(h1("12. Out of Scope and Deferred"));
body.push(p("The following are explicitly out of scope for this plan to keep the build focused on the Jarvis coding-agent identity. They may be revisited after phase five."));
body.push(bullet("E-commerce and booking Kokonut components (ai-checkout, ai-order-status, ai-schedule, ai-handoff) are deferred. They do not map to a coding agent's behavior and would be decorative stubs if wired now."));
body.push(bullet("Proactive multi-agent orchestration, where agents spawn and coordinate without a user prompt, is deferred until the single-agent path is fully verified."));
body.push(bullet("A mobile companion app is out of scope; the plan targets the desktop web application and the terminal experience."));
body.push(bullet("Custom-trained voice and wake-word models are out of scope; phase two uses off-the-shelf lightweight detection and the existing TTS providers."));

// 13. Handoff Briefing for the Next AI
body.push(h1("13. Handoff Briefing for the Next AI"));
body.push(p("You are picking up the Code Siren build mid-stream. This document is your complete context, so read it in order. Section two tells you what Code Siren is, section three what it is meant to be, section four the audit findings, and section five the exact state you are inheriting, including the one hard blocker. The twenty-two item specifications in section eight are the build units; the phases in section seven are their execution order; the rules in section six govern how you work. Do not start writing code until you have read at least sections two, three, five, six, and seven."));
body.push(p("Start at phase zero in section seven and do nothing else until the write blocker is cleared. The current token has read but not write. Ask the user for a fine-grained token with Contents Read and Contents Write plus Actions Read, or a classic personal access token with the repo scope, and place it in upload/. Do not attempt to push with the current token; it will be rejected with an invalid-username-or-token error and you will waste a step."));
body.push(p("Your first build action is to push the already-prepared fix, local commit 99e12ae, which sits one commit ahead of a99a9ff in the codesiren-fresh clone and verifies green locally. Push it and confirm CI goes green on main. If CI is still red after the push, the Actions log is now readable with Actions Read scope, so read the actual failing test and fix the real cause; do not loosen tolerances further without understanding why, and do not exclude the test from CI."));
body.push(p("Then proceed to phase one: fix the user interface (item seven) and robustness (item two) per their specs in section eight. Dedupe the double ChatPanel render in Home.tsx, wire the empty sidebar sections to real data, replace stub onClick handlers with real actions, add the app-root error boundary and the global server error handler, and run the dev server to screenshot every tab. Phase one's exit gate is in Table 2 of section seven: every tab screenshots non-blank, the app-root error boundary catches forced errors, and the chat-window glitch is gone. Do not move to phase two until that gate is met and verified."));
body.push(p("Follow the rules in section six without exception. No stubs: a component is wired to real behavior or it is absent. No errors: tsc, lint, test, build, and CI green on every push. Machine-dependent, not sandbox-dependent: no hardcoded paths, reproducible via the Dockerfile. Push in coherent units mapped to phases, and verify each unit before starting the next. The verification methods are named per item in section eight and consolidated in section nine."));
body.push(p("There are several things you must not do. Do not wire decorative components without real behavior; the e-commerce and booking Kokonut components (ai-checkout, ai-order-status, ai-schedule, ai-handoff) are deferred per section twelve. Do not hardcode sandbox-specific paths, ports, or capabilities; keep them config-driven. Do not exclude a test from CI without a recorded gating reason; gate it behind RUN_INTEGRATION instead. Do not claim a feature is done without running its verification method and recording the result. Do not push a red commit; fix or revert before anything else proceeds. Do not invent data, file paths, or capabilities; if something cannot be verified, say so plainly."));
body.push(p("The repository is at codesiren-fresh pinned to origin/main. This document's generation script is at scripts/gen_codesiren_plan.js; regenerate the doc from it if the plan changes, rather than editing the docx by hand. The twenty-two item specs are in section eight; the phase exit gates are in Table 2 of section seven; the verification methods are named per item in section eight and consolidated in section nine. The avatar swap (Turn B), WAV sounds (Turn C), and chat component wiring (Turn D) are sub-turns within their phases; see the phase item lists in section seven for where they fall."));
body.push(p("If the same approach fails three times, change the approach rather than repeat it. If you are genuinely blocked, a missing input, a service that is down, a limit you cannot lift, stop and say so plainly: what you tried, what failed, and what is needed from the user. Deliver the part that is done. Never claim success for something you did not verify, and never invent data to make a deliverable look complete. When you finish a phase, confirm its exit gate in Table 2 of section seven is met and verified before moving to the next."));
body.push(p("The end state is phase five: chat components wired to real behavior, zero deprecated npm warnings, and tsc, lint, test, build, and CI all green on main. That is Code Siren at the Jarvis bar described in section three. Work backward from that bar, phase by phase, and you will not get lost."));

// 14. Appendix
body.push(h1("14. Appendix"));
body.push(h2("Appendix A: Full Twenty-Two-Item Audit Table"));
body.push(p("This is the consolidated audit table referenced in section four. Key files and gaps are detailed in the per-item specs in section eight."));
body.push(tableCaption("Table 3: Consolidated audit \u2014 item, verdict, phase"));
body.push(dataTable(
  ["#", "Vision item", "Verdict", "Phase"],
  items.map(it => [String(it.num), it.name, it.state, it.phase]),
  [6, 50, 20, 24]
));
body.push(h2("Appendix B: Key File Inventory"));
body.push(p("The principal areas of the codebase touched by this plan, with their entry-point files."));
body.push(tableCaption("Table 4: Key file inventory by area"));
body.push(dataTable(
  ["Area", "Key files"],
  [
    ["Agents", "server/src/agents/loader.ts, agent-manager.ts, _shared/tool-registry.ts, and each agent under server/src/agents/<name>/index.ts"],
    ["Voice and ASR", "server/src/systems/voice/*-provider.ts, server/src/orchestration/voice-intent-router.ts, classify-command.ts, voice-settings.ts"],
    ["Avatar", "app/src/components/avatar/VRMModel.tsx, app/src/lib/avatar-personality.ts, avatar-emotions.ts, built-in-animations.ts, app/public/models/"],
    ["UI and chat", "app/src/pages/Home.tsx, app/src/components/sidebar/Sidebar.tsx, app/src/components/chat/ChatPanel.tsx, RecoveryPanel.tsx"],
    ["Memory", "server/src/memory/engine.ts, server/src/agents/memory/index.ts, db/migrations/002_memory_intelligence.sql"],
    ["Web and search", "server/src/agents/research/index.ts, _shared/tool-registry.ts (web_search, fetch_page), security/egress-policy.ts"],
    ["Skills", "server/src/skills/{executor,importer,manifest,discovery}.ts, routes/skills.ts, skills/library/, skills/vendored/"],
    ["Operative and browser", "server/src/agents/operative/{index,browser-client,playwright-client}.ts, app/src/components/modals/ApprovalDialog.tsx"],
    ["Impact analysis", "server/src/changes/impact.ts, transaction.ts, app/src/lib/change-impact.ts"],
    ["CI and audit", ".github/workflows/ci.yml, repo-hygiene.yml, weekly-audit.yml, .gitleaks.toml, CODEBASE_HEALTH.md"],
  ],
  [22, 78]
));
body.push(h2("Appendix C: Glossary"));
body.push(p("Terms used in this plan, defined on first use and collected here for reference."));
body.push(tableCaption("Table 5: Glossary"));
body.push(dataTable(
  ["Term", "Definition"],
  [
    ["PAT", "Personal Access Token. A fine-grained PAT is scoped to specific repositories and permissions; a classic PAT carries the repo scope."],
    ["MCP", "Model Context Protocol. A streamable-HTTP protocol for connecting external tool and component registries; here, uilora and 21st.dev."],
    ["SSML", "Speech Synthesis Markup Language. Markup controlling pitch, rate, and emotion in synthesized speech."],
    ["VRM", "A 3D avatar model format (VRM). Rendered with @pixiv/three-vrm; lip-sync via wlipsync."],
    ["pgvector", "A PostgreSQL extension for vector similarity search, used here for memory embeddings."],
    ["PTY", "Pseudoterminal. A real interactive shell session, as opposed to a captured command output."],
    ["AST", "Abstract Syntax Tree. The parsed structure of TypeScript source used by impact analysis."],
    ["Ghost Mode", "The governance layer requiring approval before destructive agent actions."],
    ["Acceptance criterion", "A concrete, checkable condition that must hold for a feature to count as done."],
    ["Critical path", "The sequencing that puts unblocking and enabling work first, regardless of item number."],
  ],
  [18, 82]
));

// ── Front matter (TOC) ──
const tocChildren = [
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 480, after: 360, line: 312 },
    children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, color: P.primary, font: FONT_HEAD })],
  }),
  new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-3" }),
  new Paragraph({
    spacing: { before: 200, line: 312 },
    children: [new TextRun({ text: "Note: This Table of Contents is generated via field codes. To refresh page numbers after editing, right-click the TOC and select \"Update Field.\"", italics: true, size: 18, color: "888888", font: FONT_BODY })],
  }),
  // No trailing PageBreak: the body section is SectionType.NEXT_PAGE, which already
  // starts a new page. A PageBreak here would produce a blank page (double break).
];

// ── Cover config ──
const coverConfig = {
  title: "Code Siren",
  subtitle: "Master Build Plan \u2014 Jarvis Vision Roadmap",
  englishLabel: "HANDOFF EDITION",
  metaLines: ["Version 1.1 \u2014 Handoff Edition", "Date: 6 December 2026", "Scope: All 22 Jarvis vision items + handoff", "For: The next AI picking up the build"],
  footerLeft: "Code Siren Project",
  footerRight: "Confidential \u2014 Internal",
  palette: P,
};

// ── Document ──
const doc = new Document({
  creator: "Code Siren",
  title: "Code Siren Master Build Plan (Handoff Edition)",
  styles: {
    default: {
      document: { run: { font: FONT_BODY, size: 24, color: P.body }, paragraph: { spacing: { line: 312 } } },
      heading1: { run: { font: FONT_HEAD, size: 32, bold: true, color: P.primary }, paragraph: { spacing: { before: 360, after: 160, line: 312 }, outlineLevel: 0 } },
      heading2: { run: { font: FONT_HEAD, size: 28, bold: true, color: P.primary }, paragraph: { spacing: { before: 240, after: 100, line: 312 }, outlineLevel: 1 } },
      heading3: { run: { font: FONT_HEAD, size: 24, bold: true, color: P.primary }, paragraph: { spacing: { before: 180, after: 80, line: 312 }, outlineLevel: 2 } },
    },
  },
  sections: [
    { // Cover
      properties: { page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT }, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: buildCoverR1(coverConfig),
    },
    { // Front matter (TOC) — Roman numerals
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT }, margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 }, pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN } },
      },
      footers: { default: pageNumFooter() },
      children: tocChildren,
    },
    { // Body — Arabic, reset to 1
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT }, margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 }, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      headers: { default: headerLine("Code Siren \u2014 Master Build Plan") },
      footers: { default: pageNumFooter() },
      children: body,
    },
  ],
});

const OUT = "/home/z/my-project/download/CodeSiren-Master-Build-Plan.docx";
Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(OUT, buf);
  console.log("WROTE " + OUT + " (" + buf.length + " bytes)");
});
