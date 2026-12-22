export type BinancePollResult = {
  approved: boolean;
  pending: boolean;
  message: string;
};

export type BinancePollerOptions = {
  intervalMs?: number;
  maxAttempts?: number;
  check: (code: string) => Promise<BinancePollResult>;
  onUpdate: (code: string, result: BinancePollResult) => void | Promise<void>;
};

export type BinancePoller = {
  start: (code: string) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  isRunning: () => boolean;
  isPaused: () => boolean;
  getActiveCode: () => string | null;
};

export const DEFAULT_POLL_INTERVAL_MS = 12_000;
export const DEFAULT_POLL_MAX_ATTEMPTS = 150;

export function createBinancePaymentPoller(options: BinancePollerOptions): BinancePoller {
  const intervalMs = options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_POLL_MAX_ATTEMPTS;

  let timer: ReturnType<typeof setInterval> | null = null;
  let activeCode: string | null = null;
  let paused = false;
  let attempts = 0;
  let inFlight = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const stop = () => {
    clearTimer();
    activeCode = null;
    paused = false;
    attempts = 0;
    inFlight = false;
  };

  const tick = async () => {
    if (!activeCode || paused || inFlight) return;
    if (attempts >= maxAttempts) {
      stop();
      return;
    }

    const code = activeCode;
    attempts += 1;
    inFlight = true;

    try {
      const result = await options.check(code);
      if (activeCode !== code) return;

      await options.onUpdate(code, result);

      if (result.approved || !result.pending) {
        stop();
      }
    } finally {
      inFlight = false;
    }
  };

  const startTimer = () => {
    clearTimer();
    timer = setInterval(() => {
      void tick();
    }, intervalMs);
  };

  const start = (code: string) => {
    stop();
    if (!code) return;
    activeCode = code;
    startTimer();
  };

  const pause = () => {
    if (!activeCode || paused) return;
    paused = true;
    clearTimer();
  };

  const resume = () => {
    if (!activeCode || !paused) return;
    paused = false;
    void tick();
    if (activeCode && !paused) {
      startTimer();
    }
  };

  return {
    start,
    pause,
    resume,
    stop,
    isRunning: () => timer !== null,
    isPaused: () => paused,
    getActiveCode: () => activeCode
  };
}
