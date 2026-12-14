export type UnlistenFn = () => void;

export type EventCallback<T> = (event: { event: string; payload: T }) => void;

type AnyCallback = EventCallback<unknown>;

const handlers = new Map<string, Set<AnyCallback>>();

export async function listen<T>(
  event: string,
  handler: EventCallback<T>,
): Promise<UnlistenFn> {
  const set = handlers.get(event) ?? new Set<AnyCallback>();
  set.add(handler as AnyCallback);
  handlers.set(event, set);
  return () => {
    set.delete(handler as AnyCallback);
  };
}

export async function once<T>(
  event: string,
  handler: EventCallback<T>,
): Promise<UnlistenFn> {
  const unlisten = await listen<T>(event, (payload) => {
    unlisten();
    handler(payload);
  });
  return unlisten;
}

export async function emit(event: string, payload?: unknown): Promise<void> {
  handlers.get(event)?.forEach((handler) => handler({ event, payload }));
}

export async function emitTo(
  _target: string | string[],
  event: string,
  payload?: unknown,
): Promise<void> {
  await emit(event, payload);
}
