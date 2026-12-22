import { describe, expect, it } from 'vitest';
import { escapeHtml } from '../public/html-escape.ts';
import { countUnreadNotices, getUnreadNoticeIds, type NoticeRecord } from '../public/notices.ts';

describe('notices and shared HTML escaping helpers', () => {
  it('escapes HTML special characters safely', () => {
    expect(escapeHtml(`<script>alert("x" & 'y')</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
    );
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });

  it('counts unread notices and collects only valid unread IDs', () => {
    const notices: NoticeRecord[] = [
      { id: 'n1', title: 'Pago recibido', created_at: '2026-12-21T10:00:00Z', read_at: null },
      {
        id: 'n2',
        title: 'Compra confirmada',
        created_at: '2026-12-21T11:00:00Z',
        read_at: '2026-12-21T11:05:00Z'
      },
      { id: undefined, title: 'Sin id', created_at: '2026-12-21T12:00:00Z', read_at: null },
      { id: 'n3', title: 'Otro aviso', created_at: '2026-12-21T13:00:00Z' }
    ];

    expect(countUnreadNotices(notices)).toBe(3);
    expect(getUnreadNoticeIds(notices)).toEqual(['n1', 'n3']);
  });
});
