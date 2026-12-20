export type AccountSessionBridge = {
  getAccessToken: () => Promise<string | null>;
  refreshAccountData: () => Promise<void>;
};

let bridge: AccountSessionBridge | null = null;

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
