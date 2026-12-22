import type { SupabaseClient } from '@supabase/supabase-js';
import { escapeHtml as safe } from './html-escape';
import { countUnreadNotices, getUnreadNoticeIds, type NoticeRecord } from './notices';

type OrderRow = {
  id: string;
  game_name: string;
  product_name: string;
  status: string;
  total_usdt: number | string;
  created_at: string;
};

type GemTransactionRow = {
  amount: number | string;
  reason: string;
  created_at: string;
};

type MissionRow = {
  title: string;
  description?: string | null;
  reward_gems: number | string;
  active: boolean;
};

export type AccountSectionsController = {
  loadOrders: () => Promise<void>;
  loadNotices: () => Promise<void>;
  loadGems: () => Promise<void>;
  loadMissions: () => Promise<void>;
};

export function createAccountSectionsController(deps: {
  getClient: () => SupabaseClient | null;
  hasUser: () => boolean;
}): AccountSectionsController {
  let unreadNoticeIds: string[] = [];

  async function loadOrders(): Promise<void> {
    const client = deps.getClient();
    const el = document.getElementById('ordersList');
    if (!client || !el) return;

    const { data, error } = await client
      .from('orders')
      .select('id,game_name,product_name,status,total_usdt,created_at')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      el.innerHTML = '<p>Los pedidos aparecerán aquí cuando el sistema de compras esté conectado.</p>';
      return;
    }

    const rows = (data ?? []) as OrderRow[];
    el.innerHTML = rows.length
      ? rows
          .map(
            (row) =>
              `<div class="account-row"><b>${safe(row.game_name)} · ${safe(row.product_name)}</b>` +
              `<small>${safe(row.status)} · ${new Date(row.created_at).toLocaleString('es-AR')}</small></div>`
          )
          .join('')
      : '<p>Todavía no tienes pedidos registrados.</p>';
  }

  async function loadNotices(): Promise<void> {
    const client = deps.getClient();
    const el = document.getElementById('noticesList');
    const badge = document.getElementById('noticesBadge');
    const markBtn = document.getElementById('markNoticesReadButton') as HTMLButtonElement | null;
    if (!client || !el || !badge) return;

    const { data, error } = await client
      .from('notifications')
      .select('id,title,body,created_at,read_at')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      unreadNoticeIds = [];
      badge.hidden = true;
      if (markBtn) markBtn.hidden = true;
      el.innerHTML = '<p>Los avisos estarán disponibles cuando se active el sistema.</p>';
      return;
    }

    const notices = (data ?? []) as NoticeRecord[];
    const unread = countUnreadNotices(notices);
    unreadNoticeIds = getUnreadNoticeIds(notices);
    badge.textContent = String(unread);
    badge.hidden = unread === 0;
    if (markBtn) markBtn.hidden = unreadNoticeIds.length === 0;

    el.innerHTML = notices.length
      ? notices
          .map(
            (notice) =>
              `<div class="account-row${notice.read_at ? '' : ' unread'}">` +
              `<b>${safe(notice.title)}</b>` +
              `<small>${safe(notice.body ?? '')} · ${new Date(notice.created_at).toLocaleString('es-AR')}</small>` +
              `</div>`
          )
          .join('')
      : '<p>No tienes avisos nuevos.</p>';
  }

  async function loadGems(): Promise<void> {
    const client = deps.getClient();
    const balanceEl = document.getElementById('gemBalance');
    const historyEl = document.getElementById('gemsHistory');
    if (!client || !balanceEl || !historyEl) return;

    const { data, error } = await client
      .from('gem_transactions')
      .select('amount,reason,created_at')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      balanceEl.textContent = '0';
      historyEl.innerHTML =
        '<p>El historial estará disponible al activar las tablas de Supabase.</p>';
      return;
    }

    const rows = (data ?? []) as GemTransactionRow[];
    const balance = rows.reduce((total, row) => total + Number(row.amount), 0);
    balanceEl.textContent = `${balance.toLocaleString('es-AR')} 💎`;
    historyEl.innerHTML = rows.length
      ? rows
          .map((row) => {
            const amount = Number(row.amount);
            return (
              `<div class="account-row"><b>${amount > 0 ? '+' : ''}${amount} gemas</b>` +
              `<small>${safe(row.reason)} · ${new Date(row.created_at).toLocaleString('es-AR')}</small></div>`
            );
          })
          .join('')
      : '<p>Sin movimientos todavía.</p>';
  }

  async function loadMissions(): Promise<void> {
    const client = deps.getClient();
    const el = document.getElementById('missionsList');
    if (!client || !el) return;

    const { data, error } = await client
      .from('gem_missions')
      .select('title,description,reward_gems,active')
      .eq('active', true)
      .order('sort_order');

    if (error) {
      el.innerHTML = '<p>Las misiones aparecerán aquí cuando se configure la base de datos.</p>';
      return;
    }

    const rows = (data ?? []) as MissionRow[];
    el.innerHTML = rows.length
      ? rows
          .map(
            (row) =>
              `<div class="account-row"><b>${safe(row.title)} · ${Number(row.reward_gems)} gemas</b>` +
              `<small>${safe(row.description ?? '')}</small></div>`
          )
          .join('')
      : '<p>Próximamente anunciaremos las misiones.</p>';
  }

  document.getElementById('markNoticesReadButton')?.addEventListener('click', async (event) => {
    const client = deps.getClient();
    if (!client || !deps.hasUser() || !unreadNoticeIds.length) return;
    const button = event.currentTarget as HTMLButtonElement;
    const original = button.textContent ?? 'Marcar leídos';
    button.disabled = true;
    button.textContent = 'Marcando…';
    try {
      await client
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .in('id', unreadNoticeIds);
      await loadNotices();
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });

  return { loadOrders, loadNotices, loadGems, loadMissions };
}
