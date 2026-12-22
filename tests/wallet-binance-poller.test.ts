import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBinancePaymentPoller } from '../public/wallet-binance-poller.ts';

describe('automatic Binance payment poller', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('polls periodically and stops automatically once payment is approved', async () => {
    vi.useFakeTimers();
    const check = vi
      .fn()
      .mockResolvedValueOnce({ approved: false, pending: true, message: 'Pendiente' })
      .mockResolvedValueOnce({ approved: true, pending: false, message: 'Acreditado' });
    const onUpdate = vi.fn();

    const poller = createBinancePaymentPoller({
      intervalMs: 1000,
      maxAttempts: 5,
      check,
      onUpdate
    });

    poller.start('LXZ-A1B2C3D4E5');
    expect(poller.isRunning()).toBe(true);
    expect(poller.getActiveCode()).toBe('LXZ-A1B2C3D4E5');

    await vi.advanceTimersByTimeAsync(1000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(poller.isRunning()).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(check).toHaveBeenCalledTimes(2);
    expect(poller.isRunning()).toBe(false);
    expect(onUpdate).toHaveBeenLastCalledWith('LXZ-A1B2C3D4E5', {
      approved: true,
      pending: false,
      message: 'Acreditado'
    });
  });

  it('stops on permanent error without continuing to poll', async () => {
    vi.useFakeTimers();
    const check = vi.fn().mockResolvedValue({
      approved: false,
      pending: false,
      message: 'Error de configuración'
    });
    const onUpdate = vi.fn();

    const poller = createBinancePaymentPoller({ intervalMs: 1000, check, onUpdate });
    poller.start('LXZ-A1B2C3D4E5');

    await vi.advanceTimersByTimeAsync(1000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(poller.isRunning()).toBe(false);

    await vi.advanceTimersByTimeAsync(3000);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('stops after reaching maxAttempts and supports manual stop', async () => {
    vi.useFakeTimers();
    const check = vi.fn().mockResolvedValue({
      approved: false,
      pending: true,
      message: 'Pendiente'
    });
    const onUpdate = vi.fn();

    const poller = createBinancePaymentPoller({
      intervalMs: 1000,
      maxAttempts: 2,
      check,
      onUpdate
    });
    poller.start('LXZ-A1B2C3D4E5');

    await vi.advanceTimersByTimeAsync(5000);
    expect(check).toHaveBeenCalledTimes(2);
    expect(poller.isRunning()).toBe(false);

    poller.start('LXZ-BBBBBBBBBB');
    expect(poller.isRunning()).toBe(true);
    poller.stop();
    expect(poller.isRunning()).toBe(false);
    expect(poller.getActiveCode()).toBeNull();
  });

  it('prevents overlapping in-flight requests', async () => {
    vi.useFakeTimers();
    let resolveFirst: ((v: { approved: boolean; pending: boolean; message: string }) => void) | null =
      null;
    const check = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );
    const onUpdate = vi.fn();

    const poller = createBinancePaymentPoller({ intervalMs: 500, check, onUpdate });
    poller.start('LXZ-A1B2C3D4E5');

    await vi.advanceTimersByTimeAsync(1500);
    expect(check).toHaveBeenCalledTimes(1);

    resolveFirst?.({ approved: true, pending: false, message: 'OK' });
    await vi.runAllTimersAsync();
    expect(poller.isRunning()).toBe(false);
  });

  it('pauses polling while hidden and triggers an immediate check on resume', async () => {
    vi.useFakeTimers();
    const check = vi
      .fn()
      .mockResolvedValueOnce({ approved: false, pending: true, message: 'Pendiente' })
      .mockResolvedValueOnce({ approved: true, pending: false, message: 'Acreditado' });
    const onUpdate = vi.fn();

    const poller = createBinancePaymentPoller({ intervalMs: 1000, check, onUpdate });
    poller.start('LXZ-A1B2C3D4E5');

    await vi.advanceTimersByTimeAsync(1000);
    expect(check).toHaveBeenCalledTimes(1);

    poller.pause();
    expect(poller.isPaused()).toBe(true);
    expect(poller.isRunning()).toBe(false);

    await vi.advanceTimersByTimeAsync(5000);
    expect(check).toHaveBeenCalledTimes(1);

    poller.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(check).toHaveBeenCalledTimes(2);
    expect(poller.isRunning()).toBe(false);
    expect(poller.isPaused()).toBe(false);
  });
});
