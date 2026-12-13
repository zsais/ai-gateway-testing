import { cacheLife, cacheTag } from 'next/cache';
import { Database, Clock, Layers, Cloud } from 'lucide-react';
import { fetchErpCatalog } from '@/lib/gcp-client';
import type { ErpCatalogItem } from '@/lib/schemas';
import { CatalogRevalidateButton } from './CatalogRevalidateButton';

interface CachedCatalogSnapshot {
  service: string;
  catalogVersion: number;
  updatedAt: string;
  fetchedAt: string;
  source: 'gcp-live' | 'build-fallback';
  items: ErpCatalogItem[];
}

const BUILD_FALLBACK_ITEMS: ErpCatalogItem[] = [
  {
    sku: 'MED-GLOVE-NIT-L',
    description: 'Nitrile Exam Gloves — Powder-Free Large (Case/1000)',
    category: 'Medical Consumables',
    unitPrice: 42.0,
    uom: 'CASE',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: 'build-time-placeholder',
  },
  {
    sku: 'LOG-FRT-ZONE4',
    description: 'Refrigerated Zone-4 Regional Freight Lane',
    category: 'Cold-Chain Logistics',
    unitPrice: 1250.0,
    uom: 'SHIPMENT',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: 'build-time-placeholder',
  },
  {
    sku: 'PHA-COLD-2C8C',
    description: 'Validated 2C-8C Biologics Thermal Shipper',
    category: 'Biologics Cold Chain',
    unitPrice: 420.0,
    uom: 'UNIT',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: 'build-time-placeholder',
  },
];

// ARCH DECISION: Use Next.js 16 Cache Components ('use cache' + cacheTag + cacheLife)
// to cache the cross-cloud GCP Cloud Run catalog at the Vercel layer for hours while
// allowing instant on-demand invalidation via revalidateTag('erp-catalog', 'max').
export async function getCachedCatalogSnapshot(): Promise<CachedCatalogSnapshot> {
  'use cache';
  cacheTag('erp-catalog');

  try {
    const catalog = await fetchErpCatalog();
    cacheLife('hours');
    return {
      service: catalog.service,
      catalogVersion: catalog.catalogVersion,
      updatedAt: catalog.updatedAt,
      fetchedAt: new Date().toISOString(),
      source: 'gcp-live',
      items: catalog.items,
    };
  } catch {
    // ARCH DECISION: When `next build` prerenders this cached boundary offline without
    // /gcp-erp-service running, downgrade cacheLife to 'seconds' so the build succeeds
    // cleanly and immediately hydrates live GCP data once the Cloud Run service is up.
    cacheLife('seconds');
    return {
      service: 'GCP Cloud Run Master Pricing Catalog (Offline Build Fallback)',
      catalogVersion: 0,
      updatedAt: new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      source: 'build-fallback',
      items: BUILD_FALLBACK_ITEMS,
    };
  }
}

function formatUtcTime(iso: string): string {
  try {
    return new Date(iso).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return iso;
  }
}

export async function CatalogPanel() {
  const snapshot = await getCachedCatalogSnapshot();

  return (
    <section
      data-catalog-fetched-at={snapshot.fetchedAt}
      className="rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-6 shadow-[var(--geist-shadow-sm)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[var(--geist-success)]" />
            <h2 className="text-lg font-semibold text-[var(--geist-foreground)]">
              GCP Master Pricing Catalog
            </h2>
          </div>
          <p className="mt-1 text-sm text-[var(--geist-muted)]">
            System of record hosted on Google Cloud Run and cached at the Vercel
            edge.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--geist-cyan-border)] bg-[var(--geist-cyan-bg)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--geist-cyan-text)]">
          <Layers className="h-3.5 w-3.5" />
          &apos;use cache&apos;
        </span>
      </div>

      {/* Cache Telemetry Strip */}
      <div className="mt-6 grid grid-cols-1 gap-4 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] p-4 sm:grid-cols-4">
        <div>
          <span className="flex items-center gap-1.5 text-xs text-[var(--geist-muted)]">
            <Clock className="h-3.5 w-3.5" />
            Cached At
          </span>
          <p
            data-testid="catalog-fetched-at"
            className="mt-1 font-mono text-xs font-medium text-[var(--geist-foreground)]"
          >
            {formatUtcTime(snapshot.fetchedAt)}
          </p>
        </div>
        <div>
          <span className="flex items-center gap-1.5 text-xs text-[var(--geist-muted)]">
            <Cloud className="h-3.5 w-3.5" />
            ERP Version
          </span>
          <p className="mt-1 font-mono text-xs font-medium text-[var(--geist-foreground)]">
            {snapshot.source === 'gcp-live'
              ? `v${snapshot.catalogVersion} · Live GCP`
              : 'Waiting for GCP Stub'}
          </p>
        </div>
        <div>
          <span className="block text-xs text-[var(--geist-muted)]">
            Cache Tag
          </span>
          <p className="mt-1 font-mono text-xs font-medium text-[var(--geist-success)]">
            erp-catalog
          </p>
        </div>
        <div>
          <span className="block text-xs text-[var(--geist-muted)]">
            Cache TTL
          </span>
          <p className="mt-1 font-mono text-xs font-medium text-[var(--geist-foreground)]">
            hours
          </p>
        </div>
      </div>

      {/* SKU Grid */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {snapshot.items.map((item) => (
          <div
            key={item.sku}
            className="flex flex-col justify-between rounded-lg border border-[var(--geist-border)] bg-[var(--geist-background)] p-4 transition hover:border-[var(--geist-border-strong)]"
          >
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-[var(--geist-success)]">
                  {item.sku}
                </span>
                <span className="font-mono text-sm font-semibold text-[var(--geist-foreground)]">
                  $
                  {item.unitPrice.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                  })}
                  <span className="ml-0.5 text-xs font-normal text-[var(--geist-muted)]">
                    /{item.uom}
                  </span>
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--geist-secondary)]">
                {item.description}
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-[var(--geist-border)] pt-2.5 text-xs text-[var(--geist-muted)]">
              <span className="truncate">{item.category}</span>
              <span className="shrink-0 rounded border border-[var(--geist-border)] bg-[var(--geist-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--geist-foreground)]">
                ±{item.maxAllowedVariancePct}%
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* On-Demand Revalidation Control */}
      <div className="mt-6 border-t border-[var(--geist-border)] pt-4">
        <CatalogRevalidateButton />
      </div>
    </section>
  );
}
