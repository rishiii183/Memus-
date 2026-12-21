import { checkAccess, dayOffset, getCrm, handleError, jsonResponse, today } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  try {
    checkAccess(req);
    const { db } = await getCrm();
    const u = new URL(req.url);
    const filter = u.searchParams.get('filter');
    const sourceFilter = u.searchParams.get('source');
    const stageFilter = u.searchParams.get('stage');

    let rows;
    if (filter === 'due') rows = await db.all('SELECT id,company,role,url,source,stage,recipient,due,note FROM jobs WHERE due<=? ORDER BY due', [today()]);
    else if (filter === 'saved') rows = await db.all("SELECT id,company,role,url,source,stage FROM jobs WHERE stage='saved' ORDER BY id DESC");
    else if (filter === 'in_progress') rows = await db.all("SELECT id,company,role,url,source,stage,due,note FROM jobs WHERE stage='in_progress' ORDER BY id DESC");
    else if (filter === 'today') rows = await db.all('SELECT * FROM jobs WHERE applied=? ORDER BY id DESC', [today()]);
    else if (filter === 'yesterday') rows = await db.all('SELECT * FROM jobs WHERE applied=? ORDER BY id DESC', [dayOffset(-1)]);
    else if (filter === 'active') rows = await db.all("SELECT * FROM jobs WHERE stage NOT IN ('rejected','withdrawn') ORDER BY id DESC");
    else rows = await db.all('SELECT * FROM jobs ORDER BY id DESC');

    if (sourceFilter) rows = rows.filter(r => (r.source || '').toLowerCase() === sourceFilter.toLowerCase());
    if (stageFilter) rows = rows.filter(r => r.stage === stageFilter);
    return jsonResponse(rows);
  } catch (e) {
    return handleError(e);
  }
}
