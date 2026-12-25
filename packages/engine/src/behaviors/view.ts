import type { Mutation } from "../effects/mutate.js";
import { clone } from "../state/model.js";
import { board } from "../state/board.js";
import type { SeatId } from "../domain/content.js";
import type { InPlayEntityId } from "../domain/identity.js";
import type { BehaviorMutation } from "./types.js";

/** Lazily expose a read-only tree. Shared references keep their identity inside one hook. */
export function readView<T>(root: T): T {
  const seen = new WeakMap<object, object>();
  const denied = () => {
    throw Error("read-only behavior view");
  };
  function wrap<V>(value: V): V {
    if (value === null || typeof value !== "object") return value;
    const found = seen.get(value);
    if (found) return found as V;
    const target = Object.isFrozen(value)
      ? ((Array.isArray(value) ? [...value] : { ...value }) as V & object)
      : value;
    const proxy = new Proxy(target, {
      get: (obj, key, receiver) => wrap(Reflect.get(obj, key, receiver)),
      getOwnPropertyDescriptor(obj, key) {
        const d = Reflect.getOwnPropertyDescriptor(obj, key);
        return d?.configurable && "value" in d ? { ...d, value: wrap(d.value) } : d;
      },
      set: denied,
      deleteProperty: denied,
      defineProperty: denied,
      setPrototypeOf: denied,
      preventExtensions: denied,
    });
    seen.set(value, proxy);
    return proxy;
  }
  return wrap(root);
}

/** Restrict both the runtime object and its TypeScript surface. Do not return engine-owned objects. */
export function withBehaviorMutation<T>(
  m: Mutation,
  run: (view: BehaviorMutation, duringHook: (fn: () => void) => void) => T,
): T {
  let open = true;
  function use(): Mutation {
    if (!open) throw Error("expired behavior mutation");
    return m;
  }
  function host(seat: SeatId, id: InPlayEntityId) {
    const e = board(use().s.players[seat]).find((entity) => entity.id === id);
    if (!e) throw Error("missing behavior target");
    return e;
  }
  const view: BehaviorMutation = {
    discardTop: (...args) => use().discardTop(...args),
    inspectRivalHand: (...args) => use().inspectRivalHand(...args),
    healEntity: (seat, id, amount) => use().heal(amount, host(seat, id)),
    detachAttachment: (seat, id, index, lost) => use().detach(host(seat, id), index, lost),
    removeEntity: (seat, id, destination) => use().remove(seat, host(seat, id), destination),
    putHandCardBottom: (...args) => use().putHandCardBottom(...args),
    swapPrizeWithDeckTop: (...args) => use().swapPrizeWithDeckTop(...args),
    draw: (...args) => use().draw(...args),
    discard: (...args) => use().discard(...args),
    attach: (...args) => use().attach(...args),
    attachmentEffect: (node) => use().attachmentEffect(node),
    pause: (task) => use().pause(clone(task)),
    complete: (result) => use().complete(clone(result)),
    pushFrame: (nodes, sources, ret, target, remaining) =>
      use().pushFrame(nodes, [...sources], ret, target, remaining && [...remaining]),
    flip: (purpose) => use().flip(purpose),
    countersOn: (seat, id, count) => use().countersOn(seat, host(seat, id), count),
    setStepState: (data) => use().setBehaviorStepState(data),
  };
  try {
    return run(Object.freeze(view), (fn) => {
      use();
      fn();
    });
  } finally {
    open = false;
  }
}
