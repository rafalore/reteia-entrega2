import { AsyncLocalStorage } from 'async_hooks';

/**
 * The `crossTenantDenied` flag is set by the `db.prepare` wrapper when a tenant-scoped by-id UPDATE/DELETE changed 0 rows although the row exists in another tenant; a middleware turns that request into a 404 (BOLA, GNORM N54).
 */
const tenantScopeAls = new AsyncLocalStorage<{ tenantId: string | null; crossTenantDenied: boolean }>();

export function runWithTenantScope<T>(tenantId: string | null, fn: () => T): T {
    return tenantScopeAls.run({ tenantId, crossTenantDenied: false }, fn);
}

export function getCurrentTenantId(): string | null {
    const store = tenantScopeAls.getStore();
    return store?.tenantId ?? null;
}

export function markCrossTenantDenied(): void {
    const store = tenantScopeAls.getStore();
    if (store) {
        store.crossTenantDenied = true;
    }
}

export function wasCrossTenantDenied(): boolean {
    const store = tenantScopeAls.getStore();
    return store?.crossTenantDenied ?? false;
}
