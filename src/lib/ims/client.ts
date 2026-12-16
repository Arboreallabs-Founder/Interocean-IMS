/** A refusal from the server. `field` is the key of the detail at fault, if one is. */
export class ImsError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

/**
 * Call one of our API routes from the browser. Throws an Error carrying the
 * server's message, which is already written for the person using the screen.
 */
export async function imsFetch<T>(
  url: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET',
  body?: unknown,
): Promise<T> {
  const res = await fetch(url, {
    method,
    cache: 'no-store',
    ...(body === undefined
      ? {}
      : body instanceof FormData
        ? { body }
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string; field?: string }) | null;
  if (!res.ok || !data) throw new ImsError(data?.error ?? `Request failed (${res.status})`, data?.field);
  return data;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
