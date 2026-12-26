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
