import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getDailySummary } from '../lib/db';

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const authHeader = req.headers['authorization'];
  if (authHeader !== `Bearer ${process.env.ANALYTICS_API_KEY}`) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dateStr = yesterday.toISOString().split('T')[0];

    const summary = await getDailySummary(dateStr);
    res.status(200).json(summary);
  } catch (error) {
    console.error('Daily summary error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}
