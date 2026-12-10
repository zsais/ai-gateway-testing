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
    <aside
      data-catalog-fetched-at={snapshot.fetchedAt}
      className="flex h-full flex-col rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-4 shadow-xl shadow-black/20"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              GCP Master Pricing Catalog
            </h2>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            System of record hosted on Google Cloud Run.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
          <Layers className="h-3 w-3" />
          Cached via &apos;use cache&apos;
        </span>
      </div>

      {/* Cache Telemetry Strip */}
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5 text-[11px]">
        <div>
          <span className="flex items-center gap-1 text-zinc-500">
            <Clock className="h-3 w-3 text-amber-400/80" />
            Cached At (fetchedAt)
          </span>
          <p
            data-testid="catalog-fetched-at"
            className="mt-0.5 font-mono text-[11px] font-medium text-amber-200"
          >
            {formatUtcTime(snapshot.fetchedAt)}
          </p>
        </div>
        <div>
          <span className="flex items-center gap-1 text-zinc-500">
            <Cloud className="h-3 w-3 text-amber-400/80" />
            ERP Catalog Version
          </span>
          <p className="mt-0.5 font-mono text-[11px] font-medium text-zinc-200">
            {snapshot.source === 'gcp-live'
              ? `v${snapshot.catalogVersion} · Live GCP`
              : 'Waiting for GCP Stub'}
          </p>
        </div>
      </div>

      {/* SKU List */}
      <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-0.5">
        {snapshot.items.map((item) => (
          <div
            key={item.sku}
            className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 px-3 py-2.5 transition hover:border-amber-500/30"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-amber-300">
                {item.sku}
              </span>
              <span className="font-mono text-xs font-semibold text-zinc-100">
                ${item.unitPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                <span className="ml-1 text-[10px] font-normal text-zinc-500">
                  /{item.uom}
                </span>
              </span>
            </div>
            <p className="mt-1 line-clamp-1 text-xs text-zinc-300">
              {item.description}
            </p>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-zinc-500">
              <span>{item.category}</span>
              <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-400">
                ±{item.maxAllowedVariancePct}% policy
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* On-Demand Revalidation Control */}
      <div className="mt-4 border-t border-zinc-800/80 pt-3">
        <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-500">
          <span>
            Tag: <code className="font-mono text-amber-300/90">erp-catalog</code>
          </span>
          <span>
            TTL: <code className="font-mono text-zinc-300">hours</code>
          </span>
        </div>
        <CatalogRevalidateButton />
      </div>
    </aside>
  );
}
