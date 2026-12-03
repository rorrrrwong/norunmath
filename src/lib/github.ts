import type { EncryptedPayload } from '../types';

export const GITHUB_OWNER = 'rorrrrwong';
export const GITHUB_REPO = 'norunmath';
export const GITHUB_BRANCH = 'main';
export const UPDATE_WORKFLOW_FILE = 'update-trip.yml';
export const PAGES_BASE_URL = 'https://rorrrrwong.github.io/norunmath/';

function decodeBase64Utf8(base64: string): string {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function buildAuthHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'Cache-Control': 'no-cache',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function fetchEncryptedTrip(
  tripId: string,
  token?: string
): Promise<EncryptedPayload | null> {
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/trips/${encodeURIComponent(
    tripId
  )}.json?ref=${GITHUB_BRANCH}&t=${Date.now()}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(token),
    cache: 'no-store',
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if (response.status === 401 || response.status === 403) {
      throw new Error('GitHub authentication failed. Check your Personal Access Token permissions.');
    }
    throw new Error(`Failed to fetch trip from GitHub (HTTP ${response.status}): ${errText}`);
  }

  const data = (await response.json()) as { content?: string; encoding?: string };
  if (!data.content) {
    throw new Error('GitHub returned an empty file for this trip.');
  }

  const decoded = decodeBase64Utf8(data.content);
  return JSON.parse(decoded) as EncryptedPayload;
}

export async function dispatchTripUpdate(
  tripId: string,
  encryptedPayload: EncryptedPayload,
  token: string
): Promise<void> {
  if (!token.trim()) {
    throw new Error('A GitHub Personal Access Token is required to save changes.');
  }

  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/workflows/${UPDATE_WORKFLOW_FILE}/dispatches`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      ...buildAuthHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: GITHUB_BRANCH,
      inputs: {
        trip_id: tripId,
        encrypted_payload: JSON.stringify(encryptedPayload),
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'GitHub token lacks permission to dispatch Actions workflows (needs Actions: Read & Write).'
      );
    }
    throw new Error(`Failed to dispatch save workflow (HTTP ${response.status}): ${errText}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollUntilCommitted(
  tripId: string,
  expectedCiphertext: string,
  token: string,
  options?: {
    intervalMs?: number;
    timeoutMs?: number;
    shouldAbort?: () => boolean;
  }
): Promise<boolean> {
  const intervalMs = options?.intervalMs ?? 3000;
  const timeoutMs = options?.timeoutMs ?? 45000;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    await sleep(intervalMs);
    if (options?.shouldAbort?.()) {
      return false;
    }

    try {
      const remote = await fetchEncryptedTrip(tripId, token);
      if (remote && remote.ciphertext === expectedCiphertext) {
        return true;
      }
    } catch {
      // Transient fetch errors during polling are retried until timeout
    }
  }

  return false;
}

export function buildMagicInviteLink(token: string, tripName?: string): string {
  const url = new URL(PAGES_BASE_URL);
  if (tripName && tripName.trim()) {
    url.searchParams.set('trip', tripName.trim());
  }
  if (token && token.trim()) {
    url.hash = `token=${encodeURIComponent(token.trim())}`;
  }
  return url.toString();
}
