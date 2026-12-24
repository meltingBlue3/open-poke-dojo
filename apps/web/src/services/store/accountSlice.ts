import { type StoreContext } from "./types";
import { createAccountLifecycle } from "./accountLifecycle";
import { createAccountProfile } from "./accountProfile";

export function createAccountSlice(ctx: StoreContext) {
  return { ...createAccountLifecycle(ctx), ...createAccountProfile(ctx) };
}
