export interface Participant {
  id: string;
  name: string;
}

export interface PayerEntry {
  participantId: string;
  amount: number; // In expense currency
}

export type SplitMode = 'equal' | 'weight' | 'percentage' | 'exact';

export type ExactCurrency = 'trip' | 'expense';

export interface SplitShareInput {
  participantId: string;
  included: boolean;
  weight?: number;
  percentage?: number;
  exactAmount?: number;
}

export interface Expense {
  id: string;
  description: string;
  date: string; // YYYY-MM-DD
  amount: number; // In expense currency
  currency: string;
  exchangeRate: number; // 1 unit of `currency` = `exchangeRate` units of `defaultCurrency`
  payers: PayerEntry[];
  splitMode: SplitMode;
  exactCurrency?: ExactCurrency;
  splits: SplitShareInput[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRoute {
  id: string;
  fromId: string;
  toId: string;
  amount?: number; // Optional fixed amount in default trip currency
}

export interface TripData {
  version: 1;
  tripName: string;
  defaultCurrency: string;
  participants: Participant[];
  expenses: Expense[];
  coveredBy?: Record<string, string>; // coveredParticipantId -> coveringPayerId
  paymentRoutes?: PaymentRoute[];
  updatedAt: string;
}

export interface EncryptedPayload {
  salt: string;
  iv: string;
  ciphertext: string;
  iterations?: number;
}

export type SyncStatus = 'idle' | 'syncing' | 'saved' | 'error';

export interface ParticipantSummary {
  participantId: string;
  name: string;
  totalPaidCents: number;
  totalFairShareCents: number;
  netBalanceCents: number; // + means owed to them, - means they owe
}

export interface SettlementTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amountCents: number;
  isCustom?: boolean;
}

export interface TripSummary {
  totalTripSpendCents: number;
  participantSummaries: ParticipantSummary[];
  settlements: SettlementTransfer[];
  routeAppliedCents?: Record<string, number>;
}
