// The plans an owner account can be on. These values seed the AccountPlan table, which the app reads; the plan
// matrix and the terms quote the same numbers.
export const PLAN_KEYS = ['FREE', 'STANDARD', 'PREMIUM'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export type PlanLimits = { stores: number; products: number; ordersPerMonth: number; storageMb: number };
export type Plan = { key: PlanKey; name: string; priceCents: number; limits: PlanLimits };

export const PLAN_SEED: readonly Plan[] = [
  { key: 'FREE', name: 'Free', priceCents: 0, limits: { stores: 1, products: 10, ordersPerMonth: 30, storageMb: 100 } },
  { key: 'STANDARD', name: 'Standard', priceCents: 900, limits: { stores: 3, products: 100, ordersPerMonth: 300, storageMb: 1024 } },
  { key: 'PREMIUM', name: 'Premium', priceCents: 2900, limits: { stores: 10, products: 1000, ordersPerMonth: 3000, storageMb: 2048 } },
];

// The plan a trial gives.
export const TRIAL_PLAN: PlanKey = 'STANDARD';

export const isPlanKey = (value: unknown): value is PlanKey => PLAN_KEYS.includes(value as PlanKey);
export const planRank = (key: PlanKey): number => PLAN_KEYS.indexOf(key);

export const formatStorage = (mb: number): string => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`);

const count = (value: number) => value.toLocaleString('en-US');

// What a plan includes, one line per limit: "3 stores", "100 products", "300 orders a month", "1 GB of files".
export const planIncludes = ({ stores, products, ordersPerMonth, storageMb }: PlanLimits): string[] => [
  `${count(stores)} ${stores === 1 ? 'store' : 'stores'}`, `${count(products)} products`, `${count(ordersPerMonth)} orders a month`, `${formatStorage(storageMb)} of files`,
];
