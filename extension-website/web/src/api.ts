export type Me = { login: string; admin: boolean };

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch("/api" + path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      // Elysia validation errors come back as JSON
      const j = JSON.parse(text) as { message?: string; summary?: string };
      msg = j.summary ?? j.message ?? text;
    } catch {}
    throw new Error(msg || res.statusText);
  }
  return res.json() as Promise<T>;
}
