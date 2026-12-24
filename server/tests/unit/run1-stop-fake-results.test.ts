// server/tests/unit/run1-stop-fake-results.test.ts
// Run 1 directive: "Stop fake results (reliable)"
//
//   1. SentinelAgent reported a fabricated "threshold reached" finding for
//      every registered watch without reading any data. It must connect a
//      real data source per watch type, or return "not supported" and
//      create no finding.
//   2. Fabrication only had StubPrinterClient; nothing calls
//      setPrinterClient. Without a real printer, it must return
//      "no printer connected". The stub stays for tests only.
//
// Test required by the directive:
//   "with no data source or printer, nothing reports success or a finding."

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SentinelAgent, registerWatch, removeWatch, listWatches } from '../../src/agents/sentinel/index.js';
import { getPrinterClient, setPrinterClient, StubPrinterClient } from '../../src/agents/fabrication/printer-client.js';
import type { PrinterClient, Printer, SliceResult, PrintSubmission, PrintStatus } from '../../src/agents/fabrication/printer-client.js';
import { ghostMode } from '../../src/orchestration/ghost-mode.js';
import type { AgentTask, AgentDomain } from '../../src/types.js';
import { registerSink } from '../../src/ws/events.js';

// ── Helpers ─────────────────────────────────────────────────────────────

function makeTask(description: string): AgentTask {
  return {
    id: `task-run1-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    projectId: 'test-project',
    sessionId: 'test-session',
    agentId: 'sentinel-agent',
    type: 'monitor',
    description,
    context: { projectId: 'test-project', rootPath: '/tmp', techStack: {}, activeFiles: [] },
    priority: 'normal',
    executionMode: 'single-shot',
    origin: 'api',
    createdAt: Date.now(),
  };
}

async function collect(gen: AsyncGenerator<any>) {
  const chunks: any[] = [];
  for await (const c of gen) chunks.push(c);
  return chunks;
}

/** A PrinterClient with NO printers — the "no printer connected" case. */
class NoPrinterClient implements PrinterClient {
  readonly implementation = 'none';
  async discoverPrinters(): Promise<Printer[]> { return []; }
  async slice(): Promise<SliceResult> { return { success: false, error: 'no printer connected' }; }
  async submitPrint(): Promise<PrintSubmission> { return { success: false, error: 'no printer connected' }; }
  async getPrintStatus(printerId: string): Promise<PrintStatus> {
    return { printerId, state: 'error', progressPercent: 0 };
  }
}

// ── Sentinel: no data source → no findings ───────────────────────────────

describe('Run 1 — SentinelAgent does not fabricate findings', () => {
  const agent = new SentinelAgent();
  let events: any[] = [];
  let off: (() => void) | null = null;

  beforeEach(() => {
    events = [];
    off = registerSink((e) => events.push(e));
    // Clear all watches registered by other tests
    for (const w of listWatches()) removeWatch(w.id);
  });

  afterEach(() => {
    off?.();
  });

  it('scan with no watches produces zero findings and no sentinel:alert events', async () => {
    const chunks = await collect(agent.execute(makeTask(JSON.stringify({ action: 'scan' })), new AbortController().signal));
    const alerts = events.filter((e) => e.event === 'sentinel:alert');
    expect(alerts.length).toBe(0);
    expect(chunks.some((c) => c.type === 'error')).toBe(false);
    const text = chunks.filter((c) => c.type === 'text').map((c) => c.content).join('');
    expect(text).toContain('No findings');
  });

  it('scan with a registered price-drop watch reads NO fake "threshold reached" finding (no data source)', async () => {
    const watch = registerWatch({ watchType: 'price-drop', config: { item: 'GPU', threshold: 400 } });
    expect(listWatches().length).toBe(1);

    const chunks = await collect(agent.execute(makeTask(JSON.stringify({ action: 'scan' })), new AbortController().signal));
    const text = chunks.filter((c) => c.type === 'text').map((c) => c.content).join('');

    // THE FAKE: every watch used to report "threshold reached" without data.
    expect(text).not.toContain('threshold reached');
    // The agent must say the watch type is not supported (no data source)
    expect(text).toContain('not supported');
    // And zero findings
    const alerts = events.filter((e) => e.event === 'sentinel:alert');
    expect(alerts.length).toBe(0);
    removeWatch(watch.id);
  });

  it('scan with an unsupported watch type reports not-supported and creates no finding', async () => {
    const watch = registerWatch({ watchType: 'mood-ring', config: {} });
    const chunks = await collect(agent.execute(makeTask(JSON.stringify({ action: 'scan' })), new AbortController().signal));
    const text = chunks.filter((c) => c.type === 'text').map((c) => c.content).join('');
    const alerts = events.filter((e) => e.event === 'sentinel:alert');
    expect(text).toContain('not supported');
    expect(alerts.length).toBe(0);
    removeWatch(watch.id);
  });

  it('scan with a supported data source that HAS data reports a REAL finding', async () => {
    // Inject a real data source for the price-drop watch type
    const { setSentinelDataSource } = await import('../../src/agents/sentinel/index.js');
    await setSentinelDataSource('price-drop', async (watch) => ({
      triggered: true,
      severity: 'medium' as const,
      description: `GPU price 349.99 is below threshold 400`,
      data: { item: 'GPU', price: 349.99, threshold: 400 },
    }));

    const watch2 = registerWatch({ watchType: 'price-drop', config: { item: 'GPU', threshold: 400 } });
    const chunks = await collect(agent.execute(makeTask(JSON.stringify({ action: 'scan' })), new AbortController().signal));
    const text = chunks.filter((c) => c.type === 'text').map((c) => c.content).join('');
    const alerts = events.filter((e) => e.event === 'sentinel:alert');
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    expect(text).toContain('GPU price 349.99 is below threshold 400');
    await setSentinelDataSource('price-drop', undefined);
    removeWatch(watch2.id);
  });
});

// ── Fabrication: no printer → "no printer connected" ─────────────────────

describe('Run 1 — Fabrication without a real printer says "no printer connected"', () => {
  const original = getPrinterClient();

  afterEach(() => {
    setPrinterClient(original);
  });

  it('default active client is NOT the stub outside tests', async () => {
    // Import the module factory state — the default must not report stub printers.
    // We re-import as a fresh module? No — instead assert the production default
    // is NoPrinterClient (wire: setPrinterClient never called in prod).
    const client = getPrinterClient();
    expect(client.implementation).not.toBe('stub');
    expect(client.implementation).toBe('none');
  });

  it('discover with no printer connected reports zero printers, not fake ones', async () => {
    setPrinterClient(new NoPrinterClient());
    const { discoverPrinters } = await import('../../src/agents/fabrication/printer.js');
    const printers = await discoverPrinters('trace-run1-noprinter');
    expect(printers.length).toBe(0);
  });

  it('sliceAndPrint with no printer fails with "no printer connected"', async () => {
    setPrinterClient(new NoPrinterClient());
    const { sliceAndPrint } = await import('../../src/agents/fabrication/printer.js');
    const result = await sliceAndPrint('/tmp/nonexistent.stl', 'trace-run1-noprinter2');
    expect(result.success).toBe(false);
    expect(result.error).toContain('no printer connected');
  });

  it('StubPrinterClient remains available for tests (kept, but not the production default)', async () => {
    const stub = new StubPrinterClient();
    expect(stub.implementation).toBe('stub');
    const printers = await stub.discoverPrinters();
    expect(printers.length).toBeGreaterThan(0);  // stub still works for tests
  });
});
