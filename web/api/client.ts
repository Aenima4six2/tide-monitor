export async function get<T>(path: string, options?: RequestInit): Promise<T> {
  const result = await fetch(path, options);
  if (!result.ok) {
    const body = await result.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed (${result.status})`);
  }
  return result.json() as Promise<T>;
}

export const write = <T>(path: string, method: string, value: unknown) =>
  get<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
