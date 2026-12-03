/**
 * The demo's clock: it always opens at 12:40 PM today, so there's an afternoon
 * to look at however late it's opened. Time runs on from there, and a reload
 * starts over. Demo only: `npm run promo` and the real app keep the real time.
 */
export const DEMO_START = 12 * 60 + 40;
if (import.meta.env.MODE === 'demo') {
  const Real = Date;
  const start = new Real(); start.setHours(0, DEMO_START, 0, 0);
  const shift = +start - Real.now();
  const Demo = function (...args: unknown[]) {
    if (!new.target) return new Real(Real.now() + shift).toString();
    return Reflect.construct(Real, args.length ? args : [Real.now() + shift], new.target === Demo ? Real : new.target);
  } as unknown as DateConstructor & Record<string, unknown>;
  Demo.now = () => Real.now() + shift;
  Demo.parse = Real.parse;
  Demo.UTC = Real.UTC;
  Object.defineProperty(Demo, 'prototype', { value: Real.prototype });
  Real.prototype.constructor = Demo;
  globalThis.Date = Demo;
}
