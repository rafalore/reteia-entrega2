/**
 * billing.test.ts - Unit tests for billing and provider credit logic
 *
 * Covers pricing tier lookup, billing account CRUD, credit transaction
 * balances, and provider credit configuration/status. The suite clears
 * relevant tables before each scenario to keep tests isolated.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

/**
 * beforeAll - Bootstrap required environment secrets for the test run.
 *
 * Sets fallback PANEL_ENCRYPTION_KEY and SESSION_SECRET values so that
 * encryption and session dependencies used by billing code initialise
 * safely.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from '../db';
import {
  createBillingAccount,
  getBillingAccountById,
  getAllBillingAccounts,
  updateBillingAccount,
  deleteBillingAccount,
  createCreditTransaction,
  getBalanceForBillingAccount,
  createBillingPricingTier,
  getAllBillingPricingTiers,
  getPriceForAccountCount,
  createProviderCreditConfig,
  getProviderCreditConfigByProvider,
  saveProviderCreditBalance,
  getLatestProviderCreditBalance,
} from '../db';
import { calculateMonthlyPrice } from './pricing';
import { getStatusLevel, setManualProviderCredit, listProviderCreditStatuses } from './provider-credits';

/**
 * Billing pricing - Validate tiered price calculation and lookup.
 *
 * Creates sample pricing tiers and checks that monthly price resolution
 * and tier retrieval behave correctly for in-range and out-of-range
 * account counts.
 */
describe('Billing pricing', () => {
  /**
   * beforeEach - Reset billing pricing tiers.
   *
   * Removes all rows from billing_pricing_tiers so that price lookup
   * tests are not affected by leftover data.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM billing_pricing_tiers').run();
  });

  it('calcula precio mensual según cantidad de cuentas', () => {
    createBillingPricingTier({ minAccounts: 1, maxAccounts: 3, monthlyPrice: 29, description: '1-3' });
    createBillingPricingTier({ minAccounts: 4, maxAccounts: 10, monthlyPrice: 79, description: '4-10' });
    createBillingPricingTier({ minAccounts: 11, maxAccounts: null, monthlyPrice: 149, description: '11+' });

    expect(calculateMonthlyPrice(2).monthlyPrice).toBe(29);
    expect(calculateMonthlyPrice(5).monthlyPrice).toBe(79);
    expect(calculateMonthlyPrice(20).monthlyPrice).toBe(149);
    expect(calculateMonthlyPrice(0).monthlyPrice).toBeNull();
  });

  it('getPriceForAccountCount encuentra el tier correcto', () => {
    createBillingPricingTier({ minAccounts: 1, maxAccounts: 3, monthlyPrice: 29 });
    const tier = getPriceForAccountCount(2);
    expect(tier).toBeTruthy();
    expect(tier?.monthly_price).toBe(29);
  });
});

/**
 * Billing accounts CRUD - Validate billing account lifecycle.
 *
 * Creates accounts, reads them back, updates status and amount, and
 * deletes accounts while verifying the resulting dataset.
 */
describe('Billing accounts CRUD', () => {
  /**
   * beforeEach - Reset transactions and accounts.
   *
   * Truncates credit_transactions and billing_accounts so every CRUD
   * test starts from an empty state.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM credit_transactions').run();
    db.prepare('DELETE FROM billing_accounts').run();
  });

  it('crea y recupera una billing account', () => {
    const account = createBillingAccount({ name: 'Comway SRL', email: 'admin@comway.com', monthlyAmount: 79 });
    expect(account.id).toBeGreaterThan(0);
    expect(account.name).toBe('Comway SRL');

    const found = getBillingAccountById(account.id);
    expect(found).toBeTruthy();
    expect(found?.email).toBe('admin@comway.com');
  });

  it('lista, actualiza y elimina cuentas', () => {
    const a1 = createBillingAccount({ name: 'Cliente A' });
    const a2 = createBillingAccount({ name: 'Cliente B' });

    const all = getAllBillingAccounts();
    expect(all.length).toBe(2);

    updateBillingAccount(a1.id, { status: 'suspended', monthlyAmount: 50 });
    const updated = getBillingAccountById(a1.id);
    expect(updated?.status).toBe('suspended');
    expect(updated?.monthly_amount).toBe(50);

    deleteBillingAccount(a2.id);
    expect(getAllBillingAccounts().length).toBe(1);
  });
});

/**
 * Credit transactions and balance - Validate balance computation.
 *
 * Creates an account, applies credit and debit transactions, and checks
 * that the running balance is computed as the sum of all transactions.
 */
describe('Credit transactions and balance', () => {
  /**
   * beforeEach - Reset transactions and accounts.
   *
   * Clears both credit_transactions and billing_accounts so balance
   * calculations are deterministic.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM credit_transactions').run();
    db.prepare('DELETE FROM billing_accounts').run();
  });

  it('calcula balance después de créditos y débitos', () => {
    const account = createBillingAccount({ name: 'Test' });
    createCreditTransaction({ billingAccountId: account.id, amount: 100, type: 'credit', concept: 'Initial credit' });
    expect(getBalanceForBillingAccount(account.id)).toBe(100);

    createCreditTransaction({ billingAccountId: account.id, amount: 30, type: 'debit', concept: 'Usage' });
    expect(getBalanceForBillingAccount(account.id)).toBe(70);
  });
});

/**
 * Provider credit config - Validate provider credit setup and status.
 *
 * Tests provider credit configuration persistence, manual balance
 * updates, and status-level classification based on balance and limit.
 */
describe('Provider credit config', () => {
  /**
   * beforeEach - Reset provider credit state.
   *
   * Removes provider_credit_balances and provider_credit_configs rows
   * so each provider-credit test is isolated.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM provider_credit_balances').run();
    db.prepare('DELETE FROM provider_credit_configs').run();
  });

  it('crea y recupera config de proveedor', () => {
    const cfg = createProviderCreditConfig({
      provider: 'test-provider',
      label: 'Test Provider',
      providerType: 'llm',
      rechargeUrl: 'https://example.com/billing',
      supportsAutoFetch: true,
    });
    expect(cfg.provider).toBe('test-provider');

    const found = getProviderCreditConfigByProvider('test-provider');
    expect(found?.label).toBe('Test Provider');
  });

  it('actualización manual de saldo se refleja en el estado', () => {
    createProviderCreditConfig({
      provider: 'manual-llm',
      label: 'Manual LLM',
      providerType: 'llm',
      rechargeUrl: 'https://example.com/billing',
      supportsAutoFetch: false,
    });

    // Manually report a provider balance for a non-auto-fetch provider.
    const status = setManualProviderCredit('manual-llm', { balance: 45, balanceCurrency: 'USD', usageToday: 2, limitAmount: 100 });
    expect(status).toBeTruthy();
    expect(status?.balance).toBe(45);
    expect(status?.supportsAutoFetch).toBe(false);

    const latest = getLatestProviderCreditBalance('manual-llm');
    expect(latest?.balance).toBe(45);
  });

  it('determina nivel de estado según saldo y límite', () => {
    expect(getStatusLevel(50, 100)).toBe('ok');
    expect(getStatusLevel(20, 100)).toBe('low');
    expect(getStatusLevel(5, 100)).toBe('critical');
    expect(getStatusLevel(null, 100)).toBe('unknown');
  });

  it('listProviderCreditStatuses incluye campo status siempre definido', () => {
    createProviderCreditConfig({
      provider: 'status-llm',
      label: 'Status LLM',
      providerType: 'llm',
      rechargeUrl: 'https://example.com/billing',
      supportsAutoFetch: false,
    });
    setManualProviderCredit('status-llm', { balance: 45, balanceCurrency: 'USD', usageToday: 2, limitAmount: 100 });

    const statuses = listProviderCreditStatuses();
    expect(statuses.length).toBe(1);
    // Regresión: la vista /admin/billing/provider-credits hace toUpperCase()
    // sobre este campo; undefined aquí producía un 500 en la página.
    expect(statuses[0].status).toBe('ok');
  });
});
