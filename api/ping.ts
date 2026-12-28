import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSQL } from '../lib/db';
import { waitUntil } from '@vercel/functions';

async function record(mod: string, version: string, installation: string) {
  let id: string | null = null;
  let time = new Date().toISOString();
  try {
    // Use the original primary key so a later snapshot can overlap this write.
    const sql = getSQL();
    const result = await sql`
      INSERT INTO pings (instance_id, mod_id, mod_version)
      VALUES (${installation}, ${mod}, ${version})
      RETURNING id::text, to_char(created_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp
    `;
    id = result.rows[0].id as string;
    time = result.rows[0].stamp as string;
  } catch {
    console.error('Primary ping write failed');
  }
  if (!process.env.UPSTASH_REDIS_REST_URL && !process.env.UPSTASH_REDIS_REST_TOKEN) return;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error();
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(['XADD', 'pings', '*', 'event',
      JSON.stringify([id, time, mod, version, installation])]),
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
