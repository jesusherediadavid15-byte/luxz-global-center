export type AdminSalesMetrics = {
  totalOrders: number;
  pendingOrders: number;
  verifiedOrders: number;
  processingOrders: number;
  completedOrders: number;
  refundedOrders: number;
  canceledOrders: number;
  verifiedSalesUsdt: number;
  completedSalesUsdt: number;
  refundedUsdt: number;
};

export type AdminDepositsMetrics = {
  totalDeposits: number;
  pendingCount: number;
  pendingUsdt: number;
  approvedCount: number;
  approvedUsdt: number;
  rejectedCount: number;
};

export type AdminUserSummary = {
  id: string;
  username: string | null;
  balanceUsdt: number;
  ordersCount: number;
  spentUsdt: number;
  createdAt: string | null;
};

export type AdminUsersMetrics = {
  total: number;
  positiveBalanceCount: number;
  totalBalanceUsdt: number;
  rows: AdminUserSummary[];
};

export type AdminMetrics = {
  sales: AdminSalesMetrics;
  deposits: AdminDepositsMetrics;
  users: AdminUsersMetrics;
};

export type ProfileMetricRow = {
  id: string;
  username?: string | null;
  created_at?: string | null;
};

export type WalletTxMetricRow = {
  user_id: string;
  amount_usdt: number | string;
  created_at?: string | null;
};

export type DepositMetricRow = {
  status: string;
  amount_usdt: number | string;
};

export type OrderMetricRow = {
  user_id: string;
  status: string;
  total_usdt: number | string;
  created_at?: string | null;
};

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function toNum(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

const PAID_ORDER_STATUSES = new Set(['pago_verificado', 'en_proceso', 'completado']);

export function computeAdminMetricsFromRows(input: {
  profiles: readonly ProfileMetricRow[];
  transactions: readonly WalletTxMetricRow[];
  deposits: readonly DepositMetricRow[];
  orders: readonly OrderMetricRow[];
  maxUsers?: number;
}): AdminMetrics {
  const maxUsers = input.maxUsers ?? 30;

  const sales: AdminSalesMetrics = {
    totalOrders: input.orders.length,
    pendingOrders: 0,
    verifiedOrders: 0,
    processingOrders: 0,
    completedOrders: 0,
    refundedOrders: 0,
    canceledOrders: 0,
    verifiedSalesUsdt: 0,
    completedSalesUsdt: 0,
    refundedUsdt: 0
  };

  const userMap = new Map<
    string,
    { username: string | null; balance: number; ordersCount: number; spent: number; createdAt: string | null }
  >();

  const ensureUser = (id: string, createdAt?: string | null) => {
    let existing = userMap.get(id);
    if (!existing) {
      existing = {
        username: null,
        balance: 0,
        ordersCount: 0,
        spent: 0,
        createdAt: createdAt ?? null
      };
      userMap.set(id, existing);
    }
    return existing;
  };

  for (const profile of input.profiles) {
    if (!profile.id) continue;
    const entry = ensureUser(profile.id, profile.created_at ?? null);
    if (typeof profile.username === 'string' && profile.username.trim()) {
      entry.username = profile.username.trim();
    }
    if (profile.created_at) entry.createdAt = profile.created_at;
  }

  for (const tx of input.transactions) {
    if (!tx.user_id) continue;
    const entry = ensureUser(tx.user_id, tx.created_at ?? null);
    entry.balance += toNum(tx.amount_usdt);
  }

  for (const order of input.orders) {
    const amount = toNum(order.total_usdt);
    switch (order.status) {
      case 'pendiente':
        sales.pendingOrders += 1;
        break;
      case 'pago_verificado':
        sales.verifiedOrders += 1;
        break;
      case 'en_proceso':
        sales.processingOrders += 1;
        break;
      case 'completado':
        sales.completedOrders += 1;
        sales.completedSalesUsdt += amount;
        break;
      case 'reembolsado':
        sales.refundedOrders += 1;
        sales.refundedUsdt += amount;
        break;
      case 'cancelado':
        sales.canceledOrders += 1;
        break;
    }

    if (PAID_ORDER_STATUSES.has(order.status)) {
      sales.verifiedSalesUsdt += amount;
    }

    if (order.user_id) {
      const entry = ensureUser(order.user_id, order.created_at ?? null);
      if (PAID_ORDER_STATUSES.has(order.status)) {
        entry.ordersCount += 1;
        entry.spent += amount;
      }
    }
  }

  sales.verifiedSalesUsdt = round2(sales.verifiedSalesUsdt);
  sales.completedSalesUsdt = round2(sales.completedSalesUsdt);
  sales.refundedUsdt = round2(sales.refundedUsdt);

  const deposits: AdminDepositsMetrics = {
    totalDeposits: input.deposits.length,
    pendingCount: 0,
    pendingUsdt: 0,
    approvedCount: 0,
    approvedUsdt: 0,
    rejectedCount: 0
  };

  for (const deposit of input.deposits) {
    const amount = toNum(deposit.amount_usdt);
    if (deposit.status === 'pendiente') {
      deposits.pendingCount += 1;
      deposits.pendingUsdt += amount;
    } else if (deposit.status === 'aprobado') {
      deposits.approvedCount += 1;
      deposits.approvedUsdt += amount;
    } else if (deposit.status === 'rechazado') {
      deposits.rejectedCount += 1;
    }
  }
  deposits.pendingUsdt = round2(deposits.pendingUsdt);
  deposits.approvedUsdt = round2(deposits.approvedUsdt);

  let totalBalanceUsdt = 0;
  let positiveBalanceCount = 0;
  const rows: AdminUserSummary[] = [];

  for (const [id, entry] of userMap.entries()) {
    const balanceUsdt = round2(entry.balance);
    totalBalanceUsdt += balanceUsdt;
    if (balanceUsdt > 0) positiveBalanceCount += 1;
    rows.push({
      id,
      username: entry.username,
      balanceUsdt,
      ordersCount: entry.ordersCount,
      spentUsdt: round2(entry.spent),
      createdAt: entry.createdAt
    });
  }

  rows.sort((a, b) => b.balanceUsdt - a.balanceUsdt || b.spentUsdt - a.spentUsdt);

  return {
    sales,
    deposits,
    users: {
      total: userMap.size,
      positiveBalanceCount,
      totalBalanceUsdt: round2(totalBalanceUsdt),
      rows: rows.slice(0, maxUsers)
    }
  };
}

export function normalizeAdminMetrics(raw: unknown): AdminMetrics | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const s = record.sales as Record<string, unknown> | undefined;
  const d = record.deposits as Record<string, unknown> | undefined;
  const u = record.users as Record<string, unknown> | undefined;
  if (!s || !d || !u) return null;

  const rawRows = Array.isArray(u.rows) ? u.rows : [];
  const rows: AdminUserSummary[] = rawRows
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      id: typeof entry.id === 'string' ? entry.id : '',
      username: typeof entry.username === 'string' ? entry.username : null,
      balanceUsdt: round2(toNum(entry.balanceUsdt)),
      ordersCount: Math.max(0, Math.floor(toNum(entry.ordersCount))),
      spentUsdt: round2(toNum(entry.spentUsdt)),
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : null
    }))
    .filter((row) => row.id.length > 0);

  return {
    sales: {
      totalOrders: Math.max(0, Math.floor(toNum(s.totalOrders))),
      pendingOrders: Math.max(0, Math.floor(toNum(s.pendingOrders))),
      verifiedOrders: Math.max(0, Math.floor(toNum(s.verifiedOrders))),
      processingOrders: Math.max(0, Math.floor(toNum(s.processingOrders))),
      completedOrders: Math.max(0, Math.floor(toNum(s.completedOrders))),
      refundedOrders: Math.max(0, Math.floor(toNum(s.refundedOrders))),
      canceledOrders: Math.max(0, Math.floor(toNum(s.canceledOrders))),
      verifiedSalesUsdt: round2(toNum(s.verifiedSalesUsdt)),
      completedSalesUsdt: round2(toNum(s.completedSalesUsdt)),
      refundedUsdt: round2(toNum(s.refundedUsdt))
    },
    deposits: {
      totalDeposits: Math.max(0, Math.floor(toNum(d.totalDeposits))),
      pendingCount: Math.max(0, Math.floor(toNum(d.pendingCount))),
      pendingUsdt: round2(toNum(d.pendingUsdt)),
      approvedCount: Math.max(0, Math.floor(toNum(d.approvedCount))),
      approvedUsdt: round2(toNum(d.approvedUsdt)),
      rejectedCount: Math.max(0, Math.floor(toNum(d.rejectedCount)))
    },
    users: {
      total: Math.max(0, Math.floor(toNum(u.total))),
      positiveBalanceCount: Math.max(0, Math.floor(toNum(u.positiveBalanceCount))),
      totalBalanceUsdt: round2(toNum(u.totalBalanceUsdt)),
      rows
    }
  };
}
