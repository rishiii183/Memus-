import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { receipt, commit } from '../gmail';
import { fail, getCrm, jsonResponse } from './crm';

const scope = 'https://www.googleapis.com/auth/gmail.readonly';
const query = 'in:anywhere -in:spam -in:trash {subject:"application received" subject:"thank you for applying" subject:"thanks for applying" subject:"your application" subject:"application submitted" subject:"you applied"}';
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function getSessions() {
  if (!globalThis.__mamiusGmailSessions) {
    globalThis.__mamiusGmailSessions = new Map();
  }
  const sessions = globalThis.__mamiusGmailSessions;
  for (const [k, v] of sessions) if (v.until < Date.now()) sessions.delete(k);
  return sessions;
}

function getCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  const match = raw.match(new RegExp('(?:^|; )' + name + '=([\\w-]+)'));
  return match?.[1];
}

function getOrigin(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const host = req.headers.get('host') || '127.0.0.1:4173';
  const proto = req.headers.get('x-forwarded-proto') || (host.startsWith('127.0.0.1') || host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

async function google(url, options) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
  if (!r.ok) {
    fail(r.status === 401 ? 'Gmail session expired. Disconnect and connect again.' : 'Google could not complete the request. Check Gmail API access and try again.', 400);
  }
  return r.json();
}

export async function handleGmailCallback(req) {
  const url = new URL(req.url);
  const origin = getOrigin(req);
  const callback = origin + '/gmail/callback';
  const sessions = getSessions();
  const s = sessions.get(getCookie(req, 'gmail_session'));
  if (!s || !s.state || s.state !== url.searchParams.get('state')) {
    return jsonResponse({ error: 'Connection expired. Open Gmail import again.' }, 400);
  }
  delete s.state;
  if (!url.searchParams.has('error')) {
    const tokens = await google('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        ...s.client,
        code: url.searchParams.get('code') || '',
        grant_type: 'authorization_code',
        code_verifier: s.verifier,
        redirect_uri: callback
      })
    });
    const profile = await google('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: 'Bearer ' + tokens.access_token }
    });
    s.access = tokens.access_token;
    s.email = profile.emailAddress;
    s.cache.clear();
    s.until = Date.now() + Math.min(tokens.expires_in || 3600, 3600) * 1000;
  }
  delete s.client;
  delete s.verifier;
  return new Response(null, {
    status: 303,
    headers: { Location: '/#gmail', 'Referrer-Policy': 'no-referrer' }
  });
}

export async function handleGmailAction(req, action) {
  const origin = getOrigin(req);
  const callback = origin + '/gmail/callback';
  const sessions = getSessions();
  const token = getCookie(req, 'gmail_session');
  let s = sessions.get(token);
  const extraHeaders = {};

  if (!s && action === 'status') {
    const id = randomUUID();
    s = { cache: new Map(), until: Date.now() + 3600000 };
    sessions.set(id, s);
    extraHeaders['Set-Cookie'] = `gmail_session=${id}; HttpOnly; SameSite=Lax; Path=/` + (origin.startsWith('https://') ? '; Secure' : '');
  }
  if (!s) fail('Open Gmail import again.');

  if (action === 'status' && req.method === 'GET') {
    return jsonResponse(
      { email: s.email || '', configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) },
      200,
      extraHeaders
    );
  }

  if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json')) {
    fail('Use a JSON POST.');
  }
  const raw = await req.text();
  if (raw.length > 50000) fail('Request too large.');
  let p;
  try { p = JSON.parse(raw); } catch { fail('Invalid JSON'); }

  if (action === 'connect') {
    const client = p.credentials?.installed || p.credentials?.web;
    const client_id = client?.client_id || process.env.GOOGLE_CLIENT_ID;
    const client_secret = client?.client_secret || process.env.GOOGLE_CLIENT_SECRET;
    if (!client_id || !client_secret) fail('Choose a Google OAuth client JSON file.');
    s.client = { client_id, client_secret };
    s.state = randomUUID();
    s.verifier = randomBytes(32).toString('base64url');
    return jsonResponse({
      url: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id,
        redirect_uri: callback,
        response_type: 'code',
        scope,
        state: s.state,
        code_challenge: createHash('sha256').update(s.verifier).digest('base64url'),
        code_challenge_method: 'S256',
        prompt: 'select_account'
      })
    });
  }

  if (action === 'disconnect') {
    sessions.delete(token);
    return jsonResponse({});
  }

  if (!s.access) fail('Connect Gmail first.');
  const { db, write } = await getCrm();

  if (action === 'preview') {
    const options = { headers: { Authorization: 'Bearer ' + s.access } };
    const base = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
    const params = new URLSearchParams({ q: query, maxResults: '20' });
    if (p.page) params.set('pageToken', p.page);
    const list = await google(base + '?' + params, options);
    const rows = [];
    const jobs = await db.all('SELECT id,role,company,stage FROM jobs ORDER BY id DESC');
    for (let i = 0; i < (list.messages || []).length; i += 5) {
      const batch = await Promise.all(
        list.messages.slice(i, i + 5).map(m =>
          google(base + '/' + encodeURIComponent(m.id) + '?format=metadata&metadataHeaders=Subject&metadataHeaders=From', options)
        )
      );
      for (const m of batch) {
        const r = receipt(m);
        s.cache.set(r.id, r);
        const known = Boolean(await db.get('SELECT 1 AS ok FROM gmail_receipts WHERE mailbox=? AND message=?', [s.email, r.id]));
        const matches = jobs.filter(
          j => r.company && r.role && normalize(j.company) === normalize(r.company) && normalize(j.role) === normalize(r.role)
        );
        rows.push({ ...r, known, matches });
      }
    }
    return jsonResponse({ rows, next: list.nextPageToken || '' });
  }

  if (action === 'import') {
    return jsonResponse(await commit(db, write, s.email, s.cache, p.items));
  }

  fail('Unknown endpoint', 404);
}
