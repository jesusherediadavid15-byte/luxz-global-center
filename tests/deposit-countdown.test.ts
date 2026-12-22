import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDepositCountdown, formatRemainingTime } from '../public/deposit-countdown.ts';

describe('deposit code countdown helper', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats remaining MM:SS and avoids negative time on expiry', () => {
    expect(formatRemainingTime(185_000, 0)).toEqual({
      text: 'Tiempo restante: 03:05',
      expired: false,
      remainingMs: 185_000
    });
    expect(formatRemainingTime(10_000, 15_000)).toEqual({
      text: 'Código vencido',
      expired: true,
      remainingMs: 0
    });
    expect(formatRemainingTime(NaN, 0).expired).toBe(true);
  });

  it('ticks immediately, counts down, and stops upon expiration', async () => {
    vi.useFakeTimers();
    const startMs = Date.parse('2026-12-21T20:00:00Z');
    vi.setSystemTime(startMs);

    const onTick = vi.fn();
    const onExpire = vi.fn();
    const countdown = createDepositCountdown({ intervalMs: 1000, onTick, onExpire });

    countdown.start(startMs + 2_000);
    expect(onTick).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'Tiempo restante: 00:02', expired: false })
    );
    expect(countdown.isRunning()).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(onTick).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'Tiempo restante: 00:01', expired: false })
    );

    await vi.advanceTimersByTimeAsync(1000);
    expect(onTick).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'Código vencido', expired: true })
    );
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(countdown.isRunning()).toBe(false);
  });

  it('stops cleanly when cancelled before expiry', async () => {
    vi.useFakeTimers();
    const startMs = Date.parse('2026-12-21T20:00:00Z');
    vi.setSystemTime(startMs);

    const onExpire = vi.fn();
    const countdown = createDepositCountdown({ onTick: vi.fn(), onExpire });
    countdown.start(startMs + 30_000);
    countdown.stop();
    expect(countdown.isRunning()).toBe(false);

    await vi.advanceTimersByTimeAsync(40_000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
