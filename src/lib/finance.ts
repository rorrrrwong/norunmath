import type {
  Expense,
  ParticipantSummary,
  SettlementTransfer,
  TripData,
  TripSummary,
} from '../types';

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function formatMoney(cents: number, currency: string): string {
  const value = fromCents(cents);
  const absFormatted = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `-${currency} ${absFormatted}` : `${currency} ${absFormatted}`;
}

export function formatSignedMoney(cents: number, currency: string): string {
  if (cents === 0) return `${currency} 0.00`;
  const sign = cents > 0 ? '+' : '-';
  const absFormatted = Math.abs(fromCents(cents)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${currency} ${absFormatted}`;
}

export function convertToDefaultCents(amount: number, exchangeRate: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(exchangeRate)) return 0;
  return Math.round(amount * exchangeRate * 100);
}

/**
 * Largest-remainder (Hamilton) distribution so integer cents sum to `totalCents`
 * without losing or gaining 0.01 due to rounding.
 */
export function distributeByWeights(
  totalCents: number,
  items: { participantId: string; weight: number }[]
): Record<string, number> {
  const result: Record<string, number> = {};
  const positiveItems = items.filter((item) => item.weight > 0);
  if (positiveItems.length === 0 || totalCents === 0) {
    for (const item of items) {
      result[item.participantId] = 0;
    }
    return result;
  }

  const totalWeight = positiveItems.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) {
    for (const item of items) {
      result[item.participantId] = 0;
    }
    return result;
  }

  const allocations = positiveItems.map((item, idx) => {
    const exact = (totalCents * item.weight) / totalWeight;
    const floored = Math.floor(exact);
    return {
      participantId: item.participantId,
      idx,
      floored,
      remainder: exact - floored,
    };
  });

  let remainingCents =
    totalCents - allocations.reduce((sum, entry) => sum + entry.floored, 0);

  // Sort by largest fractional remainder descending, deterministic tie-break by index
  const sortedForRemainder = [...allocations].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-12) {
      return b.remainder - a.remainder;
    }
    return a.idx - b.idx;
  });

  for (let i = 0; i < sortedForRemainder.length && remainingCents > 0; i++) {
    sortedForRemainder[i].floored += 1;
    remainingCents -= 1;
  }

  for (const item of items) {
    result[item.participantId] = 0;
  }
  for (const alloc of allocations) {
    result[alloc.participantId] = (result[alloc.participantId] ?? 0) + alloc.floored;
  }

  return result;
}

export function computeExpensePaidCents(expense: Expense): Record<string, number> {
  const totalTripCents = convertToDefaultCents(expense.amount, expense.exchangeRate);
  const validPayers = expense.payers.filter((p) => p.amount > 0);
  if (validPayers.length === 0) return {};

  return distributeByWeights(
    totalTripCents,
    validPayers.map((p) => ({
      participantId: p.participantId,
      weight: p.amount,
    }))
  );
}

export function computeExpenseSharesCents(expense: Expense): Record<string, number> {
  const totalTripCents = convertToDefaultCents(expense.amount, expense.exchangeRate);
  const activeSplits = expense.splits.filter((s) => s.included);
  if (activeSplits.length === 0) return {};

  switch (expense.splitMode) {
    case 'equal': {
      return distributeByWeights(
        totalTripCents,
        activeSplits.map((s) => ({ participantId: s.participantId, weight: 1 }))
      );
    }
    case 'weight': {
      return distributeByWeights(
        totalTripCents,
        activeSplits.map((s) => ({
          participantId: s.participantId,
          weight: Math.max(0, s.weight ?? 0),
        }))
      );
    }
    case 'percentage': {
      return distributeByWeights(
        totalTripCents,
        activeSplits.map((s) => ({
          participantId: s.participantId,
          weight: Math.max(0, s.percentage ?? 0),
        }))
      );
    }
    case 'exact': {
      const exactCurrency = expense.exactCurrency ?? 'trip';
      if (exactCurrency === 'trip') {
        const direct: Record<string, number> = {};
        let sum = 0;
        for (const s of activeSplits) {
          const cents = toCents(Math.max(0, s.exactAmount ?? 0));
          direct[s.participantId] = cents;
          sum += cents;
        }
        // If entered trip-currency amounts match totalTripCents, return directly
        if (sum === totalTripCents) {
          return direct;
        }
        // Otherwise proportionally reconcile any 0.01 difference to totalTripCents
        return distributeByWeights(
          totalTripCents,
          activeSplits.map((s) => ({
            participantId: s.participantId,
            weight: Math.max(0, s.exactAmount ?? 0),
          }))
        );
      }
      // exactCurrency === 'expense': scale proportionally into default trip currency cents
      return distributeByWeights(
        totalTripCents,
        activeSplits.map((s) => ({
          participantId: s.participantId,
          weight: Math.max(0, s.exactAmount ?? 0),
        }))
      );
    }
  }
}

export function validateExpense(expense: Expense): string | null {
  if (!expense.description.trim()) {
    return 'Please enter an expense description.';
  }
  if (!Number.isFinite(expense.amount) || expense.amount <= 0) {
    return 'Amount must be greater than 0.';
  }
  if (!Number.isFinite(expense.exchangeRate) || expense.exchangeRate <= 0) {
    return 'Exchange rate must be greater than 0.';
  }

  const totalCents = toCents(expense.amount);
  const paidSumCents = expense.payers.reduce((sum, p) => sum + toCents(p.amount), 0);
  if (expense.payers.length === 0 || paidSumCents <= 0) {
    return 'At least one payer with a positive amount is required.';
  }
  if (Math.abs(paidSumCents - totalCents) > 1) {
    return `Payers total (${fromCents(paidSumCents).toFixed(2)}) must equal expense amount (${fromCents(totalCents).toFixed(2)}).`;
  }

  const activeSplits = expense.splits.filter((s) => s.included);
  if (activeSplits.length === 0) {
    return 'Select at least one participant to split with.';
  }

  if (expense.splitMode === 'weight') {
    const totalWeight = activeSplits.reduce((sum, s) => sum + (s.weight ?? 0), 0);
    if (totalWeight <= 0) {
      return 'Total weight must be greater than 0.';
    }
  } else if (expense.splitMode === 'percentage') {
    const totalPct = activeSplits.reduce((sum, s) => sum + (s.percentage ?? 0), 0);
    if (Math.abs(totalPct - 100) > 0.05) {
      return `Percentages must sum to 100% (currently ${totalPct.toFixed(2)}%).`;
    }
  } else if (expense.splitMode === 'exact') {
    const exactCurrency = expense.exactCurrency ?? 'trip';
    const targetCents =
      exactCurrency === 'trip'
        ? convertToDefaultCents(expense.amount, expense.exchangeRate)
        : toCents(expense.amount);
    const enteredCents = activeSplits.reduce(
      (sum, s) => sum + toCents(s.exactAmount ?? 0),
      0
    );
    if (Math.abs(enteredCents - targetCents) > 1) {
      return `Exact amounts (${fromCents(enteredCents).toFixed(2)}) must equal total (${fromCents(targetCents).toFixed(2)}).`;
    }
  }

  return null;
}

/**
 * Resolve a participant to their top-level covering payer, with cycle protection.
 */
export function resolveRootPayer(
  participantId: string,
  coveredBy?: Record<string, string>
): string {
  if (!coveredBy) return participantId;
  let current = participantId;
  const visited = new Set<string>();
  while (coveredBy[current]) {
    if (visited.has(current)) {
      // Cycle guard: ignore cyclic mapping
      return participantId;
    }
    visited.add(current);
    const next = coveredBy[current];
    if (next === current) break;
    current = next;
  }
  return current;
}

export function computeTripSummary(trip: TripData): TripSummary {
  const paidMap: Record<string, number> = {};
  const shareMap: Record<string, number> = {};
  const nameMap: Record<string, string> = {};

  for (const p of trip.participants) {
    paidMap[p.id] = 0;
    shareMap[p.id] = 0;
    nameMap[p.id] = p.name;
  }

  let totalTripSpendCents = 0;

  for (const expense of trip.expenses) {
    const expenseTripCents = convertToDefaultCents(expense.amount, expense.exchangeRate);
    totalTripSpendCents += expenseTripCents;

    const paidByPerson = computeExpensePaidCents(expense);
    for (const [pid, cents] of Object.entries(paidByPerson)) {
      paidMap[pid] = (paidMap[pid] ?? 0) + cents;
    }

    const sharesByPerson = computeExpenseSharesCents(expense);
    for (const [pid, cents] of Object.entries(sharesByPerson)) {
      shareMap[pid] = (shareMap[pid] ?? 0) + cents;
    }
  }

  const allIds = Array.from(
    new Set([...Object.keys(paidMap), ...Object.keys(shareMap)])
  );

  // Individual balances stay completely unchanged
  const participantSummaries: ParticipantSummary[] = allIds.map((pid) => {
    const totalPaidCents = paidMap[pid] ?? 0;
    const totalFairShareCents = shareMap[pid] ?? 0;
    return {
      participantId: pid,
      name: nameMap[pid] ?? 'Unknown',
      totalPaidCents,
      totalFairShareCents,
      netBalanceCents: totalPaidCents - totalFairShareCents,
    };
  });

  // 1. Apply "Pay on behalf of" (coveredBy) merging for Who Owes Whom only
  const validIds = new Set(allIds);
  const activeCoveredBy: Record<string, string> = {};
  if (trip.coveredBy) {
    for (const [coveredId, payerId] of Object.entries(trip.coveredBy)) {
      if (coveredId !== payerId && validIds.has(coveredId) && validIds.has(payerId)) {
        activeCoveredBy[coveredId] = payerId;
      }
    }
  }

  const effectiveBalanceMap: Record<string, number> = {};
  const coveredNamesMap: Record<string, string[]> = {};
  const coveredEntries: {
    participantId: string;
    rootId: string;
    netBalanceCents: number;
  }[] = [];

  for (const p of participantSummaries) {
    const rootId = resolveRootPayer(p.participantId, activeCoveredBy);
    effectiveBalanceMap[rootId] = (effectiveBalanceMap[rootId] ?? 0) + p.netBalanceCents;
    if (rootId !== p.participantId) {
      if (!coveredNamesMap[rootId]) coveredNamesMap[rootId] = [];
      coveredNamesMap[rootId].push(p.name);
      coveredEntries.push({
        participantId: p.participantId,
        rootId,
        netBalanceCents: p.netBalanceCents,
      });
    }
  }

  const getDisplayName = (pid: string): string => {
    const baseName = nameMap[pid] ?? 'Unknown';
    const covered = coveredNamesMap[pid];
    if (!covered || covered.length === 0) return baseName;
    return `${baseName} (incl. ${covered.join(', ')})`;
  };

  // Directional transfer accumulator so same-direction custom + greedy merge cleanly
  const transferOrder: string[] = [];
  const transferMap = new Map<
    string,
    { fromId: string; toId: string; amountCents: number; isCustom: boolean }
  >();

  const addTransfer = (
    fromId: string,
    toId: string,
    amountCents: number,
    isCustom: boolean
  ) => {
    if (amountCents <= 0 || fromId === toId) return;
    const key = `${fromId}->${toId}`;
    const existing = transferMap.get(key);
    if (existing) {
      existing.amountCents += amountCents;
      if (isCustom) existing.isCustom = true;
    } else {
      transferOrder.push(key);
      transferMap.set(key, { fromId, toId, amountCents, isCustom });
    }
  };

  // 2. Apply custom "From pays To" routes in order before greedy settlement
  const routeAppliedCents: Record<string, number> = {};
  const routes = trip.paymentRoutes ?? [];

  for (const route of routes) {
    const fromValid = route.fromId in effectiveBalanceMap;
    const toValid = route.toId in effectiveBalanceMap;
    if (!fromValid || !toValid || route.fromId === route.toId) {
      routeAppliedCents[route.id] = 0;
      continue;
    }

    const fromBal = effectiveBalanceMap[route.fromId] ?? 0;
    const toBal = effectiveBalanceMap[route.toId] ?? 0;
    let transferCents = 0;

    if (
      typeof route.amount === 'number' &&
      Number.isFinite(route.amount) &&
      route.amount > 0
    ) {
      transferCents = toCents(route.amount);
    } else if (fromBal < 0) {
      transferCents = toBal > 0 ? Math.min(-fromBal, toBal) : -fromBal;
    }

    routeAppliedCents[route.id] = transferCents;

    if (transferCents > 0) {
      effectiveBalanceMap[route.fromId] = fromBal + transferCents;
      effectiveBalanceMap[route.toId] = toBal - transferCents;
      addTransfer(route.fromId, route.toId, transferCents, true);
    }
  }

  // 3. Greedy debt simplification on remaining balances
  const debtors = Object.entries(effectiveBalanceMap)
    .filter(([, bal]) => bal < 0)
    .map(([id, bal]) => ({ id, name: nameMap[id] ?? 'Unknown', amount: -bal }));

  const creditors = Object.entries(effectiveBalanceMap)
    .filter(([, bal]) => bal > 0)
    .map(([id, bal]) => ({ id, name: nameMap[id] ?? 'Unknown', amount: bal }));

  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
    creditors.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

    const debtor = debtors[0];
    const creditor = creditors[0];
    const transfer = Math.min(debtor.amount, creditor.amount);

    if (transfer > 0) {
      addTransfer(debtor.id, creditor.id, transfer, false);
    }

    debtor.amount -= transfer;
    creditor.amount -= transfer;

    if (debtor.amount <= 0) debtors.shift();
    if (creditor.amount <= 0) creditors.shift();
  }

  const settlements: SettlementTransfer[] = transferOrder.map((key) => {
    const entry = transferMap.get(key)!;
    const item: SettlementTransfer = {
      fromId: entry.fromId,
      fromName: getDisplayName(entry.fromId),
      toId: entry.toId,
      toName: getDisplayName(entry.toId),
      amountCents: entry.amountCents,
    };
    if (entry.isCustom) {
      item.isCustom = true;
    }
    return item;
  });

  // 4. Append internal covered-by rows after external transfers
  for (const entry of coveredEntries) {
    if (entry.netBalanceCents === 0) continue;
    const fromId = entry.netBalanceCents < 0 ? entry.participantId : entry.rootId;
    const toId = entry.netBalanceCents < 0 ? entry.rootId : entry.participantId;
    settlements.push({
      fromId,
      fromName: nameMap[fromId] ?? 'Unknown',
      toId,
      toName: nameMap[toId] ?? 'Unknown',
      amountCents: Math.abs(entry.netBalanceCents),
      isCustom: true,
    });
  }

  return {
    totalTripSpendCents,
    participantSummaries,
    settlements,
    ...(routes.length > 0 ? { routeAppliedCents } : {}),
  };
}
