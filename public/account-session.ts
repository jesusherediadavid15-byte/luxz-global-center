export type AccountSessionListener = (userId: string | null) => void;

export type AccountSessionBridge = {
  getAccessToken: () => Promise<string | null>;
  refreshAccountData: () => Promise<void>;
  openAccountModal?: (notice?: string) => void;
};

let bridge: AccountSessionBridge | null = null;
let currentUserId: string | null = null;
const listeners = new Set<AccountSessionListener>();

export function registerAccountSessionBridge(next: AccountSessionBridge): void {
  bridge = next;
}

export async function getAccountAccessToken(): Promise<string | null> {
  if (!bridge) return null;
  return bridge.getAccessToken();
}

export async function refreshAccountData(): Promise<void> {
  if (!bridge) return;
  await bridge.refreshAccountData();
}

export function requestAccountLogin(notice?: string): void {
  bridge?.openAccountModal?.(notice);
}

export function getCurrentAccountUserId(): string | null {
  return currentUserId;
}

export function notifyAccountSessionChange(userId: string | null): void {
  const normalized = userId && userId.trim() ? userId.trim() : null;
  if (normalized === currentUserId) return;
  currentUserId = normalized;
  for (const listener of listeners) {
    listener(currentUserId);
  }
}

export function subscribeAccountSession(listener: AccountSessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetAccountSessionStateForTests(): void {
  bridge = null;
  currentUserId = null;
  listeners.clear();
}
