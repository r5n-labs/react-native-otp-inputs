import type { OtpController, OtpControllerOptions, OtpSnapshot } from '@r5n/otp-core';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';

/** Controllers destroyed by an effect cleanup. */
const destroyed = new WeakSet<OtpController>();

/** Whether an effect cleanup destroyed `controller` (it is about to be replaced). */
export const isDestroyed = (controller: OtpController): boolean => destroyed.has(controller);

/** Creates a controller; `seed` is the last snapshot of a destroyed one being replaced. */
export type CreateController = (seed?: OtpSnapshot) => OtpController;

interface ControllerBinding {
  controller: OtpController;
  snapshot: OtpSnapshot;
}

/**
 * Owns the core controller of one mounted input (`rn-platform.md` Q5).
 *
 * - Created in the state initialiser: pure, no subscriptions, so double rendering is harmless.
 * - Destroyed on unmount. When React runs the effects of a component that is still mounted again
 *   (StrictMode in development, an `<Activity>` becoming visible), the destroyed controller is
 *   replaced by a new one seeded with its last value, so the input never stays dead. Focus is not
 *   carried over: the caller reads it from the native input (C:S3-1).
 * - Props are reconciled after every render with `update()` from a layout effect, never during
 *   render (core B6). Running it after every render reverts an optimistic edit that a controlled
 *   parent did not accept, and confirms a complete one it did: `update()` calls no `onChange`, and
 *   calls `onComplete` only for that confirmation (C:S3-4).
 * - Read through `useSyncExternalStore`; the snapshot is stable until something changes.
 *
 * `create` must be stable (it should read the latest props from a ref).
 */
export const useOtpController = (
  create: CreateController,
  reconcile: Partial<OtpControllerOptions>,
): ControllerBinding => {
  const [controller, setController] = useState<OtpController>(() => create());
  useEffect(() => {
    if (isDestroyed(controller)) {
      setController(create(controller.getSnapshot()));
      return;
    }
    return () => {
      destroyed.add(controller);
      controller.destroy();
    };
  }, [controller, create]);
  useLayoutEffect(() => {
    controller.update(reconcile);
  });
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  return { controller, snapshot };
};
