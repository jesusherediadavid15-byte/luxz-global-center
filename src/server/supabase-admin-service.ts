export {
  SupabaseAdminError,
  verifySupabaseUserToken,
  type SupabaseAdminConfig,
  type VerifiedSupabaseUser
} from './supabase-http.ts';

export {
  approveBinanceDeposit,
  executeWalletPurchase,
  findDepositByCode,
  type ApprovalRpcRow,
  type DepositRecord,
  type PurchaseOrderItemPayload,
  type PurchaseRpcRow
} from './supabase-wallet-repo.ts';

export {
  fetchAdminMetrics,
  getAdminRole,
  listAdminDeposits,
  listAdminOrders,
  reviewAdminDeposit,
  updateAdminOrderStatus,
  type AdminDepositSummary,
  type AdminOrderSummary,
  type AdminRole
} from './supabase-admin-repo.ts';

export type {
  AdminDepositsMetrics,
  AdminMetrics,
  AdminSalesMetrics,
  AdminUserSummary,
  AdminUsersMetrics
} from './admin-metrics.ts';
