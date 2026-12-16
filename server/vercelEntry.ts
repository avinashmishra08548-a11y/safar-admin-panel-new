import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from './createApp.ts';

export const config = {
  api: {
    bodyParser: false,
  },
};

const app = createApiApp();

function normalizeVercelApiUrl(rawUrl: string | undefined): string {
  const original = rawUrl || '/api';
  try {
    const parsed = new URL(original, 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');
    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const cleanSubpath = rewrittenPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      return `/api/${cleanSubpath}${qs ? `?${qs}` : ''}`;
    }
    if (!parsed.pathname.startsWith('/api')) {
      const qs = parsed.searchParams.toString();
      const cleanPath = parsed.pathname.replace(/^\/+/, '');
      return `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
    }
    return original;
  } catch {
    return original;
  }
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  req.url = normalizeVercelApiUrl(req.url);
  return app(req, res);
}
