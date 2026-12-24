import { describe, expect, it } from 'vitest';
import {
  computeExpensePaidCents,
  computeExpenseSharesCents,
  computeTripSummary,
  distributeByWeights,
  resolveRootPayer,
  validateExpense,
} from './finance';
import type { Expense, TripData } from '../types';

describe('distributeByWeights', () => {
  it('handles indivisible amounts cleanly (100.00 / 3)', () => {
    const shares = distributeByWeights(10000, [
      { participantId: 'a', weight: 1 },
      { participantId: 'b', weight: 1 },
      { participantId: 'c', weight: 1 },
    ]);
    expect(shares).toEqual({ a: 3334, b: 3333, c: 3333 });
    expect(shares.a + shares.b + shares.c).toBe(10000);
  });

  it('distributes weighted remainders by largest remainder', () => {
    const shares = distributeByWeights(1000, [
      { participantId: 'a', weight: 1 },
      { participantId: 'b', weight: 2 },
      { participantId: 'c', weight: 1.5 },
    ]);
    expect(shares.a + shares.b + shares.c).toBe(1000);
    expect(shares).toEqual({ a: 222, b: 445, c: 333 });
  });
});

describe('expense split modes and multi-currency', () => {
  const baseExpense: Expense = {
    id: 'e1',
    description: 'Sushi Dinner',
    date: '2026-12-03',
    amount: 10000, // 10,000 JPY
    currency: 'JPY',
    exchangeRate: 0.052, // 520.00 HKD = 52000 cents
    payers: [{ participantId: 'alice', amount: 10000 }],
    splitMode: 'equal',
    splits: [
      { participantId: 'alice', included: true },
      { participantId: 'bob', included: true },
      { participantId: 'carol', included: true },
    ],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  };

  it('computes equal split in default currency cents', () => {
    const shares = computeExpenseSharesCents(baseExpense);
    expect(shares.alice + shares.bob + shares.carol).toBe(52000);
    expect(shares).toEqual({ alice: 17334, bob: 17333, carol: 17333 });
  });

  it('computes percentage split and validates 100% total', () => {
    const exp: Expense = {
      ...baseExpense,
      splitMode: 'percentage',
      splits: [
        { participantId: 'alice', included: true, percentage: 50 },
        { participantId: 'bob', included: true, percentage: 30 },
        { participantId: 'carol', included: true, percentage: 20 },
      ],
    };
    expect(validateExpense(exp)).toBeNull();
    expect(computeExpenseSharesCents(exp)).toEqual({
      alice: 26000,
      bob: 15600,
      carol: 10400,
    });

    const invalidPct: Expense = {
      ...exp,
      splits: [
        { participantId: 'alice', included: true, percentage: 50 },
        { participantId: 'bob', included: true, percentage: 30 },
        { participantId: 'carol', included: true, percentage: 10 },
      ],
    };
    expect(validateExpense(invalidPct)).toContain('100%');
  });

  it('computes exact split in both trip currency and expense currency', () => {
    const exactTrip: Expense = {
      ...baseExpense,
      splitMode: 'exact',
      exactCurrency: 'trip',
      splits: [
        { participantId: 'alice', included: true, exactAmount: 200 },
        { participantId: 'bob', included: true, exactAmount: 200 },
        { participantId: 'carol', included: true, exactAmount: 120 },
      ],
    };
    expect(validateExpense(exactTrip)).toBeNull();
    expect(computeExpenseSharesCents(exactTrip)).toEqual({
      alice: 20000,
      bob: 20000,
      carol: 12000,
    });

    const exactExpense: Expense = {
      ...baseExpense,
      splitMode: 'exact',
      exactCurrency: 'expense',
      splits: [
        { participantId: 'alice', included: true, exactAmount: 5000 },
        { participantId: 'bob', included: true, exactAmount: 3000 },
        { participantId: 'carol', included: true, exactAmount: 2000 },
      ],
    };
    expect(validateExpense(exactExpense)).toBeNull();
    expect(computeExpenseSharesCents(exactExpense)).toEqual({
      alice: 26000,
      bob: 15600,
      carol: 10400,
    });
  });

  it('handles multi-payer conversion without rounding drift', () => {
    const multiPayer: Expense = {
      ...baseExpense,
      amount: 100,
      exchangeRate: 0.3333, // 3333 cents
      payers: [
        { participantId: 'alice', amount: 50 },
        { participantId: 'bob', amount: 50 },
      ],
    };
    const paid = computeExpensePaidCents(multiPayer);
    expect(paid.alice + paid.bob).toBe(3333);
  });
});

describe('computeTripSummary & greedy settlement', () => {
  it('balances debits and credits to zero and minimizes transactions', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Tokyo 2026',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
        { id: 'c', name: 'Carol' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Hotel',
          date: '2026-12-01',
          amount: 300,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'a', amount: 300 }],
          splitMode: 'equal',
          splits: [
            { participantId: 'a', included: true },
            { participantId: 'b', included: true },
            { participantId: 'c', included: true },
          ],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 'e2',
          description: 'Trains',
          date: '2026-12-02',
          amount: 150,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'b', amount: 150 }],
          splitMode: 'equal',
          splits: [
            { participantId: 'a', included: true },
            { participantId: 'b', included: true },
            { participantId: 'c', included: true },
          ],
          createdAt: '2026-12-02T00:00:00Z',
          updatedAt: '2026-12-02T00:00:00Z',
        },
      ],
      updatedAt: '2026-12-02T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    expect(summary.totalTripSpendCents).toBe(45000);
    const netSum = summary.participantSummaries.reduce(
      (sum, p) => sum + p.netBalanceCents,
      0
    );
    expect(netSum).toBe(0);

    // Each owes 150. Alice paid 300 (+150), Bob paid 150 (0), Carol paid 0 (-150)
    // Minimum transactions: 1 (Carol pays Alice 150.00)
    expect(summary.settlements).toEqual([
      {
        fromId: 'c',
        fromName: 'Carol',
        toId: 'a',
        toName: 'Alice',
        amountCents: 15000,
      },
    ]);
  });

  it('merges covered participant balances into payer only in Who Owes Whom', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Family Trip',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
        { id: 'c', name: 'Carol' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Dinner',
          date: '2026-12-01',
          amount: 300,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'c', amount: 300 }],
          splitMode: 'equal',
          splits: [
            { participantId: 'a', included: true },
            { participantId: 'b', included: true },
            { participantId: 'c', included: true },
          ],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      coveredBy: { b: 'a' },
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    // Balances table stays individual
    const aliceRow = summary.participantSummaries.find((p) => p.participantId === 'a');
    const bobRow = summary.participantSummaries.find((p) => p.participantId === 'b');
    expect(aliceRow?.netBalanceCents).toBe(-10000);
    expect(bobRow?.netBalanceCents).toBe(-10000);

    // Who Owes Whom merges Bob into Alice externally and appends Bob pays Alice [Custom]
    expect(summary.settlements).toEqual([
      {
        fromId: 'a',
        fromName: 'Alice (incl. Bob)',
        toId: 'c',
        toName: 'Carol',
        amountCents: 20000,
      },
      {
        fromId: 'b',
        fromName: 'Bob',
        toId: 'a',
        toName: 'Alice',
        amountCents: 10000,
        isCustom: true,
      },
    ]);
  });

  it('shows mirror B pays A [Custom] row when covered participant has positive credit', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Covered Credit Trip',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
        { id: 'c', name: 'Carol' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Hotel',
          date: '2026-12-01',
          amount: 300,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'b', amount: 300 }],
          splitMode: 'equal',
          splits: [
            { participantId: 'a', included: true },
            { participantId: 'b', included: true },
            { participantId: 'c', included: true },
          ],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      coveredBy: { b: 'a' },
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    // Alice -100, Bob +200, Carol -100 => Carol pays Alice (incl. Bob) 100, Alice pays Bob 200 [Custom]
    expect(summary.settlements).toEqual([
      {
        fromId: 'c',
        fromName: 'Carol',
        toId: 'a',
        toName: 'Alice (incl. Bob)',
        amountCents: 10000,
      },
      {
        fromId: 'a',
        fromName: 'Alice',
        toId: 'b',
        toName: 'Bob',
        amountCents: 20000,
        isCustom: true,
      },
    ]);
  });

  it('omits internal covered-by row when covered participant net balance is zero', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Covered Zero Trip',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
        { id: 'c', name: 'Carol' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Coffee',
          date: '2026-12-01',
          amount: 100,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'c', amount: 100 }],
          splitMode: 'exact',
          exactCurrency: 'trip',
          splits: [{ participantId: 'a', included: true, exactAmount: 100 }],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      coveredBy: { b: 'a' },
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    expect(summary.settlements).toEqual([
      {
        fromId: 'a',
        fromName: 'Alice (incl. Bob)',
        toId: 'c',
        toName: 'Carol',
        amountCents: 10000,
      },
    ]);
  });

  it('guards against cyclic coveredBy mappings', () => {
    expect(resolveRootPayer('a', { a: 'b', b: 'a' })).toBe('a');
    expect(resolveRootPayer('b', { a: 'b', b: 'a' })).toBe('b');
  });

  it('merges same-direction custom route and greedy transfer with isCustom badge', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Route Merge Test',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
        { id: 'c', name: 'Carol' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Stay',
          date: '2026-12-01',
          amount: 300,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [
            { participantId: 'b', amount: 100 },
            { participantId: 'c', amount: 200 },
          ],
          splitMode: 'exact',
          exactCurrency: 'trip',
          splits: [{ participantId: 'a', included: true, exactAmount: 300 }],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      paymentRoutes: [{ id: 'r1', fromId: 'a', toId: 'c', amount: 50 }],
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    expect(summary.routeAppliedCents?.r1).toBe(5000);
    expect(summary.settlements).toEqual([
      {
        fromId: 'a',
        fromName: 'Alice',
        toId: 'c',
        toName: 'Carol',
        amountCents: 20000,
        isCustom: true,
      },
      {
        fromId: 'a',
        fromName: 'Alice',
        toId: 'b',
        toName: 'Bob',
        amountCents: 10000,
      },
    ]);
  });

  it('supports blank-amount pass-through route to a non-creditor', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Pass-through Test',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
        { id: 'c', name: 'Carol' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Tickets',
          date: '2026-12-01',
          amount: 150,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'c', amount: 150 }],
          splitMode: 'exact',
          exactCurrency: 'trip',
          splits: [
            { participantId: 'a', included: true, exactAmount: 100 },
            { participantId: 'b', included: true, exactAmount: 50 },
          ],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      paymentRoutes: [{ id: 'r1', fromId: 'a', toId: 'b' }],
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    expect(summary.routeAppliedCents?.r1).toBe(10000);
    expect(summary.settlements).toEqual([
      {
        fromId: 'a',
        fromName: 'Alice',
        toId: 'b',
        toName: 'Bob',
        amountCents: 10000,
        isCustom: true,
      },
      {
        fromId: 'b',
        fromName: 'Bob',
        toId: 'c',
        toName: 'Carol',
        amountCents: 15000,
      },
    ]);
  });

  it('skips blank-amount route when sender is not a debtor', () => {
    const trip: TripData = {
      version: 1,
      tripName: 'Skip Non-Debtor Test',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'a', name: 'Alice' },
        { id: 'b', name: 'Bob' },
      ],
      expenses: [
        {
          id: 'e1',
          description: 'Lunch',
          date: '2026-12-01',
          amount: 100,
          currency: 'HKD',
          exchangeRate: 1,
          payers: [{ participantId: 'a', amount: 100 }],
          splitMode: 'exact',
          exactCurrency: 'trip',
          splits: [{ participantId: 'b', included: true, exactAmount: 100 }],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      paymentRoutes: [{ id: 'r1', fromId: 'a', toId: 'b' }],
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const summary = computeTripSummary(trip);
    expect(summary.routeAppliedCents?.r1).toBe(0);
    expect(summary.settlements).toEqual([
      {
        fromId: 'b',
        fromName: 'Bob',
        toId: 'a',
        toName: 'Alice',
        amountCents: 10000,
      },
    ]);
  });
});
