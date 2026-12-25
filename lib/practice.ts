// Lets a judge break a practice run. It uses the same code as the live app, on a database of its own.
import { AsyncLocalStorage } from "node:async_hooks";

export const FAULTS = ["none", "google", "ai", "crash", "twice", "orders", "feed"] as const;
export type Fault = (typeof FAULTS)[number];

const running = new AsyncLocalStorage<Fault>();
/** Everything called inside work, however deep, sees this fault and uses the practice database. */
export const practice = <T>(fault: Fault, work: () => T): T => running.run(fault, work);
/** Undefined on the live app. */
export const fault = () => running.getStore();
