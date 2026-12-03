export type ProviderType = 'llm' | 'image' | 'video' | 'audio' | 'social';

export interface ProviderCreditStatus {
  provider: string;
  label: string;
  providerType: ProviderType;
  balance: number | null;
  balanceCurrency: string | null;
  usageToday: number | null;
  usageMonth: number | null;
  limitAmount: number | null;
  fetchedAt: string | null;
  supportsAutoFetch: boolean;
  isActive: boolean;
  rechargeUrl: string;
  errorMessage: string | null;
  status: 'ok' | 'low' | 'critical' | 'unknown';
}

export interface FetchedCreditResult {
  balance: number | null;
  balanceCurrency: string | null;
  usageToday: number | null;
  usageMonth: number | null;
  limitAmount: number | null;
  rawJson: string | null;
  errorMessage: string | null;
}

export interface MonthlyPriceResult {
  count: number;
  monthlyPrice: number | null;
  currency: string | null;
  description: string | null;
}
