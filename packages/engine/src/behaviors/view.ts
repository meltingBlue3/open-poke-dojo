import type { Mutation } from "../effects/mutate.js";
import { clone } from "../state/model.js";
import { board } from "../state/board.js";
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
  const view: BehaviorMutation = {
    draw: (...args) => use().draw(...args),
    discard: (...args) => use().discard(...args),
    attach: (...args) => use().attach(...args),
    attachmentEffect: (node) => use().attachmentEffect(node),
    pause: (task) => use().pause(clone(task)),
    complete: (result) => use().complete(clone(result)),
    pushFrame: (nodes, sources, ret, target, remaining) =>
      use().pushFrame(nodes, [...sources], ret, target, remaining && [...remaining]),
    flip: (purpose) => use().flip(purpose),
    countersOn: (seat, id, count) => {
      const mut = use(),
        e = board(mut.s.players[seat]).find((host) => host.id === id);
      if (!e) throw Error("missing behavior counter target");
      mut.countersOn(seat, e, count);
    },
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
