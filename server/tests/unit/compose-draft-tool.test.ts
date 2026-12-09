// server/tests/unit/compose-draft-tool.test.ts
// Phase 4 (item 17): the compose-draft messaging tool — gated by approval.
//
// Verifies the tool is registered, marked requiresApproval (acceptance criterion
// 6: "at least one social or messaging tool gated by approval"), + composes
// platform-appropriate drafts (twitter/email/sms) without sending.
import { describe, it, expect } from 'vitest';
import { toolRegistry } from '../../src/agents/_shared/tool-registry.js';

describe('Phase 4 (item 17): compose-draft tool', () => {
  it('is registered + marked requiresApproval (gated by approval)', () => {
    const tool = toolRegistry.get('compose-draft');
    expect(tool).toBeDefined();
    expect(tool?.requiresApproval).toBe(true);
  });

  it('composes a twitter draft (with char count, <= 280)', async () => {
    const result = await toolRegistry.execute('compose-draft', { platform: 'twitter', message: 'Hello world!' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('Twitter draft');
    expect(result.content).toContain('Hello world!');
    expect(result.content).toMatch(/\d+\/280 chars/);
  });

  it('truncates a twitter message over 280 chars', async () => {
    const long = 'x'.repeat(400);
    const result = await toolRegistry.execute('compose-draft', { platform: 'twitter', message: long });
    expect(result.success).toBe(true);
    // the draft body is the first 280 chars
    expect(result.content).toContain('x'.repeat(280));
    expect(result.content).not.toContain('x'.repeat(281));
  });

  it('composes an email draft with a subject + body (split on first line)', async () => {
    const result = await toolRegistry.execute('compose-draft', {
      platform: 'email', message: 'Quarterly update\nHere are the numbers for Q3.', tone: 'professional',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('Subject: Quarterly update');
    expect(result.content).toContain('Here are the numbers for Q3.');
  });

  it('composes an SMS draft (<= 160 chars)', async () => {
    const result = await toolRegistry.execute('compose-draft', { platform: 'sms', message: 'Running late, be there in 5.' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('SMS draft');
    expect(result.content).toMatch(/\d+\/160 chars/);
  });

  it('falls back to a generic draft for an unknown platform', async () => {
    const result = await toolRegistry.execute('compose-draft', { platform: 'linkedin', message: 'Excited to share news!' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('linkedin draft');
    expect(result.content).toContain('Excited to share news!');
  });

  it('returns success:false on missing platform or message', async () => {
    expect((await toolRegistry.execute('compose-draft', {})).success).toBe(false);
    expect((await toolRegistry.execute('compose-draft', { platform: 'twitter' })).success).toBe(false);
    expect((await toolRegistry.execute('compose-draft', { message: 'hi' })).success).toBe(false);
  });

  it('meta carries requiresApproval + platform (for the approval gate)', async () => {
    const result = await toolRegistry.execute('compose-draft', { platform: 'twitter', message: 'hi', tone: 'casual' });
    expect(result.meta?.requiresApproval).toBe(true);
    expect(result.meta?.platform).toBe('twitter');
    expect(result.meta?.tone).toBe('casual');
  });
});
