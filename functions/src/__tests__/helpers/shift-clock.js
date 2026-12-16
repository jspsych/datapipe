// Moves the clock to `now` without faking timers, and returns a restore
// function. Both `Date.now()` and `new Date()` move together: Firestore's
// client computes a call's deadline with one and checks it with the other, so
// spying on `Date.now` alone makes every call look already expired and the
// test hangs until it times out.
export function shiftClock(now) {
  jest.useFakeTimers({
    now,
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "requestIdleCallback",
      "cancelIdleCallback",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });
  return () => jest.useRealTimers();
}
