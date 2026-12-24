// server/src/orchestration/strategies/action-parser.ts
// Run 5 — the ONE Action/Action-Input parser shared by every execution
// strategy (react, codeact, …). Previously codeact.ts had its own parser
// that stopped input at the first blank line, silently truncating
// pretty-printed JSON tool arguments.

/**
 * Parse `Action: <tool>` + `Action Input: <args>` from a model response.
 *
 * The input after the `Action Input:` marker may be:
 *   - a single-line JSON object        → taken as-is
 *   - a pretty-printed multi-line JSON → the first balanced {...} object
 *   - a fenced ```json block           → fence stripped, object read
 *   - a plain string                    → the first line
 *   - missing                          → '{}'
 *
 * Returns null when no `Action:` marker exists.
 */
export function parseAction(text: string): [string, string] | null {
  const actionMatch = /^Action:\s*(.+)$/m.exec(text);
  if (!actionMatch) return null;
  const action = actionMatch[1].trim();
  const marker = /^Action Input:[ \t]*/m.exec(text.slice(actionMatch.index));
  if (!marker) return [action, '{}'];
  const rest = text
    .slice(actionMatch.index + marker.index + marker[0].length)
    .replace(/^\s*```(?:json)?\s*/, '')
    .trimStart();
  const input = rest.startsWith('{') ? readJsonObject(rest) : null;
  return [action, input ?? (rest.split('\n')[0].trim() || '{}')];
}

/** Returns the first balanced {...} object, ignoring braces inside strings. */
function readJsonObject(text: string): string | null {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(0, i + 1);
  }
  return null;
}
