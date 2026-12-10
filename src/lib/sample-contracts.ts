export interface SampleContract {
  id: string;
  title: string;
  subtitle: string;
  expectedPath: string;
  badgeLabel: string;
  defaultSimulateTransient503: boolean;
  rawText: string;
}

export const SAMPLE_CONTRACTS: SampleContract[] = [
  {
    id: 'medcore-q1',
    title: 'MedCore Supplies — Q1 Renewal',
    subtitle: 'Clean Match (<= 2% variance)',
    expectedPath: 'AUTO_APPROVED end-to-end → writes GCP Audit Ledger',
    badgeLabel: 'Clean Match',
    defaultSimulateTransient503: false,
    rawText: `VENDOR SUPPLY RENEWAL AGREEMENT
Contract Reference: MC-2026-Q1-014
Vendor: MedCore Medical Supplies Inc.
Effective Date: 2026-01-01
Expiration Date: 2026-12-31
SLA Terms: 99.4% on-time hospital dock delivery within 48 hours; lot traceability required.

SCHEDULE A — CONTRACTED LINE ITEMS (USD):
1. SKU: MED-GLOVE-NIT-L | Nitrile Exam Gloves Powder-Free Large (Case/1000) | Qty: 400 CASE | Unit Price: $42.50
2. SKU: MED-SYR-5ML | Sterile Luer-Lock Syringes 5mL (Box/200) | Qty: 650 BOX | Unit Price: $28.90
3. SKU: MED-MASK-N95 | NIOSH N95 Particulate Respirator (Box/50) | Qty: 250 BOX | Unit Price: $64.80

Approved for automated ERP catalog reconciliation upon receipt.`,
  },
  {
    id: 'apex-freight',
    title: 'Apex Logistics — Freight Addendum',
    subtitle: 'Pricing Variance (+14.2% & +9.8%)',
    expectedPath: 'NEEDS_APPROVAL → durable HITL hook pause until Approve/Reject',
    badgeLabel: 'HITL Variance',
    defaultSimulateTransient503: false,
    rawText: `COLD-CHAIN LOGISTICS RATE ADDENDUM
Contract Reference: APX-FRT-2026-882
Vendor: Apex Regional Logistics LLC
Effective Date: 2026-02-01
Expiration Date: 2026-08-31
SLA Terms: Continuous 2C-8C reefer monitoring with 4-hour excursion alerting and GPS geofencing.

SCHEDULE B — REVISED LANE & SURCHARGE PRICING (USD):
1. SKU: LOG-FRT-ZONE4 | Refrigerated Zone-4 Regional Freight Lane | Qty: 36 SHIPMENT | Unit Price: $1,427.50
2. SKU: LOG-FUEL-SUR | Temperature-Controlled Diesel Fuel Surcharge | Qty: 36 SHIPMENT | Unit Price: $203.13
3. SKU: LOG-PALLET-STD | Heat-Treated ISPM-15 Pharma Pallet Handling | Qty: 420 PALLET | Unit Price: $34.50

Notice: Peak-season reefer capacity adjustments reflected in Zone-4 and fuel lines.`,
  },
  {
    id: 'vanguard-coldchain',
    title: 'Vanguard Pharma — Cold Chain',
    subtitle: 'Resilience Chaos (2x 503 Retry + HITL)',
    expectedPath: 'Recovers on ERP Attempt 3/3 → flags +11.5% & unknown SKU → HITL',
    badgeLabel: 'Chaos + Retry',
    defaultSimulateTransient503: true,
    rawText: `BIOLOGICS SPECIALTY PACKAGING & TELEMETRY CONTRACT
Contract Reference: VGP-COLD-2026-309
Vendor: Vanguard Pharma Packaging Systems
Effective Date: 2026-03-01
Expiration Date: 2027-02-28
SLA Terms: Validated 96-hour thermal hold at 2C-8C with NIST-calibrated BLE chain-of-custody logs.

SCHEDULE C — BIOLOGICS COLD-CHAIN ITEMS (USD):
1. SKU: PHA-COLD-2C8C | Validated 2C-8C Biologics Thermal Shipper | Qty: 120 UNIT | Unit Price: $468.30
2. SKU: PHA-LOGGER-BLE | NIST-Calibrated BLE Temperature Telemetry Logger | Qty: 240 UNIT | Unit Price: $76.00
3. SKU: PHA-DRYICE-EXP | Expedited Dry-Ice Sub-Zero Contingency Kit (Unlisted) | Qty: 45 UNIT | Unit Price: $195.00

Requires compliance sign-off for non-catalog contingency SKU and thermal shipper uplift.`,
  },
];
