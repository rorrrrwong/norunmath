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

export type TravelCategory =
  | 'hotel'
  | 'food'
  | 'travel'
  | 'visit'
  | 'shopping'
  | 'other';

export interface TravelSpot {
  id: string;
  title: string;
  category: TravelCategory;
  date: string; // YYYY-MM-DD (for hotels, matches checkInDate)
  time?: string; // HH:mm (24h, local to location timeZone)
  endTime?: string; // Optional HH:mm
  checkInDate?: string; // YYYY-MM-DD (hotel/hostel)
  checkInTime?: string; // HH:mm
  checkOutDate?: string; // YYYY-MM-DD (hotel/hostel)
  checkOutTime?: string; // HH:mm
  location: string; // Place name / short label (Start location for 'travel')
  address?: string;
  phone?: string;
  lat?: number;
  lng?: number;
  timeZone?: string; // IANA timezone, e.g. 'Asia/Tokyo'
  googleMapsUrl?: string; // Saved Google Maps link (short or full) from Extract
  // Optional arrival / end leg for category === 'travel'
  endDate?: string; // YYYY-MM-DD (defaults to `date` when unset)
  endLocation?: string;
  endAddress?: string;
  endPhone?: string;
  endLat?: number;
  endLng?: number;
  endTimeZone?: string;
  endGoogleMapsUrl?: string;
  notes?: string;
  linkedExpenseIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TravelPlan {
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  spots: TravelSpot[];
}

export interface TripData {
  version: 1;
  tripName: string;
  defaultCurrency: string;
  participants: Participant[];
  expenses: Expense[];
  paymentRoutes?: PaymentRoute[];
  travelPlan?: TravelPlan;
  updatedAt: string;
}

export interface EncryptedPayload {
  salt: string;
  iv: string;
  ciphertext: string;
  iterations?: number;
  travelPlanEnabled?: boolean;
  createdAt?: string;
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
