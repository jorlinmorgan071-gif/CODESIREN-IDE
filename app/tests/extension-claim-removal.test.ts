import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Run 6 — IconSidebar.tsx was deleted entirely (unreachable component).
const sidebarPath = resolve(process.cwd(), 'src/components/layout/IconSidebar.tsx');
const settingsSource = readFileSync(resolve(process.cwd(), 'src/components/modals/SettingsModal.tsx'), 'utf8');

describe('extension claim removal', () => {
  it('does not advertise a non-existent extension host through primary navigation or settings', () => {
    // The strongest form of "no extensions nav item": the old sidebar file
    // no longer exists at all.
    expect(existsSync(sidebarPath)).toBe(false);
    expect(settingsSource).not.toContain("{ id: 'extensions'");
    expect(settingsSource).not.toContain("label: 'Extensions'");
    expect(settingsSource).not.toContain("status: 'running'");
    expect(settingsSource).not.toContain("status: 'paused'");
  });
});
