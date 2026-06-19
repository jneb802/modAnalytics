// Database utilities for mod analytics
// Uses @neondatabase/serverless for Neon Postgres (Vercel Postgres successor).
// Reads DATABASE_URL from environment. The `neon()` function returns a sql template tag.

import { neon } from '@neondatabase/serverless';

export function getSQL() {
  return neon(process.env.DATABASE_URL!, { fullResults: true });
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS pings (
    id            BIGSERIAL PRIMARY KEY,
    instance_id   VARCHAR(50) NOT NULL,
    mod_id        VARCHAR(100) NOT NULL,
    mod_version   VARCHAR(20) NOT NULL,
    bep_in_ex_version VARCHAR(32),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pings_mod_date ON pings (mod_id, (created_at::date));
CREATE INDEX IF NOT EXISTS idx_pings_instance ON pings (instance_id, mod_id);
CREATE INDEX IF NOT EXISTS idx_pings_bep_in_ex_date ON pings (bep_in_ex_version, (created_at::date));
`;

// Friendly display names for Discord reports
export const MOD_DISPLAY_NAMES: Record<string, string> = {
  'warpalicious.More_World_Locations_AIO': 'MWL AIO',
  'warpalicious.More_World_Traders': 'More World Traders',
  'warpalicious.Forbidden_Catacombs': 'Forbidden Catacombs',
  'warpalicious.Underground_Ruins': 'Underground Ruins',
  'warpalicious.ProceduralRoads': 'Procedural Roads',
};

export function friendlyName(modId: string): string {
  return MOD_DISPLAY_NAMES[modId] ?? modId;
}

export interface VersionEntry {
  version: string;
  users: number;
}

export interface ModSummary {
  modId: string;
  displayName: string;
  dau: number;
  versions: VersionEntry[];
}

export interface DailySummary {
  date: string;
  totalUniqueUsers: number;
  bepInExVersions: VersionEntry[];
  mods: ModSummary[];
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (nb !== na) return nb - na;
  }
  return 0;
}

export async function getDailySummary(dateStr: string): Promise<DailySummary> {
  const sql = getSQL();

  const dauResult = await sql`
    SELECT mod_id, COUNT(DISTINCT instance_id)::int as dau
    FROM pings
    WHERE created_at::date = ${dateStr}::date
    GROUP BY mod_id
    ORDER BY dau DESC
  `;

  const versionResult = await sql`
    SELECT mod_id, mod_version, COUNT(DISTINCT instance_id)::int as users
    FROM pings
    WHERE created_at::date = ${dateStr}::date
    GROUP BY mod_id, mod_version
    ORDER BY mod_id, users DESC
  `;

  const totalResult = await sql`
    SELECT COUNT(DISTINCT instance_id)::int as total
    FROM pings
    WHERE created_at::date = ${dateStr}::date
  `;

  const bepInExVersionResult = await sql`
    SELECT bep_in_ex_version, COUNT(DISTINCT instance_id)::int as users
    FROM pings
    WHERE created_at::date = ${dateStr}::date
      AND bep_in_ex_version IS NOT NULL
      AND bep_in_ex_version <> ''
    GROUP BY bep_in_ex_version
    ORDER BY users DESC, bep_in_ex_version DESC
  `;

  const totalUniqueUsers: number = totalResult.rows[0]?.total ?? 0;
  const bepInExVersions: VersionEntry[] = bepInExVersionResult.rows
    .sort((a, b) => compareVersions(a.bep_in_ex_version as string, b.bep_in_ex_version as string))
    .map((row) => ({
      version: row.bep_in_ex_version as string,
      users: row.users as number,
    }));

  const mods: ModSummary[] = dauResult.rows.map((row) => {
    const modId = row.mod_id as string;
    const versions: VersionEntry[] = versionResult.rows
      .filter((r) => r.mod_id === modId)
      .sort((a, b) => compareVersions(a.mod_version as string, b.mod_version as string))
      .map((r) => ({ version: r.mod_version as string, users: r.users as number }));

    return {
      modId,
      displayName: friendlyName(modId),
      dau: row.dau as number,
      versions,
    };
  });

  return { date: dateStr, totalUniqueUsers, bepInExVersions, mods };
}
