import { getPriceForAccountCount, type BillingPricingTier } from '../db';
import type { MonthlyPriceResult } from './types';

export function calculateMonthlyPrice(accountCount: number): MonthlyPriceResult {
  const tier = getPriceForAccountCount(accountCount);
  return {
    count: accountCount,
    monthlyPrice: tier?.monthly_price ?? null,
    currency: tier?.currency ?? null,
    description: tier?.description ?? null,
  };
}

export function formatPrice(amount: number | null, currency: string | null): string {
  if (amount === null || amount === undefined) return '-';
  return `$${amount.toFixed(2)} ${currency || 'USD'}`;
}
