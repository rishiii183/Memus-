import { getCrm, handleError, jsonResponse } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { db } = await getCrm();
    return jsonResponse({ ok: true, db: db.kind === 'postgres' ? 'supabase' : 'sqlite' });
  } catch (e) {
    return handleError(e);
  }
}
