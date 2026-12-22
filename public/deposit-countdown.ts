export type RemainingTimeState = {
  text: string;
  expired: boolean;
  remainingMs: number;
};

export function formatRemainingTime(
  expiresAtMs: number,
  nowMs: number = Date.now()
): RemainingTimeState {
  if (!Number.isFinite(expiresAtMs)) {
    return { text: '', expired: true, remainingMs: 0 };
  }

  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  if (remainingMs === 0) {
    return { text: 'Código vencido', expired: true, remainingMs: 0 };
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  return {
    text: `Tiempo restante: ${formatted}`,
    expired: false,
    remainingMs
  };
}

export type DepositCountdownOptions = {
  intervalMs?: number;
  now?: () => number;
  onTick: (state: RemainingTimeState) => void;
  onExpire?: () => void;
};

export type DepositCountdown = {
  start: (expiresAt: string | number) => void;
  stop: () => void;
  isRunning: () => boolean;
};

export function createDepositCountdown(options: DepositCountdownOptions): DepositCountdown {
  const intervalMs = options.intervalMs ?? 1000;
  const now = options.now ?? (() => Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;
  let targetMs: number | null = null;

  const stop = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    targetMs = null;
  };

  const evaluate = () => {
    if (targetMs === null) return;
    const state = formatRemainingTime(targetMs, now());
    options.onTick(state);
    if (state.expired) {
      stop();
      options.onExpire?.();
    }
  };

  const start = (expiresAt: string | number) => {
    stop();
    const parsed = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt);
    if (!Number.isFinite(parsed)) {
      options.onTick({ text: '', expired: true, remainingMs: 0 });
      return;
    }
    targetMs = parsed;
    evaluate();
    if (targetMs !== null) {
      timer = setInterval(evaluate, intervalMs);
    }
  };

  return {
    start,
    stop,
    isRunning: () => timer !== null
  };
}
