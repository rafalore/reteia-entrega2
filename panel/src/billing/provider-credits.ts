import {
  getProviderCreditConfigByProvider,
  getActiveProviderCreditConfigs,
  getLatestProviderCreditBalance,
  saveProviderCreditBalance,
  type ProviderCreditConfig,
} from '../db';
import { getLlmConfig } from '../db';
import { decryptSecret } from '../crypto';
import { logger } from '../logger';
import type { ProviderCreditStatus, FetchedCreditResult, ProviderType } from './types';

export function getStatusLevel(balance: number | null, limit: number | null): 'ok' | 'low' | 'critical' | 'unknown' {
  if (balance === null || balance === undefined) return 'unknown';
  if (limit && limit > 0) {
    const ratio = balance / limit;
    if (ratio < 0.1) return 'critical';
    if (ratio < 0.25) return 'low';
    return 'ok';
  }
  if (balance <= 0) return 'critical';
  if (balance < 5) return 'low';
  return 'ok';
}

export function statusLabel(status: 'ok' | 'low' | 'critical' | 'unknown'): string {
  const labels: Record<string, string> = {
    ok: 'OK',
    low: 'Bajo',
    critical: 'Crítico',
    unknown: 'Desconocido',
  };
  return labels[status] || status;
}

export function listProviderCreditStatuses(): ProviderCreditStatus[] {
  const configs = getActiveProviderCreditConfigs();
  return configs.map(cfg => {
    const latest = getLatestProviderCreditBalance(cfg.provider);
    return buildProviderCreditStatus(cfg, latest);
  });
}

export function getProviderCreditStatus(provider: string): ProviderCreditStatus | undefined {
  const cfg = getProviderCreditConfigByProvider(provider);
  if (!cfg || !cfg.is_active) return undefined;
  const latest = getLatestProviderCreditBalance(provider);
  return buildProviderCreditStatus(cfg, latest);
}

function buildProviderCreditStatus(
  cfg: ProviderCreditConfig,
  latest: { balance: number | null; balance_currency: string | null; usage_today: number | null; usage_month: number | null; limit_amount: number | null; fetched_at: string | null; error_message: string | null } | undefined
): ProviderCreditStatus {
  const isLocal = cfg.provider === 'ollama' || cfg.recharge_url === '#local';
  const balance = isLocal ? null : (latest?.balance ?? null);
  const limitAmount = isLocal ? null : (latest?.limit_amount ?? null);
  return {
    provider: cfg.provider,
    label: cfg.label,
    providerType: cfg.provider_type,
    balance,
    balanceCurrency: isLocal ? null : (latest?.balance_currency ?? null),
    usageToday: isLocal ? null : (latest?.usage_today ?? null),
    usageMonth: isLocal ? null : (latest?.usage_month ?? null),
    limitAmount,
    fetchedAt: isLocal ? null : (latest?.fetched_at ?? null),
    supportsAutoFetch: cfg.supports_auto_fetch === 1,
    isActive: cfg.is_active === 1,
    rechargeUrl: cfg.recharge_url,
    errorMessage: isLocal ? null : (latest?.error_message ?? null),
    status: getStatusLevel(balance, limitAmount),
  };
}

export async function refreshProviderCredit(provider: string): Promise<FetchedCreditResult> {
  const cfg = getProviderCreditConfigByProvider(provider);
  if (!cfg) {
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: null, errorMessage: 'Proveedor no configurado' };
  }
  if (!cfg.supports_auto_fetch) {
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: null, errorMessage: 'Este proveedor requiere carga manual' };
  }

  try {
    const result = await fetchProviderCredit(cfg);
    saveProviderCreditBalance({
      provider,
      balance: result.balance,
      balanceCurrency: result.balanceCurrency,
      usageToday: result.usageToday,
      usageMonth: result.usageMonth,
      limitAmount: result.limitAmount,
      rawJson: result.rawJson,
      errorMessage: result.errorMessage,
    });
    return result;
  } catch (err: any) {
    const message = err?.message || String(err);
    logger.warn(`[billing] Error refrescando créditos de ${provider}: ${message}`);
    saveProviderCreditBalance({
      provider,
      balance: null,
      balanceCurrency: null,
      usageToday: null,
      usageMonth: null,
      limitAmount: null,
      rawJson: null,
      errorMessage: message,
    });
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: null, errorMessage: message };
  }
}

async function fetchProviderCredit(cfg: ProviderCreditConfig): Promise<FetchedCreditResult> {
  if (cfg.provider === 'ollama' || cfg.recharge_url === '#local') {
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: null, errorMessage: null };
  }

  if (cfg.provider === 'openrouter') {
    return fetchOpenRouterCredits();
  }

  // Proveedores sin API pública de saldo: se deja en manual.
  return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: null, errorMessage: 'Proveedor sin API pública de saldo. Cargá el saldo manualmente.' };
}

async function fetchOpenRouterCredits(): Promise<FetchedCreditResult> {
  const config = getLlmConfig('openrouter');
  const apiKey = config?.api_key ? decryptSecret(config.api_key) : undefined;
  if (!apiKey) {
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: null, errorMessage: 'No hay API key de OpenRouter configurada en /admin/settings' };
  }

  const res = await fetch('https://openrouter.ai/api/v1/credits', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const text = await res.text();
  if (!res.ok) {
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: text, errorMessage: `OpenRouter HTTP ${res.status}: ${text.slice(0, 200)}` };
  }

  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return { balance: null, balanceCurrency: null, usageToday: null, usageMonth: null, limitAmount: null, rawJson: text, errorMessage: 'Respuesta inválida de OpenRouter' };
  }

  const totalCredits = typeof data?.data?.total_credits === 'number' ? data.data.total_credits : null;
  const totalUsage = typeof data?.data?.total_usage === 'number' ? data.data.total_usage : null;
  const balance = totalCredits !== null && totalUsage !== null ? totalCredits - totalUsage : null;

  return {
    balance,
    balanceCurrency: 'USD',
    usageToday: totalUsage,
    usageMonth: totalUsage,
    limitAmount: totalCredits,
    rawJson: JSON.stringify(data),
    errorMessage: null,
  };
}

export function setManualProviderCredit(
  provider: string,
  fields: {
    balance?: number | null;
    balanceCurrency?: string | null;
    usageToday?: number | null;
    usageMonth?: number | null;
    limitAmount?: number | null;
  }
): ProviderCreditStatus | undefined {
  const cfg = getProviderCreditConfigByProvider(provider);
  if (!cfg || !cfg.is_active) return undefined;

  saveProviderCreditBalance({
    provider,
    balance: fields.balance ?? null,
    balanceCurrency: fields.balanceCurrency ?? null,
    usageToday: fields.usageToday ?? null,
    usageMonth: fields.usageMonth ?? null,
    limitAmount: fields.limitAmount ?? null,
    rawJson: null,
    errorMessage: null,
  });

  return getProviderCreditStatus(provider);
}
