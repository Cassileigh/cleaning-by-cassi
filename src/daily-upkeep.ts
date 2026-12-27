import type { Database } from './account/store';

/** Clears quote requests past their 60 days. Loaded only when the schedule runs. */
export async function dailyUpkeep(env: unknown) {
  const { clearOldQuoteRequests } = await import('./account/quote-requests');
  await clearOldQuoteRequests((env as { ACCOUNTS: Database }).ACCOUNTS);
}
