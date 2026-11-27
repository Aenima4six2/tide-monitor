import type { Response } from 'express';

const clients = new Map<string, Set<Response>>();

export function subscribe(owner: string, response: Response) {
  response.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'private, no-store, no-transform',
    'X-Accel-Buffering': 'no',
  });
  response.flushHeaders();
  response.write('retry: 3000\n\n');
  const subscriptions = clients.get(owner) ?? new Set<Response>();
  clients.set(owner, subscriptions);
  subscriptions.add(response);
  response.once('close', () => {
    subscriptions.delete(response);
    if (!subscriptions.size) clients.delete(owner);
  });
}

function write(response: Response, message: string) {
  if (response.writableLength > 8192) response.end();
  else response.write(message);
}

export function publish(owner: string, refresh: 'dashboard' | 'all') {
  for (const response of clients.get(owner) ?? [])
    write(response, `event: refresh\ndata: ${refresh}\n\n`);
}

setInterval(() => {
  for (const subscriptions of clients.values()) {
    for (const response of subscriptions) write(response, ': heartbeat\n\n');
  }
}, 25_000).unref();
