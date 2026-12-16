// Dollar prices of one unit: of the assets stores price in, and of the currencies shoppers may know better.
export interface Rates { assets: Record<string, number>; currencies: Record<string, number> }

const EURO = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];
const CURRENCY_OF: Record<string, string> = {
  GB: 'GBP', CH: 'CHF', CA: 'CAD', MX: 'MXN', AR: 'ARS', BR: 'BRL', TH: 'THB', ...Object.fromEntries(EURO.map((region) => [region, 'EUR'])),
};

// About what `amount` is worth, such as "$4.20", in the currency of the browser language's region when it has a rate,
// otherwise in US dollars. Null for an asset without a rate.
export function approximate(amount: string | number, assetCode: string, rates: Rates, language: string): string | null {
  const dollars = Number(amount) * (Object.hasOwn(rates.assets, assetCode) ? rates.assets[assetCode] : NaN);
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  const region = /-([A-Z]{2})\b/.exec(language)?.[1] ?? '';
  const wanted = CURRENCY_OF[region];
  const rate = wanted && rates.currencies[wanted];
  const [currency, value] = rate ? [wanted, dollars / rate] : ['USD', dollars];
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  return value < 0.01 ? `less than ${money.format(0.01)}` : money.format(value);
}
