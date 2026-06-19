import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSQL } from '../lib/db';

function getOptionalBepInExVersion(body: unknown): string | null {
  if (!body || typeof body !== 'object') {
    return null;
  }

  const record = body as Record<string, unknown>;
  const value =
    record.bepInExVersion ??
    record.bepinexVersion ??
    record.bepInEx_version ??
    record.bepinex_version ??
    record.bep_in_ex_version;

  if (value === undefined || value === null || value === '') {
    return null;
  }

  if (typeof value !== 'string' || value.length > 32) {
    return null;
  }

  return value;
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
    const bepInExVersion = getOptionalBepInExVersion(req.body);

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

    const sql = getSQL();
    await sql`
      INSERT INTO pings (instance_id, mod_id, mod_version, bep_in_ex_version)
      VALUES (${instance_id}, ${mod_id}, ${mod_version}, ${bepInExVersion})
    `;

    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Ping error:', error);
    res.status(200).json({ ok: true });
  }
}
