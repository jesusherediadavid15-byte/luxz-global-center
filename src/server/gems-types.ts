export type GemSettingsConfig = {
  gemsPerUsdt: number;
  updatedAt: string | null;
};

export type SkuGemRule = {
  sku: string;
  bonusGems: number;
  redeemEnabled: boolean;
  redeemGemsOverride: number | null;
  updatedAt: string | null;
};

export type GemsSnapshot = {
  settings: GemSettingsConfig;
  rules: SkuGemRule[];
};

export const MAX_GEMS_PER_USDT = 100_000;
export const MAX_BONUS_GEMS = 100_000;
export const MAX_REDEEM_GEMS = 1_000_000;

export const DEFAULT_GEMS_SETTINGS: GemSettingsConfig = {
  gemsPerUsdt: 0,
  updatedAt: null
};

export const DEFAULT_GEMS_SNAPSHOT: GemsSnapshot = {
  settings: { ...DEFAULT_GEMS_SETTINGS },
  rules: []
};

export function stripLegacyBonoSuffix(name: string): string {
  return name.replace(/\s*\+\s*bono$/i, '').trim();
}

export function normalizeGemsPerUsdt(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
  if (num < 0 || num > MAX_GEMS_PER_USDT) return null;
  return num;
}

export function normalizeBonusGems(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
  if (num < 0 || num > MAX_BONUS_GEMS) return null;
  return num;
}

export function normalizeRedeemOverride(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return undefined;
  if (num < 1 || num > MAX_REDEEM_GEMS) return undefined;
  return num;
}

export function normalizeGemSettingsRow(row: unknown): GemSettingsConfig {
  if (!row || typeof row !== 'object') return { ...DEFAULT_GEMS_SETTINGS };
  const record = row as Record<string, unknown>;
  const rate = normalizeGemsPerUsdt(record.gems_per_usdt);
  return {
    gemsPerUsdt: rate ?? 0,
    updatedAt: typeof record.updated_at === 'string' ? record.updated_at : null
  };
}

export function normalizeSkuGemRuleRow(row: unknown): SkuGemRule | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const sku = typeof record.sku === 'string' ? record.sku.trim() : '';
  if (sku.length < 3 || sku.length > 64) return null;
  const bonus = normalizeBonusGems(record.bonus_gems) ?? 0;
  const redeemEnabled =
    typeof record.redeem_enabled === 'boolean' ? record.redeem_enabled : true;
  const overrideRaw = normalizeRedeemOverride(record.redeem_gems_override);
  const redeemGemsOverride = overrideRaw === undefined ? null : overrideRaw;

  return {
    sku,
    bonusGems: bonus,
    redeemEnabled,
    redeemGemsOverride,
    updatedAt: typeof record.updated_at === 'string' ? record.updated_at : null
  };
}

export function calculateRedeemGemsCost(input: {
  priceUsdt: number | null;
  gemsPerUsdt: number;
  rule?: SkuGemRule | null;
}): number | null {
  if (input.rule && !input.rule.redeemEnabled) return null;
  if (input.rule?.redeemGemsOverride && input.rule.redeemGemsOverride > 0) {
    return input.rule.redeemGemsOverride;
  }
  if (
    input.gemsPerUsdt > 0 &&
    typeof input.priceUsdt === 'number' &&
    Number.isFinite(input.priceUsdt) &&
    input.priceUsdt > 0
  ) {
    return Math.ceil(input.priceUsdt * input.gemsPerUsdt - 1e-9);
  }
  return null;
}
