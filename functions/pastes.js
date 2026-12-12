// Fedwiki Forum - Server-side rendered pastes list (GET /pastes)
// Queries D1 directly instead of the client calling /api/pastes.
import { pageShell, navBar, crumbHtml } from '../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
  const perPage = 5;
  const offset = (page - 1) * perPage;
  const now = Date.now();

  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.author, p.views, p.comment_count, p.is_private, p.pinned, p.pin_until, p.created_at,
            u.role AS author_role, u.banned AS author_banned
     FROM pastes p LEFT JOIN users u ON u.username = p.author
     WHERE p.is_private = 0
     ORDER BY (p.pinned = 1 AND (p.pin_until = 0 OR p.pin_until > ?)) DESC, p.created_at DESC LIMIT ? OFFSET ?`
  ).bind(now, perPage, offset).all();

  const countRes = await env.DB.prepare('SELECT COUNT(*) AS total FROM pastes WHERE is_private = 0').first();
  const total = countRes?.total || 0;
  const totalPages = Math.ceil(total / perPage);

  const nav = navBar(await currentUser(env, request));
  const rows = (results || []).map(p => {
    const pinned = p.pinned && (!p.pin_until || p.pin_until > now) ? ' <span class="pinned-flag">Pinned</span>' : '';
    const priv = p.is_private ? ' <span class="private-flag">Private</span>' : '';
    return (
      '<tr>' +
      '<td class="num">' + (p.views || 0) + '</td>' +
      '<td class="num">' + (p.comment_count || 0) + '</td>' +
      '<td><a href="/paste/' + p.id + '">' + escHtml(p.title) + '</a>' + pinned + priv + '</td>' +
      '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
      '<td class="date">' + fmtDate(p.created_at) + '</td>' +
      '</tr>'
    );
  }).join('');

  const html = pageShell(
    results && results.length ? 'Latest Pastes' : 'No Pastes',
    nav,
    '<p class="small" style="margin-bottom:10px">Fedwiki Forum is a community message board. Pastes and comments are stored in the forum database.</p>' +
    '<table class="raw"><thead><tr>' +
    '<th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Author</th><th>Date Added</th>' +
    '</tr></thead><tbody>' + (rows || '<tr class="empty-row"><td colspan="5">No pastes have been posted yet.</td></tr>') +
    '</tbody></table>' +
    renderPagination(page, totalPages),
    crumbHtml([{ label: 'Pastes' }])
  );

  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// ---------------------------------------------------------------- shared helpers (duplicated lightly per SSR page)

function escHtml(s) {
  const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ENT[c]; });
}

function fmtDate(ms) {
  if (!ms) return '-';
  const d = new Date(Number(ms));
  if (isNaN(d.getTime())) return '-';
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function roleBadge(role) {
  if (!role || role === 'member') return '';
  const labels = { officer: '[Officer]', fedded: '[Fedded]', swatted: '[Swatted]', admin: '[Admin]' };
  return ' <span class="role-tag role-' + escHtml(role) + '">' + escHtml(labels[role] || role) + '</span>';
}

function userNameCell(username, role, banned) {
  const cls = banned ? 'username-banned' : 'username';
  return '<span class="' + cls + '"><a href="/user/' + encodeURIComponent(username) + '">' +
    escHtml(username) + '</a></span>' + roleBadge(role);
}

async function currentUser(env, request) {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);
  if (!match) return null;
  const res = await env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(decodeURIComponent(match[1])).first();
  if (!res || res.banned) return null;
  return res;
}

function renderPagination(page, totalPages) {
  if (totalPages <= 1) return '';
  const links = [];
  if (totalPages <= 10) {
    for (let i = 1; i <= totalPages; i++) links.push(i);
  } else {
    links.push(1);
    if (page > 3) links.push('...');
    const start = Math.max(2, page - 2);
    const end = Math.min(totalPages - 1, page + 2);
    for (let i = start; i <= end; i++) links.push(i);
    if (page < totalPages - 2) links.push('...');
    links.push(totalPages);
  }
  let html = '<div class="pagination">';
  html += '<a href="?page=' + (page - 1) + '" class="' + (page <= 1 ? 'disabled' : '') + '">« Prev</a>';
  for (let i = 0; i < links.length; i++) {
    const p = links[i];
    if (p === '...') html += '<span class="disabled">…</span>';
    else if (p === page) html += '<span class="current">' + p + '</span>';
    else html += '<a href="?page=' + p + '">' + p + '</a>';
  }
  html += '<a href="?page=' + (page + 1) + '" class="' + (page >= totalPages ? 'disabled' : '') + '">Next »</a>';
  html += '</div>';
  return html;
}
