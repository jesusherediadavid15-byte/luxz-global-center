export type NoticeRecord = {
  id?: string | null;
  title: string;
  body?: string | null;
  created_at: string;
  read_at?: string | null;
};

export function countUnreadNotices(notices: readonly NoticeRecord[]): number {
  return notices.reduce((count, notice) => (notice.read_at ? count : count + 1), 0);
}

export function getUnreadNoticeIds(notices: readonly NoticeRecord[]): string[] {
  return notices
    .filter((notice) => !notice.read_at && typeof notice.id === 'string' && notice.id.length > 0)
    .map((notice) => notice.id as string);
}
