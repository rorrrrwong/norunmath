export const COMMON_CURRENCIES = [
  { code: 'HKD', name: 'Hong Kong Dollar' },
  { code: 'JPY', name: 'Japanese Yen' },
  { code: 'USD', name: 'US Dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'TWD', name: 'New Taiwan Dollar' },
  { code: 'AUD', name: 'Australian Dollar' },
  { code: 'GBP', name: 'British Pound' },
  { code: 'SGD', name: 'Singapore Dollar' },
  { code: 'KRW', name: 'South Korean Won' },
  { code: 'THB', name: 'Thai Baht' },
  { code: 'CNY', name: 'Chinese Yuan' },
  { code: 'CAD', name: 'Canadian Dollar' },
  { code: 'NZD', name: 'New Zealand Dollar' },
  { code: 'CHF', name: 'Swiss Franc' },
  { code: 'MYR', name: 'Malaysian Ringgit' },
  { code: 'VND', name: 'Vietnamese Dong' },
  { code: 'MOP', name: 'Macanese Pataca' },
];

// In-memory session cache: baseCurrency -> { rates, fetchedAt }
const rateCache = new Map<string, { rates: Record<string, number>; fetchedAt: number }>();
const CACHE_TTL_MS = 1000 * 60 * 15; // 15 minutes

export async function fetchExchangeRate(
  fromCurrency: string,
  toCurrency: string
): Promise<number> {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();

  if (from === to) return 1;

  const cached = rateCache.get(from);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    const rate = cached.rates[to];
    if (typeof rate === 'number' && rate > 0) {
      return Number(rate.toFixed(6));
    }
  }

  const response = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`);
  if (!response.ok) {
    throw new Error(`Exchange rate lookup failed (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as {
    result?: string;
    rates?: Record<string, number>;
  };

  if (data.result !== 'success' || !data.rates || typeof data.rates[to] !== 'number') {
    throw new Error(`Exchange rate not available for ${from} → ${to}.`);
  }

  rateCache.set(from, { rates: data.rates, fetchedAt: Date.now() });
  return Number(data.rates[to].toFixed(6));
}
