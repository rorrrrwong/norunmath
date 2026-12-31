import React, { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, authReady } from '../lib/firebase';
import {
  deleteEncryptedTrip,
  fetchFirebaseAdminAnalytics,
  fetchGitHubAdminStats,
  setTripTravelPlanEnabled,
  type FirebaseAdminAnalytics,
  type GitHubAdminStats,
} from '../lib/db';

const SPARK_DAILY_READ_LIMIT = 50_000;
const SPARK_DAILY_WRITE_LIMIT = 20_000;
const SPARK_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GiB
const CLOUDFLARE_DAILY_LIMIT = 100_000;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pct(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(100, Number(((value / max) * 100).toFixed(2)));
}

export const AdminPortal: React.FC = () => {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [fbStats, setFbStats] = useState<FirebaseAdminAnalytics | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);

  const [ghPat, setGhPat] = useState('');
  const [ghStats, setGhStats] = useState<GitHubAdminStats | null>(null);
  const [ghError, setGhError] = useState<string | null>(null);

  const [loadingStats, setLoadingStats] = useState(false);
  const [tripSortBy, setTripSortBy] = useState<'updatedAt' | 'createdAt'>('updatedAt');
  const [deletingTripId, setDeletingTripId] = useState<string | null>(null);
  const [togglingTripId, setTogglingTripId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsub();
  }, []);

  const loadAnalytics = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingStats(true);
    setFbError(null);
    setGhError(null);

    const [fbResult, ghResult] = await Promise.allSettled([
      fetchFirebaseAdminAnalytics(),
      fetchGitHubAdminStats(ghPat),
    ]);

    if (fbResult.status === 'fulfilled') {
      setFbStats(fbResult.value);
    } else {
      setFbError(
        fbResult.reason instanceof Error
          ? fbResult.reason.message
          : 'Failed to load Firebase analytics (check Firestore rules).'
      );
    }

    if (ghResult.status === 'fulfilled') {
      setGhStats(ghResult.value);
    } else {
      setGhError(
        ghResult.reason instanceof Error
          ? ghResult.reason.message
          : 'Failed to load GitHub API stats.'
      );
    }

    setLoadingStats(false);
  }, [ghPat]);

  useEffect(() => {
    if (user) {
      void loadAnalytics();
    }
  }, [user, loadAnalytics]);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      await authReady;
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setPassword('');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Invalid admin credentials.'
      );
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
    setFbStats(null);
    setGhStats(null);
  }

  async function handleDeleteTrip(tripId: string) {
    const confirmed = window.confirm(
      `Permanently delete encrypted trip ${tripId.slice(0, 12)}...? This cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingTripId(tripId);
    setFbError(null);
    try {
      await deleteEncryptedTrip(tripId);
      await loadAnalytics();
    } catch (err) {
      setFbError(
        err instanceof Error
          ? err.message
          : 'Failed to delete trip (ensure updated firestore.rules are published).'
      );
    } finally {
      setDeletingTripId(null);
    }
  }

  async function handleToggleTravelPlan(tripId: string, nextEnabled: boolean) {
    setTogglingTripId(tripId);
    setFbError(null);
    try {
      await setTripTravelPlanEnabled(tripId, nextEnabled);
      setFbStats((prev) =>
        prev
          ? {
              ...prev,
              trips: prev.trips.map((t) =>
                t.tripId === tripId ? { ...t, travelPlanEnabled: nextEnabled } : t
              ),
            }
          : prev
      );
    } catch (err) {
      setFbError(
        err instanceof Error
          ? err.message
          : 'Failed to update Travel Plan toggle (ensure updated firestore.rules are published).'
      );
    } finally {
      setTogglingTripId(null);
    }
  }

  if (!user) {
    return (
      <div className="access-wrapper">
        <main className="card access-card">
          <div className="brand-header">
            <h1 className="brand-title">NoRunMath Admin</h1>
            <p className="brand-subtitle">
              Restricted usage analytics portal. Sign in with your Firebase Admin account.
            </p>
          </div>

          <form onSubmit={handleSignIn} className="stack" style={{ gap: '14px' }}>
            <div className="field">
              <label className="field-label" htmlFor="admin-email">
                Admin Email
              </label>
              <input
                id="admin-email"
                className="input"
                type="email"
                placeholder="admin@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="admin-password">
                Password
              </label>
              <input
                id="admin-password"
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {authError && (
              <div className="banner banner-error" role="alert">
                <span>{authError}</span>
              </div>
            )}

            <button
              id="btn-admin-login"
              type="submit"
              className="btn btn-primary btn-full"
              disabled={signingIn}
            >
              {signingIn ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="app-container">
      <header className="card trip-header">
        <div className="trip-title-block">
          <div className="trip-title-row">
            <h1 className="trip-title">NoRunMath Admin</h1>
            <span className="sync-badge sync-saved">
              <span className="dot" />
              {user.email}
            </span>
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Firebase Spark Quota &amp; GitHub API Usage Monitor · UID:{' '}
            <span className="mono">{user.uid}</span>
          </div>
        </div>

        <div className="trip-actions">
          <button
            id="btn-admin-refresh"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadAnalytics()}
            disabled={loadingStats}
          >
            {loadingStats ? 'Refreshing...' : 'Refresh Analytics'}
          </button>
          <button
            id="btn-admin-signout"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void handleSignOut()}
          >
            Sign Out
          </button>
        </div>
      </header>

      <div className="workspace-grid">
        {/* Firebase Usage Panel */}
        <div className="stack">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Firebase Firestore Usage (Spark Free Tier)</h2>
            </div>

            {fbError && (
              <div className="banner banner-error" style={{ marginBottom: '14px' }}>
                <span>{fbError}</span>
              </div>
            )}

            {fbStats && (
              <>
                <div className="stat-strip">
                  <div className="stat-box">
                    <div className="stat-label">Encrypted Trips</div>
                    <div className="stat-value mono">{fbStats.storedTripsCount}</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">Ciphertext Storage</div>
                    <div className="stat-value mono">
                      {formatBytes(fbStats.estimatedCiphertextBytes)}
                    </div>
                  </div>
                </div>

                <div className="stack" style={{ gap: '12px', marginBottom: '18px' }}>
                  <div>
                    <div className="quota-row">
                      <span>Today&apos;s Reads</span>
                      <span className="mono">
                        {fbStats.today.reads.toLocaleString()} /{' '}
                        {SPARK_DAILY_READ_LIMIT.toLocaleString()} (
                        {pct(fbStats.today.reads, SPARK_DAILY_READ_LIMIT)}%)
                      </span>
                    </div>
                    <div className="quota-track">
                      <div
                        className="quota-fill"
                        style={{
                          width: `${pct(fbStats.today.reads, SPARK_DAILY_READ_LIMIT)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="quota-row">
                      <span>Today&apos;s Writes</span>
                      <span className="mono">
                        {fbStats.today.writes.toLocaleString()} /{' '}
                        {SPARK_DAILY_WRITE_LIMIT.toLocaleString()} (
                        {pct(fbStats.today.writes, SPARK_DAILY_WRITE_LIMIT)}%)
                      </span>
                    </div>
                    <div className="quota-track">
                      <div
                        className="quota-fill"
                        style={{
                          width: `${pct(fbStats.today.writes, SPARK_DAILY_WRITE_LIMIT)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="quota-row">
                      <span>Storage vs 1 GiB Spark Limit</span>
                      <span className="mono">
                        {formatBytes(fbStats.estimatedCiphertextBytes)} / 1 GiB
                      </span>
                    </div>
                    <div className="quota-track">
                      <div
                        className="quota-fill"
                        style={{
                          width: `${pct(
                            fbStats.estimatedCiphertextBytes,
                            SPARK_STORAGE_LIMIT_BYTES
                          )}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="quota-row">
                      <span>Today&apos;s Cloudflare Worker Expands</span>
                      <span className="mono">
                        {fbStats.today.cfExpands.toLocaleString()} /{' '}
                        {CLOUDFLARE_DAILY_LIMIT.toLocaleString()} (
                        {pct(fbStats.today.cfExpands, CLOUDFLARE_DAILY_LIMIT)}%)
                      </span>
                    </div>
                    <div className="quota-track">
                      <div
                        className="quota-fill"
                        style={{
                          width: `${pct(fbStats.today.cfExpands, CLOUDFLARE_DAILY_LIMIT)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table className="balance-table">
                    <thead>
                      <tr>
                        <th>Date (UTC)</th>
                        <th className="num">Reads</th>
                        <th className="num">Writes</th>
                        <th className="num">New Trips</th>
                        <th className="num">CF Expands</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fbStats.recentDays.map((d) => (
                        <tr key={d.date}>
                          <td className="mono">{d.date}</td>
                          <td className="num mono">{d.reads}</td>
                          <td className="num mono">{d.writes}</td>
                          <td className="num mono">{d.tripsCreated}</td>
                          <td className="num mono">{d.cfExpands}</td>
                        </tr>
                      ))}
                      <tr>
                        <td style={{ fontWeight: 700 }}>All-Time Total</td>
                        <td className="num mono" style={{ fontWeight: 700 }}>
                          {fbStats.globalReads}
                        </td>
                        <td className="num mono" style={{ fontWeight: 700 }}>
                          {fbStats.globalWrites}
                        </td>
                        <td className="num mono" style={{ fontWeight: 700 }}>
                          {fbStats.globalTripsCreated}
                        </td>
                        <td className="num mono" style={{ fontWeight: 700 }}>
                          {fbStats.globalCfExpands}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">
                Encrypted Trips ({fbStats?.trips.length ?? 0})
              </h2>
              <div className="segmented">
                <button
                  type="button"
                  className={`segmented-btn ${tripSortBy === 'updatedAt' ? 'active' : ''}`}
                  onClick={() => setTripSortBy('updatedAt')}
                >
                  Last Updated
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${tripSortBy === 'createdAt' ? 'active' : ''}`}
                  onClick={() => setTripSortBy('createdAt')}
                >
                  Created Time
                </button>
              </div>
            </div>

            {!fbStats || fbStats.trips.length === 0 ? (
              <div className="empty-state">No encrypted trips stored yet.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="balance-table">
                  <thead>
                    <tr>
                      <th>Trip ID (SHA-256)</th>
                      <th>Created</th>
                      <th>Last Updated</th>
                      <th>Travel Plan</th>
                      <th className="num">Size</th>
                      <th className="num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...fbStats.trips]
                      .sort((a, b) => {
                        const va = (tripSortBy === 'createdAt' ? a.createdAt : a.updatedAt) ?? '';
                        const vb = (tripSortBy === 'createdAt' ? b.createdAt : b.updatedAt) ?? '';
                        return vb.localeCompare(va);
                      })
                      .map((t) => (
                        <tr key={t.tripId}>
                          <td className="mono" title={t.tripId}>
                            {t.tripId.slice(0, 12)}…
                          </td>
                          <td style={{ fontSize: '0.8rem' }}>
                            {t.createdAt ? new Date(t.createdAt).toLocaleString() : '—'}
                          </td>
                          <td style={{ fontSize: '0.8rem' }}>
                            {t.updatedAt ? new Date(t.updatedAt).toLocaleString() : '—'}
                          </td>
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={t.travelPlanEnabled}
                              aria-label={`Toggle Travel Plan for ${t.tripId.slice(0, 12)}`}
                              className={`toggle-switch ${t.travelPlanEnabled ? 'is-on' : ''}`}
                              disabled={togglingTripId === t.tripId}
                              onClick={() =>
                                void handleToggleTravelPlan(t.tripId, !t.travelPlanEnabled)
                              }
                            >
                              <span className="toggle-knob" />
                              <span className="toggle-text">
                                {togglingTripId === t.tripId
                                  ? '...'
                                  : t.travelPlanEnabled
                                  ? 'On'
                                  : 'Off'}
                              </span>
                            </button>
                          </td>
                          <td className="num mono">{formatBytes(t.sizeBytes)}</td>
                          <td className="num">
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-sm"
                              disabled={deletingTripId === t.tripId}
                              onClick={() => void handleDeleteTrip(t.tripId)}
                            >
                              {deletingTripId === t.tripId ? 'Deleting...' : 'Delete'}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* GitHub API Usage Panel */}
        <div className="stack">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">GitHub API &amp; Pages Deploy</h2>
            </div>

            <div className="field" style={{ marginBottom: '14px' }}>
              <label className="field-label" htmlFor="admin-gh-pat">
                Optional GitHub PAT (to view 5,000/hr authenticated quota)
              </label>
              <div className="inline-add">
                <input
                  id="admin-gh-pat"
                  className="input input-sm mono"
                  type="password"
                  placeholder="Unauthenticated (60/hr) if blank"
                  value={ghPat}
                  onChange={(e) => setGhPat(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void loadAnalytics()}
                >
                  Check
                </button>
              </div>
            </div>

            {ghError && (
              <div className="banner banner-error" style={{ marginBottom: '12px' }}>
                <span>{ghError}</span>
              </div>
            )}

            {ghStats && (
              <>
                <div className="stat-strip">
                  <div className="stat-box">
                    <div className="stat-label">Core API Remaining</div>
                    <div className="stat-value mono">
                      {ghStats.core.remaining} / {ghStats.core.limit}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Resets at {ghStats.core.resetAt}
                    </div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">Repo Size</div>
                    <div className="stat-value mono">
                      {ghStats.repoSizeKb !== null ? `${ghStats.repoSizeKb} KB` : '—'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {ghStats.authenticated ? 'Authenticated' : 'Public unauth'}
                    </div>
                  </div>
                </div>

                <h3
                  style={{
                    margin: '12px 0 8px',
                    fontSize: '0.84rem',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  Recent Actions Runs
                </h3>

                <div className="settlement-list">
                  {ghStats.recentRuns.map((r) => (
                    <a
                      key={r.id}
                      href={r.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="settlement-row"
                      style={{ textDecoration: 'none', color: 'inherit' }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{r.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {new Date(r.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <span
                        className={`badge ${
                          r.conclusion === 'success'
                            ? 'val-pos'
                            : r.conclusion === 'failure'
                            ? 'val-neg'
                            : ''
                        }`}
                      >
                        {r.conclusion ?? r.status}
                      </span>
                    </a>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
