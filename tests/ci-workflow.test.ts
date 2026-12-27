import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function parseMinNodeVersion(range: string): [number, number, number] {
  const match = range.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    throw new Error(`Could not parse minimum Node version from range: ${range}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isVersionAtLeast(
  actual: [number, number, number],
  minimum: [number, number, number]
): boolean {
  for (let i = 0; i < 3; i += 1) {
    if (actual[i] > minimum[i]) return true;
    if (actual[i] < minimum[i]) return false;
  }
  return true;
}

describe('GitHub Actions CI workflow', () => {
  it('configures a Node.js version compatible with Wrangler engines.node', () => {
    const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const wranglerPkg = JSON.parse(
      readFileSync(new URL('../node_modules/wrangler/package.json', import.meta.url), 'utf8')
    ) as { engines?: { node?: string } };

    const minRange = wranglerPkg.engines?.node ?? '';
    expect(minRange).toMatch(/>=\d+\.\d+\.\d+/);
    const minimum = parseMinNodeVersion(minRange);

    const nodeVersionMatch = workflow.match(/^\s*node-version:\s*['"]?([^\s'"#]+)['"]?\s*$/m);
    expect(nodeVersionMatch).not.toBeNull();
    const configured = nodeVersionMatch?.[1] ?? '';

    const majorLineMatch = configured.match(/^(\d+)(?:\.x)?$/);
    if (majorLineMatch) {
      expect(Number(majorLineMatch[1])).toBeGreaterThanOrEqual(minimum[0]);
      return;
    }

    const semverMatch = configured.match(/^(\d+)\.(\d+)\.(\d+)$/);
    expect(semverMatch).not.toBeNull();
    const actual: [number, number, number] = [
      Number(semverMatch?.[1]),
      Number(semverMatch?.[2]),
      Number(semverMatch?.[3])
    ];
    expect(isVersionAtLeast(actual, minimum)).toBe(true);
  });

  it('keeps dashboard-managed runtime vars and nodejs_compat in wrangler.jsonc', () => {
    const raw = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    const config = JSON.parse(raw) as {
      keep_vars?: boolean;
      compatibility_flags?: string[];
    };

    expect(config.keep_vars).toBe(true);
    expect(config.compatibility_flags).toContain('nodejs_compat');
  });
});
