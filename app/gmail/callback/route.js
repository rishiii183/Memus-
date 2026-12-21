import { handleError } from '@/lib/crm';
import { handleGmailCallback } from '@/lib/gmail-web';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  try {
    return await handleGmailCallback(req);
  } catch (e) {
    return handleError(e);
  }
}
