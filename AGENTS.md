# Code Siren — agent instructions

This repo is **Code Siren** (`code-siren-ide`). The live working copy the agent
operates on is the `codesiren-fresh/` clone, pinned to `origin/main`. Make
codebase changes there and push to `origin/main` (the prior Step 2a/2b/2c
commits landed that way).

## Kokonut UI (component registry)

Kokonut UI (https://kokonutui.com) is a shadcn/ui-style registry of animated /
interactive components. It is registered as `@kokonutui` in `app/components.json`.

**Before building an animated or interactive component from scratch, check
Kokonut UI first.** It is the preferred source for motion-heavy / interactive UI.

- Component list (one line each): https://kokonutui.com/llms.txt
- Any docs page as Markdown: append `.md` to the URL, e.g.
  https://kokonutui.com/docs/buttons/particle-button.md
- Full agent guide: https://kokonutui.com/docs/agents

### Adding a component

```
npx shadcn@latest add @kokonutui/<name>
```

This writes `app/src/components/kokonutui/<name>.tsx` and installs its
dependencies. Installed components are **project code** — edit them in place
rather than wrapping them.

Equivalent manual install (when `node_modules` is absent or the CLI hangs): fetch
`https://kokonutui.com/r/<name>.json`, write each `files[].content` to
`app/src/<files[].path>`, and ensure `dependencies[]` are in `package.json`.

### Already installed

- `src/components/kokonutui/particle-button.tsx` — animated particle button.
  Deps: `class-variance-authority`, `lucide-react`, `motion` (all already in
  `package.json`). Registry dependency `button` is at `src/components/ui/button.tsx`.
- `src/components/kokonutui/ai-connect.tsx` — the "connect it right in the
  message" card (a tool call blocked on a missing app connection, with an
  OAuth-style connect flow). Deps: `lucide-react`, `motion` (both already in
  `package.json`). No registry deps. Used by `src/components/settings/McpConnectPanel.tsx`
  (the MCP connect-prompt UI — Settings → Connections).

### Shared helpers

- `cn` helper: `src/lib/utils.ts` (`clsx` + `tailwind-merge`).
- shadcn base components: `src/components/ui/`.
