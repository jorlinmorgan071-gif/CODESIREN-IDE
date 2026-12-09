// server/src/orchestration/model-router.ts
// SINGLE Model Router. Picks the best available engine:
//   1. Ollama (local, offline-capable) — preferred when available
//   2. OpenRouter (cloud) — fallback when Ollama is down and API key is set
//   3. Stub — last resort (synthetic output, no LLM needed)
//
// Per directive Section 1: the donor project's local-runtime techniques become HOW
// the `offline → Ollama` branch is *built* — not a second router living next to it.

import { createHash } from 'node:crypto';
import { config } from '../config.js';
import type { EngineId, ModelRouterRequest, ModelRouterChunk, RouterMessage } from '../types.js';
import { OllamaEngine, checkOllamaAvailable } from './engines/ollama.js';
import { AnthropicEngine } from './engines/anthropic.js';
import { GroqEngine } from './engines/groq.js';
import { withRetry } from './engines/_retry.js';
import { extractText } from './content-blocks.js';
import { getRoutingForAgent } from './agent-routing.js';

export interface InferenceEngine {
  id: EngineId;
  stream(req: ModelRouterRequest): AsyncGenerator<ModelRouterChunk>;
}

// ── Stub engine ──────────────────────────────────────────────────────────
// Streams a deterministic synthetic response so we can prove the end-to-end
// plumbing (AgentManager.send() → agent.execute() → model-router.stream() →
// agent:chunk WS event → UI) without any external API key.
//
// In Step 2 the stub also emits mode-shaped output so the react/codeact
// strategy loops actually exercise tool dispatch, LoopGuard, and the trace
// recorder. For 'react' it emits one Thought/Action/Action Input cycle then
// a Final Answer. For 'codeact' it emits a ```python block then a final
// answer. For 'single-shot' it emits a plain response.
class StubEngine implements InferenceEngine {
  id: EngineId = 'stub';

  async *stream(req: ModelRouterRequest): AsyncGenerator<ModelRouterChunk> {
    const lastUser = [...req.messages].reverse().find((m) => m.role === 'user');
    const userText = extractText(lastUser?.content ?? '');
    const agentLine = `[${req.agentId}] routing domain=${req.domain} mode=${req.executionMode} engine=stub`;

    let body: string;
    // Detect whether this is the first turn (no Observation yet) or a follow-up
    // (the strategy fed back an Observation/Output/Result message).
    // The donor's react/codeact loops feed observations back as user messages.
    const isFollowUp = req.messages.length > 2 &&
      /(?:^Observation:|^Output:|^Result:)/m.test(extractText(req.messages[req.messages.length - 1]?.content ?? ''));

    // Step 4: CAD-specific stub output. When the system prompt mentions build123d,
    // emit a valid build123d script that produces a 10mm cube with fillets.
    const systemPrompt = extractText(req.messages[0]?.content ?? '');
    const isBuild123dRequest = systemPrompt.includes('build123d') && systemPrompt.includes('export_stl');

    if (isBuild123dRequest) {
      // Emit a real build123d script that the sidecar can execute.
      // This proves the full CAD pipeline: LLM → script → sidecar → STL.
      // Simple box — the point is proving the pipeline, not CAD sophistication.
      body = [
        `Here's a build123d script for: ${userText.slice(0, 100)}\n`,
        '\n',
        '```python\n',
        'from build123d import *\n',
        '\n',
        'with BuildPart() as p:\n',
        '    Box(10, 10, 10)\n',
        '\n',
        'result_part = p.part\n',
        "export_stl(result_part, 'output.stl')\n",
        '```\n',
      ].join('');
    } else if (req.executionMode === 'react') {
      if (isFollowUp) {
        // Second turn — emit the Final Answer now that we have the calculator result.
        body = [
          agentLine + '\n',
          '\n',
          'Thought: I now know the answer. The calculator returned 84, so the test\n',
          'assertion should expect 84 from the redirect-count function.\n',
          'Final Answer: Use a unit test asserting `expect(redirect_count).toBe(84)`\n',
          'after running 12 batches of 7 redirects each. Cover the edge case where\n',
          `the original prompt was: "${userText.slice(0, 80)}".`,
        ].join('');
      } else {
        // First turn — emit the Action.
        body = [
          agentLine + '\n',
          '\n',
          'Thought: I should compute the arithmetic first to ground my test assertion.\n',
          'Action: calculator\n',
          'Action Input: {"expression":"12 * 7"}\n',
        ].join('');
      }
    } else if (req.executionMode === 'codeact') {
      if (isFollowUp) {
        // Second turn — code already ran, emit the Final Answer.
        body = [
          agentLine + '\n',
          '\n',
          'Thought: The output is 55. To verify this in a test, write a unit test\n',
          'that calls the function and asserts the result equals 55.\n',
          '\n',
          'Final Answer: The sum of squares from 1 to 5 is 55. Write a test like\n',
          '`expect(sum_of_squares(5)).toBe(55)` covering inputs 1, 5, and 0 (edge).\n',
          `Original prompt: "${userText.slice(0, 80)}".`,
        ].join('');
      } else {
        // First turn — emit the ```python block.
        body = [
          agentLine + '\n',
          '\n',
          'Let me compute the sum of squares 1..5 with a quick Python one-liner:\n',
          '\n',
          '```python\n',
          'print(sum(x*x for x in range(1, 6)))\n',
          '```\n',
        ].join('');
      }
    } else {
      // single-shot — plain response
      body = [
        agentLine + '\n',
        '\n',
        `I am the agent for domain ${req.domain}. I received your request:\n`,
        `"\n${userText}\n"\n`,
        '\n',
        'Step 0/2 end-to-end proof: this response was streamed token-by-token through\n',
        'AgentManager.send() → agent.execute() → dispatcher → ModelRouter.stream() →\n',
        'the single WebSocket server → the Chat Panel. No LLM API key was required.\n',
        '\n',
        'When OPENROUTER_API_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY) is set,\n',
        'the router will pick a real engine instead. The offline→Ollama branch\n',
        '(directive Section 1) is wired up in a later step.\n',
      ].join('');
    }

    const segments = body.match(/[\s\S]{1,12}/g) ?? [body];
    for (const seg of segments) {
      await sleep(8);
      yield { delta: seg, done: false };
    }
    yield { delta: '', done: true };
  }
}

// ── OpenRouter engine (real LLM via gateway) ─────────────────────────────
// Activated only if OPENROUTER_API_KEY is set. Uses fetch + ReadableStream per
// PDF Section 20 streaming guidance.
class OpenRouterEngine implements InferenceEngine {
  id: EngineId = 'openrouter';

  async *stream(req: ModelRouterRequest): AsyncGenerator<ModelRouterChunk> {
    // UPR Phase 4 — use routed model if configured, else fall back to domain-based picking
    const routing = getRoutingForAgent(req.agentId);
    const model = routing?.providerId === 'openrouter'
      ? routing.modelId
      : pickModelForDomain(req.domain);
    const body = {
      model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 1024,
      stream: true,
    };

    // UPR Phase 1 Step 2a — retry transient failures (429/5xx/network errors)
    // via the shared withRetry helper. Pre-Step-2a this engine just yielded
    // an error delta and terminated on any non-OK response.
    let lastErrText = '(no response body)';
    const retryResult = await withRetry(
      async () => {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${config.OPENROUTER_API_KEY}`,
            'HTTP-Referer': 'https://code-siren.local',
            'X-Title': 'Code Siren',
          },
          body: JSON.stringify(body),
        });
        if (!r.ok) {
          lastErrText = await r.text().catch(() => '(no response body)');
          return { ok: false as const, status: r.status };
        }
        if (!r.body) {
          // No body — treat as a non-retryable failure
          return { ok: false as const, status: 500 };
        }
        return { ok: true as const, value: r };
      },
      { engineLabel: 'openrouter', signal: req.signal },
    );

    if (!retryResult.ok) {
      if (retryResult.networkError) {
        yield { delta: `[router] OpenRouter connection failed: ${retryResult.networkError}`, done: false };
      } else {
        yield { delta: `[router] OpenRouter error ${retryResult.status}: ${lastErrText.slice(0, 200)}`, done: false };
      }
      yield { delta: '', done: true };
      return;
    }

    const res = retryResult.value;
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') {
          yield { delta: '', done: true };
          return;
        }
        try {
          const json = JSON.parse(data);
          const delta = json.choices?.[0]?.delta?.content ?? '';
          if (delta) yield { delta, done: false };
        } catch {
          // skip malformed SSE line
        }
      }
    }
    yield { delta: '', done: true };
  }
}

function pickModelForDomain(domain: string): string {
  // PDF Section 02 routing intent: coding→DeepSeek, architecture→Claude,
  // docs→GPT, vision→GPT-4o Vision, offline→Ollama.
  switch (domain) {
    case 'ARCHITECT':
    case 'SECURITY':
    case 'REVIEW':
    case 'PERFORMANCE':
      return 'anthropic/claude-sonnet-5';
    case 'FRONTEND':
    case 'BACKEND':
    case 'QA':
      return 'deepseek/deepseek-coder';
    case 'DOCUMENTATION':
    case 'DEPLOYMENT':
      return 'openai/gpt-4o';
    default:
      return 'anthropic/claude-sonnet-5';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Router ───────────────────────────────────────────────────────────────

class ModelRouter {
  private engines = new Map<EngineId, InferenceEngine>();
  private preferredEngine: EngineId = 'stub';
  private ollamaChecked = false;

  // Phase A Section 8: embedding cache — avoids re-embedding identical text.
  // Keyed by a hash of the input text. TTL 5 minutes (embeddings don't change
  // for the same text — they're deterministic). In-memory only (not persisted).
  private embedCache = new Map<string, { embedding: number[]; expiresAt: number }>();
  private static EMBED_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

  constructor() {
    this.engines.set('stub', new StubEngine());
    this.engines.set('ollama', new OllamaEngine());

    if (config.OPENROUTER_API_KEY) {
      this.engines.set('openrouter', new OpenRouterEngine());
      console.log('[router] OpenRouter engine available (OPENROUTER_API_KEY set)');
    }
    // Phase A Section 6: register Anthropic + Groq engines when API keys are present.
    if (config.ANTHROPIC_API_KEY) {
      this.registerEngine(new AnthropicEngine());
    }
    if (config.GROQ_API_KEY) {
      this.registerEngine(new GroqEngine());
    }

    // ── Register OpenAI-compatible engines for all additional providers ──
    // Each provider that has an API key gets its own engine instance.
    // The engine is generic — it works with any OpenAI-compatible API.
    this.registerOpenAICompatibleEngines();

    // Check Ollama availability asynchronously — don't block startup
    this.initOllama();
  }

  /**
   * Register OpenAI-compatible engines for all providers in the config
   * that have API keys. This covers: OpenAI, Gemini, DeepSeek, Moonshot,
   * Qwen, Zhipu, Mistral, StepFun, BytePlus, MiniMax, Xiaomi, LM Studio,
   * Kilo Code.
   */
  private registerOpenAICompatibleEngines(): void {
    // Dynamic import to avoid circular dependency at module load time
    // and to handle the .js→.ts resolution in the test environment.
    import('./engines/openai-compatible.js')
      .then(({ OpenAICompatibleEngine }) => {
        const providers: Array<{ id: string; apiKey: string; apiUrl: string; defaultModel: string; envVar: string }> = [
          { id: 'openai', apiKey: config.OPENAI_API_KEY || '', apiUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o', envVar: 'OPENAI_API_KEY' },
          { id: 'gemini', apiKey: config.GEMINI_API_KEY || '', apiUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-1.5-flash', envVar: 'GEMINI_API_KEY' },
          { id: 'deepseek', apiKey: config.DEEPSEEK_API_KEY || '', apiUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat', envVar: 'DEEPSEEK_API_KEY' },
          { id: 'moonshot', apiKey: config.MOONSHOT_API_KEY || '', apiUrl: 'https://api.moonshot.cn/v1', defaultModel: 'moonshot-v1-8k', envVar: 'MOONSHOT_API_KEY' },
          { id: 'qwen', apiKey: config.QWEN_API_KEY || '', apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen-plus', envVar: 'QWEN_API_KEY' },
          { id: 'zhipu', apiKey: config.ZHIPU_API_KEY || '', apiUrl: 'https://open.bigmodel.cn/api/paas/v4', defaultModel: 'glm-4-flash', envVar: 'ZHIPU_API_KEY' },
          { id: 'mistral', apiKey: config.MISTRAL_API_KEY || '', apiUrl: 'https://api.mistral.ai/v1', defaultModel: 'mistral-large-latest', envVar: 'MISTRAL_API_KEY' },
          { id: 'stepfun', apiKey: config.STEPFUN_API_KEY || '', apiUrl: 'https://api.stepfun.com/v1', defaultModel: 'step-1-8k', envVar: 'STEPFUN_API_KEY' },
          { id: 'byteplus', apiKey: config.BYTEPLUS_API_KEY || '', apiUrl: 'https://ark.cn-beijing.volces.com/api/v3', defaultModel: 'doubao-pro-32k', envVar: 'BYTEPLUS_API_KEY' },
          { id: 'minimax-llm', apiKey: config.MINIMAX_API_KEY || '', apiUrl: 'https://api.minimax.chat/v1', defaultModel: 'abab6.5-chat', envVar: 'MINIMAX_API_KEY' },
          { id: 'xiaomi', apiKey: config.XIAOMI_API_KEY || '', apiUrl: 'https://api.mimo.xiaomi.com/v1', defaultModel: 'mimo-v1', envVar: 'XIAOMI_API_KEY' },
          { id: 'lmstudio', apiKey: config.LMSTUDIO_API_KEY || 'lm-studio', apiUrl: 'http://127.0.0.1:1234/v1', defaultModel: 'local-model', envVar: 'LMSTUDIO_API_KEY' },
          { id: 'kilocode', apiKey: config.KILOCODE_API_KEY || '', apiUrl: 'https://code.kilocode.ai/api/v1', defaultModel: 'kilo-default', envVar: 'KILOCODE_API_KEY' },
          // Phase 5+ expansion: gateway aggregators + xAI Grok (all OpenAI-compatible)
          { id: 'experientiallabs', apiKey: config.EXPERIENTIAL_LABS_API_KEY || '', apiUrl: 'https://api.experientiallabs.ai/v1', defaultModel: 'gpt-4o-mini', envVar: 'EXPERIENTIAL_LABS_API_KEY' },
          { id: 'apinex', apiKey: config.APINEX_API_KEY || '', apiUrl: 'https://api.apinex.bond/v1', defaultModel: 'free/glm-5.3-flash', envVar: 'APINEX_API_KEY' },
          { id: 'xai', apiKey: config.XAI_API_KEY || '', apiUrl: 'https://api.x.ai/v1', defaultModel: 'grok-4-fast', envVar: 'XAI_API_KEY' },
        ];

        for (const p of providers) {
          if (p.apiKey) {
            this.engines.set(p.id as EngineId, new OpenAICompatibleEngine({
              id: p.id as EngineId,
              apiUrl: p.apiUrl,
              apiKey: p.apiKey,
              defaultModel: p.defaultModel,
            }));
            console.log(`[router] ${p.id} engine available (${p.envVar} set)`);
          }
        }
      })
      .catch((err) => console.warn('[router] failed to load OpenAI-compatible engines:', err));
  }

  private async initOllama(): Promise<void> {
    try {
      const check = await checkOllamaAvailable();
      this.ollamaChecked = true;
      if (check.available) {
        this.preferredEngine = 'ollama';
        console.log(`[router] Ollama available — ${check.models.length} model(s), preferred engine set to ollama`);
        if (check.models.length > 0) {
          console.log(`[router] Ollama models: ${check.models.map(m => m.name).join(', ')}`);
        }
      } else if (config.OPENROUTER_API_KEY) {
        this.preferredEngine = 'openrouter';
        console.log(`[router] Ollama not available (${check.error}), using OpenRouter as preferred engine`);
      } else if (config.ANTHROPIC_API_KEY) {
        // UPR Phase 1 Step 1 — Anthropic was registered (constructor line 251)
        // but unreachable through pickEngine() because the preferred-engine
        // cascade only considered 'ollama' and 'openrouter'. Now reachable.
        this.preferredEngine = 'anthropic';
        console.log(`[router] Ollama not available (${check.error}), no OpenRouter key — using Anthropic as preferred engine`);
      } else if (config.GROQ_API_KEY) {
        // UPR Phase 1 Step 1 — same fix for Groq. Groq is free-tier-friendly
        // so it's a sensible preferred engine when nothing else is available.
        this.preferredEngine = 'groq';
        console.log(`[router] Ollama not available (${check.error}), no OpenRouter/Anthropic keys — using Groq as preferred engine`);
      } else {
        this.preferredEngine = 'stub';
        console.log(`[router] Ollama not available (${check.error}), no cloud keys — using stub engine`);
      }
    } catch (err: any) {
      console.log(`[router] Ollama check failed: ${err.message}`);
      // Mirror the same fallback chain here for symmetry.
      this.preferredEngine = config.OPENROUTER_API_KEY ? 'openrouter'
        : (config.ANTHROPIC_API_KEY ? 'anthropic'
          : (config.GROQ_API_KEY ? 'groq' : 'stub'));
    }
  }

  pickEngine(req: ModelRouterRequest): InferenceEngine {
    // UPR Phase 4 — consult agent routing config first.
    // If a routing assignment exists for this agent, use the configured engine.
    // This replaces the hardcoded preferredEngine cascade for configured agents.
    const routing = getRoutingForAgent(req.agentId);
    if (routing && this.engines.has(routing.engine)) {
      return this.engines.get(routing.engine)!;
    }

    // Legacy fallback: explicit per-request engine override
    const requestedEngine = req.engine;
    if (requestedEngine && this.engines.has(requestedEngine)) {
      return this.engines.get(requestedEngine)!;
    }

    // Use the preferred engine determined at startup
    if (this.preferredEngine === 'ollama' && this.engines.has('ollama')) {
      return this.engines.get('ollama')!;
    }
    if (this.preferredEngine === 'openrouter' && this.engines.has('openrouter')) {
      return this.engines.get('openrouter')!;
    }
    // UPR Phase 1 Step 1 — Anthropic + Groq now also reachable as preferred
    if (this.preferredEngine === 'anthropic' && this.engines.has('anthropic')) {
      return this.engines.get('anthropic')!;
    }
    if (this.preferredEngine === 'groq' && this.engines.has('groq')) {
      return this.engines.get('groq')!;
    }

    // Fallback: try Ollama first (it might have come online since startup)
    if (!this.ollamaChecked && this.engines.has('ollama')) {
      return this.engines.get('ollama')!;
    }

    // Then OpenRouter
    if (this.engines.has('openrouter')) {
      return this.engines.get('openrouter')!;
    }

    // UPR Phase 1 Step 1 — Anthropic + Groq now in the fallback chain too,
    // so a per-call request that misses the preferred engine still gets a
    // real LLM if any cloud key is configured.
    if (this.engines.has('anthropic')) {
      return this.engines.get('anthropic')!;
    }
    if (this.engines.has('groq')) {
      return this.engines.get('groq')!;
    }

    // Last resort: stub
    return this.engines.get('stub')!;
  }

  /** Force a re-check of Ollama availability (e.g. after the user starts ollama serve). */
  async recheckEngines(): Promise<{ ollama: boolean; preferred: EngineId }> {
    await this.initOllama();
    return {
      ollama: this.preferredEngine === 'ollama',
      preferred: this.preferredEngine,
    };
  }

  getPreferredEngine(): EngineId {
    return this.preferredEngine;
  }

  /**
   * Return the engine that this exact request will use without changing routing
   * policy. Direct-editor evidence uses this disclosure rather than guessing a
   * provider or hardcoding a model name.
   */
  getSelectedEngineId(req: ModelRouterRequest): EngineId {
    return this.pickEngine(req).id;
  }

  /**
   * Phase A Section 6: register a custom engine at runtime.
   *
   * Minimal API — no validation, no health check, no priority change.
   * The engine is added to the map + can be selected via req.engine
   * (explicit selection). The existing priority chain (Ollama → OpenRouter
   * → stub) is unchanged.
   *
   * This is the public extension point for adding new providers without
   * modifying the ModelRouter class itself.
   */
  registerEngine(engine: InferenceEngine): void {
    this.engines.set(engine.id, engine);
    console.log(`[router] engine registered: ${engine.id}`);
  }

  /**
   * Check whether an engine is registered (used by tests + the engines API).
   */
  hasEngine(id: EngineId): boolean {
    return this.engines.has(id);
  }

  stream(req: ModelRouterRequest): AsyncGenerator<ModelRouterChunk> {
    const engine = this.pickEngine(req);
    console.log(`[router] engine=${engine.id} domain=${req.domain} mode=${req.executionMode} agent=${req.agentId}`);
    return engine.stream(req);
  }

  /**
   * Embed text using the same engine-preference pattern as stream().
   * Uses Ollama /api/embeddings when ollama is active, OpenAI text-embedding-3-small
   * when openrouter/openai key is set. Falls back to a hash-based pseudo-embedding
   * for the stub engine (deterministic, 768 dims — same as pgvector column).
   *
   * This is NOT a third routing system — it reuses the same engine selection
   * as stream(), just calling the embedding endpoint instead of chat.
   *
   * Phase A Section 8: in-memory cache (5-min TTL) avoids re-embedding
   * identical text. Embeddings are deterministic for the same text — caching
   * is safe + saves ~50ms per hit (Ollama) or ~100ms (OpenAI).
   */
  async embed(text: string): Promise<number[]> {
    const text_ = text.slice(0, 8000); // truncate to avoid token limits

    // Phase A Section 8: check cache first
    const cacheKey = this.hashText(text_);
    const cached = this.embedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.embedding; // cache hit — skip the embed call
    }

    // Cache miss — embed normally
    const embedding = await this.embedUncached(text_);

    // Store in cache
    this.embedCache.set(cacheKey, {
      embedding,
      expiresAt: Date.now() + ModelRouter.EMBED_CACHE_TTL_MS,
    });

    return embedding;
  }

  /** The actual embed logic (without cache) — called on cache miss. */
  private async embedUncached(text_: string): Promise<number[]> {
    if (this.preferredEngine === 'ollama') {
      try {
        const OLLAMA_HOST = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434';
        const model = process.env.OLLAMA_EMBED_MODEL ?? process.env.OLLAMA_DEFAULT_MODEL ?? 'llama3.2';
        const res = await fetch(`${OLLAMA_HOST}/api/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: text_ }),
        });
        if (res.ok) {
          const data = await res.json() as { embedding?: number[] };
          if (data.embedding && data.embedding.length > 0) {
            // Pad or truncate to 768 dims to match the pgvector column
            return padTo768(data.embedding);
          }
        }
      } catch { /* fall through to OpenAI */ }
    }

    // Try OpenAI embeddings (if key is set)
    if (config.OPENAI_API_KEY || config.OPENROUTER_API_KEY) {
      try {
        const key = config.OPENAI_API_KEY ?? config.OPENROUTER_API_KEY!;
        const res = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`,
          },
          body: JSON.stringify({ model: 'text-embedding-3-small', input: text_ }),
        });
        if (res.ok) {
          const data = await res.json() as { data?: Array<{ embedding?: number[] }> };
          if (data.data?.[0]?.embedding) {
            return padTo768(data.data[0].embedding);
          }
        }
      } catch { /* fall through to stub */ }
    }

    // Stub: hash-based pseudo-embedding (deterministic, 768 dims)
    return pseudoEmbed(text_);
  }

  /**
   * Phase A Section 8: hash text for cache key.
   * Uses Node's crypto.createHash('sha256') — fast, deterministic, no collisions
   * for practical text inputs.
   */
  private hashText(text: string): string {
    return createHash('sha256').update(text).digest('hex');
  }

  /** Phase A Section 8: clear the embed cache (for tests). */
  clearEmbedCache(): void {
    this.embedCache.clear();
  }

  /** Phase A Section 8: get cache size (for tests). */
  getEmbedCacheSize(): number {
    return this.embedCache.size;
  }
}

/**
 * Pad or truncate an embedding vector to 768 dimensions (matching the pgvector column).
 */
function padTo768(vec: number[]): number[] {
  if (vec.length === 768) return vec;
  if (vec.length > 768) return vec.slice(0, 768);
  return [...vec, ...new Array(768 - vec.length).fill(0)];
}

/**
 * Pseudo-embedding for the stub engine — deterministic hash-based vector.
 * Not semantically meaningful, but allows the Memory Engine to work end-to-end
 * without a real LLM. When Ollama/OpenAI is available, real embeddings are used.
 */
function pseudoEmbed(text: string): number[] {
  const vec = new Array(768).fill(0);
  // Simple hash-based pseudo-embedding: distribute hash values across dimensions
  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i);
    vec[i % 768] += (charCode / 128) - 0.5;
  }
  // Normalize to unit length
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map(v => v / norm);
}

export const modelRouter = new ModelRouter();
