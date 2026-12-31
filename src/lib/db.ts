import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { deriveWriteAuthStep } from './crypto';
import { db } from './firebase';
import type { EncryptedPayload } from '../types';

export const GITHUB_OWNER = 'rorrrrwong';
export const GITHUB_REPO = 'norunmath';
export const PAGES_BASE_URL = 'https://rorrrrwong.github.io/norunmath/';

// In-memory write sequence tracker per tripId for optimistic write-proof chaining
const tripWriteSeqCache = new Map<string, number>();

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

async function trackUsage(kind: 'read' | 'write' | 'create' | 'cfExpand'): Promise<void> {
  const now = new Date().toISOString();
  const payload =
    kind === 'read'
      ? { reads: increment(1), updatedAt: now }
      : kind === 'create'
      ? { writes: increment(1), tripsCreated: increment(1), updatedAt: now }
      : kind === 'cfExpand'
      ? { cfExpands: increment(1), updatedAt: now }
      : { writes: increment(1), updatedAt: now };

  await Promise.allSettled([
    setDoc(doc(db, 'analytics', 'global'), payload, { merge: true }),
    setDoc(doc(db, 'analytics', 'daily', 'days', todayKey()), payload, { merge: true }),
  ]);
}

export function trackCloudflareExpand(): void {
  void trackUsage('cfExpand');
}

export async function fetchEncryptedTrip(tripId: string): Promise<EncryptedPayload | null> {
  const ref = doc(db, 'trips', tripId);
  const snap = await getDocFromServer(ref);
  void trackUsage('read');

  if (!snap.exists()) {
    tripWriteSeqCache.delete(tripId);
    return null;
  }

  const data = snap.data() as Partial<EncryptedPayload> & {
    writeSeq?: number;
    travelPlanEnabled?: boolean;
    createdAt?: string;
  };
  if (!data.salt || !data.iv || !data.ciphertext) {
    throw new Error('Stored trip document is malformed.');
  }

  if (typeof data.writeSeq === 'number') {
    tripWriteSeqCache.set(tripId, data.writeSeq);
  } else {
    tripWriteSeqCache.set(tripId, 0);
  }

  return {
    salt: data.salt,
    iv: data.iv,
    ciphertext: data.ciphertext,
    iterations: typeof data.iterations === 'number' ? data.iterations : undefined,
    travelPlanEnabled: data.travelPlanEnabled === true,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
  };
}

async function writeTripDoc(
  tripId: string,
  payload: EncryptedPayload,
  password: string,
  isNew: boolean,
  nextSeq: number
): Promise<void> {
  const ref = doc(db, 'trips', tripId);
  const now = new Date().toISOString();
  const { writeProof, writeVerifier } = await deriveWriteAuthStep(
    tripId,
    password,
    nextSeq
  );

  const docData: Record<string, string | number> = {
    salt: payload.salt,
    iv: payload.iv,
    ciphertext: payload.ciphertext,
    updatedAt: now,
    writeSeq: nextSeq,
    writeVerifier,
  };
  if (typeof payload.iterations === 'number') {
    docData.iterations = payload.iterations;
  }
  if (isNew) {
    docData.createdAt = now;
  } else {
    docData.writeProof = writeProof;
  }

  await setDoc(ref, docData, { merge: true });
  tripWriteSeqCache.set(tripId, nextSeq);
}

export async function saveEncryptedTrip(
  tripId: string,
  payload: EncryptedPayload,
  password: string,
  isNew = false
): Promise<void> {
  const nextSeq = isNew ? 0 : (tripWriteSeqCache.get(tripId) ?? 0) + 1;

  try {
    await writeTripDoc(tripId, payload, password, isNew, nextSeq);
  } catch (err) {
    // If another collaborator incremented writeSeq before our snapshot arrived, sync seq & retry once
    if (!isNew && err instanceof Error && err.message.includes('permission')) {
      const snap = await getDocFromServer(doc(db, 'trips', tripId));
      if (snap.exists()) {
        const remoteSeq = (snap.data() as { writeSeq?: number }).writeSeq;
        const retrySeq = typeof remoteSeq === 'number' ? remoteSeq + 1 : 1;
        await writeTripDoc(tripId, payload, password, false, retrySeq);
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  void trackUsage(isNew ? 'create' : 'write');
}

export function subscribeToTrip(
  tripId: string,
  onUpdate: (payload: EncryptedPayload) => void,
  onError: (err: Error) => void
): () => void {
  const ref = doc(db, 'trips', tripId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Partial<EncryptedPayload> & {
        writeSeq?: number;
        travelPlanEnabled?: boolean;
        createdAt?: string;
      };
      if (typeof data.writeSeq === 'number') {
        tripWriteSeqCache.set(tripId, data.writeSeq);
      }
      if (data.salt && data.iv && data.ciphertext) {
        onUpdate({
          salt: data.salt,
          iv: data.iv,
          ciphertext: data.ciphertext,
          iterations: typeof data.iterations === 'number' ? data.iterations : undefined,
          travelPlanEnabled: data.travelPlanEnabled === true,
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
        });
      }
    },
    (err) => {
      onError(err);
    }
  );
}

export function buildMagicInviteLink(tripName?: string): string {
  const url = new URL(PAGES_BASE_URL);
  if (tripName && tripName.trim()) {
    url.searchParams.set('trip', tripName.trim());
  }
  return url.toString();
}

export interface DailyStat {
  date: string;
  reads: number;
  writes: number;
  tripsCreated: number;
  cfExpands: number;
}

export interface AdminTripRecord {
  tripId: string;
  createdAt: string | null;
  updatedAt: string | null;
  sizeBytes: number;
  travelPlanEnabled: boolean;
}

export interface FirebaseAdminAnalytics {
  globalReads: number;
  globalWrites: number;
  globalTripsCreated: number;
  globalCfExpands: number;
  today: DailyStat;
  recentDays: DailyStat[];
  storedTripsCount: number;
  estimatedCiphertextBytes: number;
  latestTripUpdatedAt: string | null;
  trips: AdminTripRecord[];
}

export async function fetchFirebaseAdminAnalytics(): Promise<FirebaseAdminAnalytics> {
  const globalSnap = await getDoc(doc(db, 'analytics', 'global'));
  const globalData = globalSnap.exists() ? globalSnap.data() : {};

  // Fetch last 7 days
  const recentDates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    recentDates.push(d.toISOString().slice(0, 10));
  }

  const daySnaps = await Promise.all(
    recentDates.map((date) => getDoc(doc(db, 'analytics', 'daily', 'days', date)))
  );

  const recentDays: DailyStat[] = daySnaps.map((snap, idx) => {
    const data = snap.exists() ? snap.data() : {};
    return {
      date: recentDates[idx],
      reads: Number(data.reads ?? 0),
      writes: Number(data.writes ?? 0),
      tripsCreated: Number(data.tripsCreated ?? 0),
      cfExpands: Number(data.cfExpands ?? 0),
    };
  });

  // List encrypted trips metadata (zero-knowledge: ciphertext is never decrypted)
  const tripsSnap = await getDocs(collection(db, 'trips'));
  let estimatedCiphertextBytes = 0;
  let latestTripUpdatedAt: string | null = null;
  const trips: AdminTripRecord[] = [];

  tripsSnap.forEach((docSnap) => {
    const data = docSnap.data() as {
      salt?: string;
      iv?: string;
      ciphertext?: string;
      createdAt?: string;
      updatedAt?: string;
      travelPlanEnabled?: boolean;
    };
    const sizeBytes =
      (data.salt?.length ?? 0) +
      (data.iv?.length ?? 0) +
      (data.ciphertext?.length ?? 0);
    estimatedCiphertextBytes += sizeBytes;

    const updatedAt = data.updatedAt ?? null;
    const createdAt = data.createdAt ?? null;

    if (updatedAt && (!latestTripUpdatedAt || updatedAt > latestTripUpdatedAt)) {
      latestTripUpdatedAt = updatedAt;
    }

    trips.push({
      tripId: docSnap.id,
      createdAt,
      updatedAt,
      sizeBytes,
      travelPlanEnabled: data.travelPlanEnabled === true,
    });
  });

  return {
    globalReads: Number(globalData.reads ?? 0),
    globalWrites: Number(globalData.writes ?? 0),
    globalTripsCreated: Number(globalData.tripsCreated ?? 0),
    globalCfExpands: Number(globalData.cfExpands ?? 0),
    today: recentDays[0],
    recentDays,
    storedTripsCount: tripsSnap.size,
    estimatedCiphertextBytes,
    latestTripUpdatedAt,
    trips,
  };
}

export async function deleteEncryptedTrip(tripId: string): Promise<void> {
  await deleteDoc(doc(db, 'trips', tripId));
}

export async function setTripTravelPlanEnabled(
  tripId: string,
  enabled: boolean
): Promise<void> {
  await updateDoc(doc(db, 'trips', tripId), {
    travelPlanEnabled: enabled,
  });
}

export interface GitHubRateBucket {
  limit: number;
  remaining: number;
  used: number;
  resetAt: string;
}

export interface GitHubAdminStats {
  authenticated: boolean;
  core: GitHubRateBucket;
  graphql: GitHubRateBucket;
  search: GitHubRateBucket;
  repoSizeKb: number | null;
  recentRuns: {
    id: number;
    name: string;
    status: string;
    conclusion: string | null;
    createdAt: string;
    htmlUrl: string;
  }[];
}

export async function fetchGitHubAdminStats(
  optionalPat?: string
): Promise<GitHubAdminStats> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  const trimmed = optionalPat?.trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }

  const [rateRes, repoRes, runsRes] = await Promise.all([
    fetch('https://api.github.com/rate_limit', { headers, cache: 'no-store' }),
    fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`, {
      headers,
      cache: 'no-store',
    }),
    fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/runs?per_page=5`,
      { headers, cache: 'no-store' }
    ),
  ]);

  if (!rateRes.ok) {
    throw new Error(`GitHub rate_limit request failed (HTTP ${rateRes.status}).`);
  }

  const rateJson = (await rateRes.json()) as {
    resources: {
      core: { limit: number; remaining: number; used: number; reset: number };
      graphql: { limit: number; remaining: number; used: number; reset: number };
      search: { limit: number; remaining: number; used: number; reset: number };
    };
  };

  const toBucket = (b: {
    limit: number;
    remaining: number;
    used: number;
    reset: number;
  }): GitHubRateBucket => ({
    limit: b.limit,
    remaining: b.remaining,
    used: b.used,
    resetAt: new Date(b.reset * 1000).toLocaleTimeString(),
  });

  let repoSizeKb: number | null = null;
  if (repoRes.ok) {
    const repoJson = (await repoRes.json()) as { size?: number };
    repoSizeKb = typeof repoJson.size === 'number' ? repoJson.size : null;
  }

  let recentRuns: GitHubAdminStats['recentRuns'] = [];
  if (runsRes.ok) {
    const runsJson = (await runsRes.json()) as {
      workflow_runs?: {
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        created_at: string;
        html_url: string;
      }[];
    };
    recentRuns = (runsJson.workflow_runs ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      conclusion: r.conclusion,
      createdAt: r.created_at,
      htmlUrl: r.html_url,
    }));
  }

  return {
    authenticated: Boolean(trimmed),
    core: toBucket(rateJson.resources.core),
    graphql: toBucket(rateJson.resources.graphql),
    search: toBucket(rateJson.resources.search),
    repoSizeKb,
    recentRuns,
  };
}
