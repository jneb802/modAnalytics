import type { VercelRequest, VercelResponse } from '@vercel/node';
import { waitUntil } from '@vercel/functions';

async function record(mod: string, version: string, installation: string) {
  // The first slot is reserved for the old row number during migration.
  const time = new Date().toISOString();
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error();
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(['XADD', 'pings', '*', 'event',
      JSON.stringify([null, time, mod, version, installation])]),
    signal: AbortSignal.timeout(2000),
    redirect: 'error',
  });
  if (!response.ok || !(await response.json() as {result?: string}).result) throw new Error();
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const { mod_id, mod_version, instance_id } = req.body ?? {};

    if (!mod_id || !mod_version || !instance_id) {
      res.status(200).json({ ok: true });
      return;
    }

    if (
      typeof mod_id !== 'string' || mod_id.length > 100 ||
      typeof mod_version !== 'string' || mod_version.length > 20 ||
      typeof instance_id !== 'string' || instance_id.length > 50
    ) {
      res.status(200).json({ ok: true });
      return;
    }

    waitUntil(record(mod_id, mod_version, instance_id).catch(() => {
      console.error('Ping buffer write failed');
    }));

    res.status(200).json({ ok: true });
  } catch {
    console.error('Ping scheduling failed');
    res.status(200).json({ ok: true });
  }
}
