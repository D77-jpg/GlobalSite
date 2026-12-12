// Adapted from GlobalCRM server/src/models/tenant-context.ts @ a94a285.
// No broad bypass; execute lazy Mongoose queries before leaving the scoped context.
import { AsyncLocalStorage } from "node:async_hooks";
import { Types } from "mongoose";
type Context = {
  organizationId?: string;
  system?: "identity" | "scheduler" | "inquiry" | "share";
  shareHash?: string;
  publicId?: string;
};
const storage = new AsyncLocalStorage<Context>();
export const tenantContext = () => storage.getStore();
function run<T>(ctx: Context, fn: () => T) {
  return storage.run(ctx, () => {
    const value = fn();
    return value && typeof (value as any).then === "function"
      ? Promise.resolve(value)
      : value;
  });
}
export function runWithTenant<T>(
  id: string,
  fn: () => PromiseLike<T>,
): Promise<T>;
export function runWithTenant<T>(id: string, fn: () => T): T;
export function runWithTenant<T>(id: string, fn: () => T) {
  if (!Types.ObjectId.isValid(id)) throw new Error("TENANT_REQUIRED");
  return run({ organizationId: id }, fn);
}
export function runIdentity<T>(fn: () => PromiseLike<T>): Promise<T>;
export function runIdentity<T>(fn: () => T): T;
export function runIdentity<T>(fn: () => T) {
  return run({ system: "identity" }, fn);
}
export function runScheduler<T>(fn: () => PromiseLike<T>): Promise<T>;
export function runScheduler<T>(fn: () => T): T;
export function runScheduler<T>(fn: () => T) {
  return run({ system: "scheduler" }, fn);
}

export function runPublicLookup<T>(publicId: string, fn: () => T) {
  if (!/^[a-f0-9]{32}$/.test(publicId)) throw new Error("PUBLIC_ID_INVALID");
  return run({ system: "inquiry", publicId }, fn);
}

export function runShareLookup<T>(shareHash: string, fn: () => Promise<T>) {
  if (!/^[a-f0-9]{64}$/.test(shareHash)) throw new Error("SHARE_HASH_INVALID");
  return run({ system: "share", shareHash }, fn);
}
