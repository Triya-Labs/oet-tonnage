// Id remapping shared by the sample project and user equipment templates: a copy of a document needs ids of its own
// (equipment, element and row ids are what snapshots and the diff view match on), and a reference inside the copy must
// follow the id it points at.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `value` with every UUID string replaced by a fresh id (the same old id always maps to the same new one). */
export function remapIds<T>(value: T, newId: () => string, map = new Map<string, string>()): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (!UUID.test(v)) return v;
      if (!map.has(v)) map.set(v, newId());
      return map.get(v);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

/**
 * `value` with a fresh id for each item in it, and the references between those items following. An id that belongs to
 * something outside (a part or material of the project) stays.
 */
export function renewIds<T>(value: T, newId: () => string): T {
  const own = new Map<string, string>();
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (k === 'id' && typeof x === 'string' && UUID.test(x) && !own.has(x)) own.set(x, newId());
        else collect(x);
      }
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return own.get(v) ?? v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  collect(value);
  return walk(value) as T;
}
