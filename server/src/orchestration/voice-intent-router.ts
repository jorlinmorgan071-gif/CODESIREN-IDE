// server/src/orchestration/voice-intent-router.ts
// Phase B / Phase 2: Hands-Free — Voice-to-Code-Written v2.
//
// Classifies voice transcripts into { type, params?, confidence } using a
// structured LLM call with a strict JSON schema. Biases toward 'chat' on
// low confidence — ambiguous input never triggers a write/exec path.
//
// v2 scope (items 5 + 21): SEVEN structured capabilities + chat fallback:
//   - write-route      → BackendAgent.generateRoute()
//   - write-migration  → DatabaseAgent.designMigration()
//   - write-component  → UIDesigner.generateComponent()
//   - write-test       → architect/code-review (generate a test file)
//   - refactor         → architect (refactor an existing file)
//   - terminal         → terminal agent (shell command; classify-command preview)
//   - code             → architect (free-form code generation)
//
// Everything else falls through to 'chat'. v2 also adds editing of existing
// files (refactor), free-form code (code), test generation (write-test), and
// shell commands (terminal). The wake-word helpers (WAKE_WORDS / stripWakeWord
// / containsWakeWord) are the single source of truth shared with the client
// detector (item 21) so the spoken wake word is never forwarded as the command.

import { modelRouter } from './model-router.js';

export type VoiceIntentType =
  | 'chat'
  | 'write-route'
  | 'write-migration'
  | 'write-component'
  | 'write-test'
  | 'refactor'
  | 'terminal'
  | 'code';

// ── Params shapes for each capability ───────────────────────────────────

export interface WriteRouteParams {
  routeName: string;       // e.g. "login" → src/routes/login.ts
  description: string;     // e.g. "POST /api/login — authenticate user and return JWT"
  method?: string;         // GET | POST | PUT | DELETE (optional)
  path?: string;           // e.g. "/api/login" (optional, defaults to /api/<routeName>)
  isPublic?: boolean;      // true = skip requireAuth (e.g. login/register). Default: false.
}

export interface WriteMigrationParams {
  description: string;     // e.g. "add a users table with id, email, password_hash, created_at"
}

export interface WriteComponentParams {
  componentName: string;   // e.g. "UserCard" → UserCard.tsx
  description: string;     // e.g. "a card showing user avatar, name, and email"
  componentPath?: string;  // e.g. "app/src/components/ui/UserCard.tsx" (optional, auto-generated if absent)
  includeIcons?: boolean;  // include lucide-react import
  includeAnimation?: boolean; // include motion/react import
}

export interface WriteTestParams {
  targetFile: string;       // e.g. "foo.ts" → generate foo.test.ts
  description: string;      // e.g. "unit tests for the login handler"
}

export interface RefactorParams {
  targetFile: string;       // e.g. "src/auth/login.ts"
  description: string;      // e.g. "use async/await instead of .then chains"
}

export interface TerminalParams {
  command: string;          // e.g. "npm test" — goes through classify-command + Ghost-Mode approval
  description?: string;     // optional human-readable intent (e.g. "open terminal" when command is "")
}

export interface CodeParams {
  description: string;      // free-form code request, e.g. "write a function that hashes passwords"
  language?: string;        // e.g. "typescript", "python" (optional)
}

export type WriteParams =
  | WriteRouteParams
  | WriteMigrationParams
  | WriteComponentParams
  | WriteTestParams
  | RefactorParams
  | TerminalParams
  | CodeParams;

export interface VoiceIntent {
  type: VoiceIntentType;
  params?: WriteParams;
  confidence: number;      // 0..1 — below CONFIDENCE_THRESHOLD, defaults to 'chat'
  rawResponse: string;     // for debugging / trace
}

export const CONFIDENCE_THRESHOLD = 0.7;  // below this, always 'chat'

// ── Wake words (item 21) ────────────────────────────────────────────────
//
// Always-on detection happens client-side (Web Audio API); this list is the
// single source of truth the server uses to strip a leading wake word from a
// transcript before classification, so "Hey Code Siren run the tests" is
// classified as the terminal intent "run the tests", not as chat.

export const WAKE_WORDS = ['hey code siren', 'hey siren', 'jarvis'] as const;

// The trigger phrase (distinct from the wake word) is an explicit "go" command
// used in push-to-speak mode. It does NOT overlap with the wake words.
const TRIGGER_PHRASE_PATTERNS: RegExp[] = [
  /^go\s*,?\s*siren\b/i,
  /^that'?s?\s+it\s*,?\s*siren\b/i,
  /\bgo\s*,?\s*siren\b/i,
];

/**
 * Check if a transcript contains the trigger phrase.
 */
export function containsTriggerPhrase(transcript: string): boolean {
  const trimmed = transcript.trim().toLowerCase();
  return TRIGGER_PHRASE_PATTERNS.some(p => p.test(trimmed));
}

/**
 * Strip the trigger phrase from the transcript, returning the remainder.
 */
export function stripTriggerPhrase(transcript: string): string {
  let result = transcript;
  for (const p of TRIGGER_PHRASE_PATTERNS) {
    result = result.replace(p, '').trim();
  }
  return result;
}

/**
 * Check if a transcript starts with a wake word ("hey code siren", "hey siren",
 * "jarvis"). Used by the server to decide whether a wake-word event fired.
 */
export function containsWakeWord(transcript: string): boolean {
  const lower = transcript.trim().toLowerCase();
  return WAKE_WORDS.some(w => lower.startsWith(w));
}

/**
 * Strip a leading wake word from a transcript, returning the remainder (the
 * actual command). Used after the client wake-word detector fires so the wake
 * word itself isn't classified as part of the intent.
 */
export function stripWakeWord(transcript: string): string {
  let result = transcript.trim();
  for (const w of WAKE_WORDS) {
    // Allow flexible whitespace + optional punctuation between the wake word
    // and the command: "Hey Code Siren, run the tests" → "run the tests".
    const re = new RegExp(`^\\s*${w.replace(/\s+/g, '\\s+')}\\s*[,\\.!?]?\\s*`, 'i');
    result = result.replace(re, '');
  }
  return result.trim();
}

const SYSTEM_PROMPT = `You are a voice intent classifier for Code Siren, an AI-powered IDE.
Your job: classify the user's spoken request as one of: "chat", "write-route", "write-migration", "write-component", "write-test", "refactor", "terminal", or "code".

"write-route" means: CREATE a NEW backend API route (Express.js).
  Examples: "add a login route", "create a POST /api/register endpoint", "scaffold a users route"

"write-migration" means: CREATE a NEW database migration (SQL file).
  Examples: "create a migration for a users table", "add a migration for user profiles",
  "I need a migration to add a created_at column"

"write-component" means: CREATE a NEW React/UI component.
  Examples: "create a UserCard component", "add a button component with animation",
  "make a sidebar component with icons"

"write-test" means: CREATE a NEW test file for an EXISTING source file the user named.
  Examples: "create a test file for foo.ts", "write tests for the login handler",
  "add unit tests for src/auth/login.ts"

"refactor" means: MODIFY/REFACTOR an EXISTING file the user named (not create a new one).
  Examples: "refactor foo.ts to use async/await", "simplify the login function",
  "rename the validateUser helper in src/auth/login.ts"

"terminal" means: RUN a shell command (build, test, install, git, etc.).
  Examples: "run the tests", "install lodash", "git status", "build the project",
  "open the terminal" (command may be empty when the user just wants the terminal open)

"code" means: a FREE-FORM code request that doesn't fit a structured write path
  (not a route/migration/component/test/refactor/terminal).
  Examples: "write me a function that hashes passwords", "generate a regex for validating emails",
  "write a Python script to rename files"

"chat" means: anything else — questions, discussions, ambiguous requests.
  Examples: "how do I add a login route?" (asking HOW, not DO it),
  "explain how JWT auth works", "what's the difference between POST and PUT?"

Respond with ONLY a JSON object, no markdown fences, no explanation.

For "chat":
{"type": "chat", "confidence": 0.0}

For "write-route":
{"type": "write-route", "confidence": 0.95, "params": {"routeName": "login", "description": "POST /api/login — authenticate user and return JWT", "method": "POST", "path": "/api/login", "isPublic": true}}

For "write-migration":
{"type": "write-migration", "confidence": 0.92, "params": {"description": "create a users table with id, email, password_hash, created_at"}}

For "write-component":
{"type": "write-component", "confidence": 0.90, "params": {"componentName": "UserCard", "description": "a card showing user avatar, name, and email", "includeIcons": true, "includeAnimation": false}}

For "write-test":
{"type": "write-test", "confidence": 0.90, "params": {"targetFile": "foo.ts", "description": "unit tests for the login handler"}}

For "refactor":
{"type": "refactor", "confidence": 0.88, "params": {"targetFile": "src/auth/login.ts", "description": "use async/await instead of .then chains"}}

For "terminal":
{"type": "terminal", "confidence": 0.90, "params": {"command": "npm test", "description": "run the test suite"}}

For "code":
{"type": "code", "confidence": 0.85, "params": {"description": "write a function that hashes passwords using bcrypt", "language": "typescript"}}

Rules:
1. If the request is ambiguous or you're not sure, return "chat" with low confidence.
2. routeName: valid filename (lowercase, hyphens, no spaces): "login", "user-profile".
3. componentName: PascalCase: "UserCard", "Sidebar", "LoginButton".
4. targetFile: the relative path the user actually named ("foo.ts", "src/auth/login.ts"). If the user did NOT name a specific file, return "chat" — do NOT invent one.
5. description: one-line summary of what to do.
6. isPublic: true ONLY for routes that DON'T need auth (login, register). Default: false.
7. confidence: 0.0..1.0. Below 0.7 → forced to chat.
8. If the user mentions multiple files or multiple actions, return "chat" (one at a time).
9. For terminal: command is the exact shell command ("npm test", "git status"). If the user says only "open the terminal", set command="" and description="open terminal".
10. For code: language is optional (only if the user named one).
11. Distinguish "write-test" (new test file) from "refactor" (modify existing source): "write tests for foo.ts" → write-test; "refactor foo.ts" → refactor.`;

const VALID_TYPES: readonly string[] = [
  'chat', 'write-route', 'write-migration', 'write-component',
  'write-test', 'refactor', 'terminal', 'code',
];

/**
 * Classify a voice transcript into a VoiceIntent.
 * Fails safe to 'chat' on any error.
 */
export async function classifyIntent(transcript: string): Promise<VoiceIntent> {
  const cleanedTranscript = transcript.trim();
  if (!cleanedTranscript) {
    return { type: 'chat', confidence: 0, rawResponse: '' };
  }

  let rawResponse = '';
  try {
    const stream = modelRouter.stream({
      agentId: 'voice-intent-router',
      domain: 'BACKEND' as any,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: cleanedTranscript },
      ],
      temperature: 0.1,
      maxTokens: 256,
      executionMode: 'single-shot',
    });

    for await (const chunk of stream) {
      if (chunk.done) break;
      rawResponse += chunk.delta;
    }
  } catch (err: any) {
    console.warn(`[voice-intent-router] LLM call failed: ${err.message} — defaulting to chat`);
    return { type: 'chat', confidence: 0, rawResponse: `ERROR: ${err.message}` };
  }

  return parseIntentResponse(rawResponse);
}

/**
 * Parse a raw LLM response string into a VoiceIntent. Pure + exported so it
 * can be unit-tested without mocking the ModelRouter.
 */
export function parseIntentResponse(rawResponse: string): VoiceIntent {
  try {
    let jsonStr = rawResponse.trim();
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) {
      jsonStr = fenceMatch[1].trim();
    }

    const parsed = JSON.parse(jsonStr) as {
      type?: string;
      confidence?: number;
      params?: any;
    };

    if (!VALID_TYPES.includes(parsed.type ?? '')) {
      console.warn(`[voice-intent-router] invalid type "${parsed.type}" — defaulting to chat`);
      return { type: 'chat', confidence: 0, rawResponse };
    }

    const confidence = typeof parsed.confidence === 'number'
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0;

    if (confidence < CONFIDENCE_THRESHOLD) {
      return { type: 'chat', confidence, rawResponse };
    }

    // ── Validate + sanitize params per type ────────────────────────────
    if (parsed.type === 'write-route') {
      const params = parsed.params;
      if (!params || typeof params.routeName !== 'string' || typeof params.description !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      const sanitizedRouteName = sanitizeFilename(params.routeName);
      if (!sanitizedRouteName) {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      return {
        type: 'write-route',
        confidence,
        params: {
          routeName: sanitizedRouteName,
          description: String(params.description).slice(0, 500),
          method: params.method ? String(params.method).toUpperCase().slice(0, 10) : undefined,
          path: params.path ? String(params.path).slice(0, 200) : undefined,
          isPublic: Boolean(params.isPublic),
        } as WriteRouteParams,
        rawResponse,
      };
    }

    if (parsed.type === 'write-migration') {
      const params = parsed.params;
      if (!params || typeof params.description !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      return {
        type: 'write-migration',
        confidence,
        params: { description: String(params.description).slice(0, 500) } as WriteMigrationParams,
        rawResponse,
      };
    }

    if (parsed.type === 'write-component') {
      const params = parsed.params;
      if (!params || typeof params.componentName !== 'string' || typeof params.description !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      const sanitized = sanitizeComponentName(params.componentName);
      if (!sanitized) {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      return {
        type: 'write-component',
        confidence,
        params: {
          componentName: sanitized,
          description: String(params.description).slice(0, 500),
          componentPath: params.componentPath ? String(params.componentPath).slice(0, 300) : undefined,
          includeIcons: Boolean(params.includeIcons),
          includeAnimation: Boolean(params.includeAnimation),
        } as WriteComponentParams,
        rawResponse,
      };
    }

    if (parsed.type === 'write-test') {
      const params = parsed.params;
      if (!params || typeof params.targetFile !== 'string' || typeof params.description !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      const target = sanitizeRelativePath(params.targetFile);
      if (!target) {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      return {
        type: 'write-test',
        confidence,
        params: {
          targetFile: target,
          description: String(params.description).slice(0, 500),
        } as WriteTestParams,
        rawResponse,
      };
    }

    if (parsed.type === 'refactor') {
      const params = parsed.params;
      if (!params || typeof params.targetFile !== 'string' || typeof params.description !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      const target = sanitizeRelativePath(params.targetFile);
      if (!target) {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      return {
        type: 'refactor',
        confidence,
        params: {
          targetFile: target,
          description: String(params.description).slice(0, 500),
        } as RefactorParams,
        rawResponse,
      };
    }

    if (parsed.type === 'terminal') {
      const params = parsed.params;
      if (!params || typeof params.command !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      // Cap command length; the actual safety check happens in classify-command
      // + the Ghost-Mode approval gate before execution.
      const command = String(params.command).slice(0, 500).trim();
      return {
        type: 'terminal',
        confidence,
        params: {
          command,
          description: params.description ? String(params.description).slice(0, 200) : undefined,
        } as TerminalParams,
        rawResponse,
      };
    }

    if (parsed.type === 'code') {
      const params = parsed.params;
      if (!params || typeof params.description !== 'string') {
        return { type: 'chat', confidence: 0, rawResponse };
      }
      return {
        type: 'code',
        confidence,
        params: {
          description: String(params.description).slice(0, 1000),
          language: params.language ? String(params.language).slice(0, 40) : undefined,
        } as CodeParams,
        rawResponse,
      };
    }

    return { type: 'chat', confidence, rawResponse };
  } catch (err: any) {
    console.warn(`[voice-intent-router] JSON parse failed: ${err.message} — defaulting to chat`);
    return { type: 'chat', confidence: 0, rawResponse };
  }
}

/** Sanitize a filename: lowercase, hyphens, no spaces. */
function sanitizeFilename(name: string): string {
  return name.toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Sanitize a component name: PascalCase, alphanumeric only. */
function sanitizeComponentName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9]/g, '');
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Sanitize a relative file path: keep alphanumerics, /, ., _, -, no leading
 * slash, no ".." traversal. Returns '' if the result is empty or escapes.
 */
function sanitizeRelativePath(path: string): string {
  let p = String(path).trim().replace(/\\/g, '/').replace(/^\.\//, '');
  p = p.replace(/[^a-zA-Z0-9_.\-\/]/g, '');
  if (!p || p.startsWith('/') || p.includes('..')) return '';
  return p;
}
