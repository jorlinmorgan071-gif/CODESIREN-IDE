// tests/integration/ws-terminal-gates.test.ts
//
// Integration tests for the two gates on the WS `terminal:create` event:
//
//   Gate 1 — TERMINAL_ENABLED=false (any NODE_ENV)
//     The WS handler must respond with a `terminal:disabled` event containing
//     a human-readable reason. No PTY session is created.
//
//   Gate 2 — Production + non-admin user (TERMINAL_ENABLED=true)
//     The WS handler must respond with a `terminal:denied` event. Hosted
//     deployments expose a real shell to authenticated users — restricting
//     to admins limits the blast radius. Local dev and self-hosted desktop
//     installs are unaffected (config.isProd=false).
//
// Both tests spawn a real server subprocess with the desired env, then
// connect via a real `ws` client. This exercises the full code path:
// config → ptyManager singleton → WS handler → WS message. No mocks.
//
// ── Flakiness root cause (Step 3c-1, confirmed by a 20-run loop) ────────
// The fixture used to be spawned as `npx tsx fixture.ts`. That builds a
// process CHAIN: npx → sh -c tsx → node .bin/tsx → node (ts loader) → node
// (fixture). stopFixture() SIGTERM'd only the npx HEAD; every descendant
// kept running as an orphan (listening sockets, DB handles, ghost-mode
// timers). Across repeated runs the orphans accumulated until the OS
// thread/process limit made new node processes abort at startup
// (`uv_thread_create` assertion, exit 134) — the fixture then "exited
// before READY" or hung to the 120s timeout.
//
// Fix (no retries): spawn `node --import tsx` DIRECTLY (one process, no
// wrapper chain) in its own process group (detached: true), kill the whole
// GROUP with SIGTERM→SIGKILL, and await the exit before proceeding. Proven
// by 20 clean runs (see scripts/repro-ws-terminal.sh) with zero orphans.
//
// ── Step 3b-1 root cause (the assertion itself was the regression) ─────────
// The original no-orphans assertion scanned the process table with
//   execSync(`pgrep -f "ws-terminal-server.ts" | wc -l`)
// execSync runs that via `sh -c '…'`, and that coordinator shell's OWN
// command line contains the pattern string, so pgrep counts the shell
// itself. Whether a procps build excludes the caller's ancestors by default
// depends on the build (newer Debian procps does, the Ubuntu 24.04 runner
// build does not) — so the count was deterministically ≥1 on CI and the
// test failed on every run since 3f4bff8 introduced it, while passing
// locally. Fix: no process-table scan at all. The fixture runs in its OWN
// process group (detached: true ⇒ pgid === child.pid), so
//   process.kill(-pgid, 0)
// throws ESRCH exactly when the whole group — the fixture plus any helper
// it spawned — is reaped. No self-match is possible, on any distro.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { WebSocket } from 'ws';

const SERVER_ROOT = resolve(__dirname, '../..');
const FIXTURE = resolve(SERVER_ROOT, 'tests/fixtures/ws-terminal-server.ts');
// Direct node invocation — same loader tsx uses, but a SINGLE process with
// no npx/sh wrapper chain to orphan.
const NODE_BIN = process.execPath;
const TSX_LOADER = resolve(SERVER_ROOT, 'node_modules/tsx/dist/loader.mjs');

interface FixtureHandle {
  child: ChildProcess;
  port: number;
  token: string;
  /** Full stdout+stderr captured so far — dumped on failure for debugging. */
  output: string[];
}

/** Spawn the fixture with the given env, wait for the `READY:<port>:<token>`
 *  line on stdout, and return the connection info. */
async function startFixture(env: Record<string, string>): Promise<FixtureHandle> {
  // `detached: true` puts the child in its OWN process group, so
  // `child.kill()` with a negative pid signals the whole group — even if the
  // fixture ever re-spawns helpers, they die with it.
  const child = spawn(NODE_BIN, ['--import', `file://${TSX_LOADER}`, FIXTURE], {
    cwd: SERVER_ROOT,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: true,
  });

  const output: string[] = [];
  const record = (d: Buffer) => {
    const text = d.toString();
    output.push(text);
    // Keep the last 200 lines so a dump stays readable.
    if (output.length > 200) output.splice(0, output.length - 200);
  };
  child.stdout?.on('data', record);
  child.stderr?.on('data', record);

  const ready = await new Promise<FixtureHandle>((resolvePromise, reject) => {
    // Failure path: reject with the captured output so the vitest error
    // message shows exactly what the fixture printed before dying/hanging.
    const timeout = setTimeout(() => {
      const dump = output.join('').slice(-4000);
      reject(new Error(
        `fixture did not print READY line within 120s. Fixture output:\n${dump}`,
      ));
    }, 120000);

    child.stdout!.on('data', (d: Buffer) => {
      const line = d.toString().trim();
      const m = line.match(/^READY:(\d+):(.+)$/);
      if (m) {
        clearTimeout(timeout);
        resolvePromise({
          child,
          port: parseInt(m[1], 10),
          token: m[2],
          output,
        });
      }
    });

    child.on('exit', (code) => {
      clearTimeout(timeout);
      const dump = output.join('').slice(-4000);
      reject(new Error(
        `fixture exited before READY with code ${code}. Fixture output:\n${dump}`,
      ));
    });
  });

  return ready;
}

/** Stop the fixture: SIGTERM the whole process group, escalate to SIGKILL
 *  after 5s, and AWAIT the exit so no orphan can outlive this test run. */
function stopFixture(handle: FixtureHandle | null): Promise<void> {
  return new Promise((resolve) => {
    if (!handle || !handle.child || handle.child.exitCode !== null || handle.child.killed) {
      resolve();
      return;
    }
    const child = handle.child;
    // NOTE: resolve ONLY after the exit + a 200ms grace below. An immediate
    // `child.once('exit', () => resolve())` here would make that grace dead
    // code — reparented group members need the beat to finish dying.

    // Negative pid = the child's whole process group (detached: true put the
    // child in its own group, so this can't touch vitest itself).
    const groupPid = -(child.pid ?? 0);
    try {
      if (groupPid !== 0) process.kill(groupPid, 'SIGTERM');
      else child.kill('SIGTERM');
    } catch {
      // Group already gone — fall through to the direct kill.
      try { child.kill('SIGTERM'); } catch { /* already dead */ }
    }

    // Escalate to SIGKILL if the group ignores SIGTERM for 5 seconds.
    const escalation = setTimeout(() => {
      try { if (groupPid !== 0) process.kill(groupPid, 'SIGKILL'); } catch { /* gone */ }
      try { child.kill('SIGKILL'); } catch { /* gone */ }
    }, 5000);

    child.once('exit', () => {
      clearTimeout(escalation);
      // Give the group a beat to fully reap children, then resolve.
      setTimeout(() => resolve(), 200);
    });
  });
}

/** Connect a WS client, wait for the welcome event, send `terminal:create`,
 *  and resolve with the first non-welcome event the server sends back. */
async function sendTerminalCreate(port: number, token: string): Promise<any> {
  const ws = new WebSocket(`ws://localhost:${port}/ws?token=${token}`);

  await new Promise<void>((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });

  // Discard the welcome (collab:join) event.
  await new Promise<void>((resolve) => {
    ws.once('message', () => resolve());
  });

  // Send terminal:create.
  ws.send(JSON.stringify({ event: 'terminal:create', payload: {} }));

  // Read messages until we see terminal:disabled or terminal:denied
  // (or terminal:ready if neither gate fires — used by negative tests).
  const response = await new Promise<any>((resolve, reject) => {
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error('timeout waiting for terminal:disabled / terminal:denied / terminal:ready'));
    }, 5000);
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.event === 'terminal:disabled' ||
            msg.event === 'terminal:denied' ||
            msg.event === 'terminal:ready') {
          clearTimeout(timeout);
          resolve(msg);
        }
      } catch { /* ignore non-JSON */ }
    });
  });

  ws.close();
  return response;
}

describe('WS terminal:create gates', () => {
  let fixture: FixtureHandle | null = null;

  beforeAll(async () => {
    // Start the first fixture once for the whole describe block; each test
    // that needs a different env stops and restarts it explicitly.
  });

  afterAll(async () => {
    await stopFixture(fixture);
    fixture = null;
  });

  // ── Gate 1: TERMINAL_ENABLED=false ────────────────────────────────────────
  it('refuses with a `terminal:disabled` event when TERMINAL_ENABLED=false', async () => {
    fixture = await startFixture({
      NODE_ENV: 'test',
      TERMINAL_ENABLED: 'false',
      JWT_SECRET: 'test-secret-at-least-32-chars-long-for-tests-only',
      // Suppress info-level logs so the READY:<port>:<token> line on stdout
      // isn't interleaved with boot messages from the structured logger.
      LOG_LEVEL: 'error',
      // The fixture needs the user to be NON-admin so the test verifies gate 1
      // (not gate 2). Gate 2 only fires in production, so we're safe here.
      WS_TEST_USER_PLAN: 'free',
    });

    const response = await sendTerminalCreate(fixture.port, fixture.token);
    expect(response.event).toBe('terminal:disabled');
    expect(response.payload.reason).toMatch(/disabled/i);
  }, 120000);

  // ── Gate 2: production + non-admin ──────────────────────────────────────
  it('refuses with a `terminal:denied` event in production for non-admin users', async () => {
    // Stop the previous fixture (if any) before starting a new one.
    await stopFixture(fixture);
    fixture = null;

    fixture = await startFixture({
      NODE_ENV: 'production',
      TERMINAL_ENABLED: 'true',
      JWT_SECRET: 'a-strong-production-secret-not-in-the-known-dev-list-32+chars',
      WS_TEST_USER_PLAN: 'free', // non-admin
    });

    const response = await sendTerminalCreate(fixture.port, fixture.token);
    expect(response.event).toBe('terminal:denied');
    expect(response.payload.reason).toMatch(/admin/i);
  }, 120000);

  // ── Negative: dev + admin user → terminal:ready (no gate fires) ─────────
  it('allows terminal creation in development for any user (terminal:ready)', async () => {
    await stopFixture(fixture);
    fixture = null;

    fixture = await startFixture({
      NODE_ENV: 'development',
      TERMINAL_ENABLED: 'true',
      JWT_SECRET: 'test-secret-at-least-32-chars-long-for-tests-only',
      WS_TEST_USER_PLAN: 'free', // non-admin — but dev mode bypasses gate 2
    });

    const response = await sendTerminalCreate(fixture.port, fixture.token);
    expect(response.event).toBe('terminal:ready');
    expect(typeof response.payload.sessionId).toBe('string');
  }, 120000);

  // ── Step 3b-1: no orphans — the fixture's own process GROUP must be
  // entirely gone after stopFixture. We check the group directly with
  // kill(-pgid, 0); the old `pgrep -f <fixture path> | wc -l` scan counted
  // the `sh -c` shell that ran it (the path sits in that shell's own
  // command line), failing deterministically on the CI runner's procps
  // build — see the header note. kill(-pgid, 0) throws ESRCH exactly when
  // the whole group is reaped: no scan, no self-match, no distro roulette.
  it('leaves no fixture process behind after stopFixture (no orphans)', async () => {
    // The fixture child IS the process-group leader (spawned detached), so
    // pgid === child.pid. Save it before the stop — the handle is cleared
    // (and the child reaped) once stopFixture resolves.
    const pgid = fixture?.child.pid ?? 0;
    expect(pgid).toBeGreaterThan(0);

    await stopFixture(fixture);
    fixture = null;

    // Small settle so reparented group members (if any) finish dying.
    await new Promise((r) => setTimeout(r, 300));

    // Signal 0 = existence probe, nothing is delivered. Negative pid = the
    // whole process group. Survivors = 0 ⇔ ESRCH: the group no longer exists.
    let survivors = 0;
    try {
      process.kill(-pgid, 0); // still exists → at least one member alive
      survivors = 1;
    } catch (e: unknown) {
      // EPERM = the group exists but belongs to another user — a survivor
      // all the same. ESRCH (group gone) is the only clean outcome.
      if (e instanceof Error && (e as NodeJS.ErrnoException).code === 'EPERM') {
        survivors = 1;
      }
    }
    expect(survivors).toBe(0);
  }, 30000);
});
