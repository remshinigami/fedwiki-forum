// Fedwiki Forum - Server-side rendered pastes list (GET /pastes)
// Queries D1 directly instead of the client calling /api/pastes.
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

  const nav = await renderNav(env, request);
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
    renderPagination(page, totalPages)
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

async function renderNav(env, request) {
  const user = await currentUser(env, request);
  let account = '';
  let profile = '';
  if (user) {
    const roleBadgeHtml = (user.role && user.role !== 'member')
      ? ' <span class="role-tag role-' + escHtml(user.role) + '">[' + escHtml({officer:'Officer',fedded:'Fedded',swatted:'Swatted',admin:'Admin'}[user.role] || user.role) + ']</span>'
      : '';
    account = 'Logged in as <span class="username"><a href="/user/' + encodeURIComponent(user.username) + '">' + escHtml(user.username) + '</a></span>' + roleBadgeHtml + ' ' +
      '<span class="navsep">|</span> <a href="/logout">Logout</a>';
    profile = '<a href="/user/' + encodeURIComponent(user.username) + '" class="navlink profile-link">Profile</a>';
  } else {
    account = '<a href="/login">Login</a> <span class="navsep">|</span> <a href="/register">Register</a>';
  }
  const adminLink = (user && user.role === 'admin')
    ? '<a href="/admin" class="navlink admin-link">Admin</a> <span class="navsep">|</span> '
    : '';
  return (
    '<div class="top-bar">' +
    '<div class="top-inner">' +
    '<a href="/" class="top-logo"><img src="/logo.png" alt="Fedwiki Forum"></a>' +
    '<nav class="top-nav">' +
    '<a href="/" class="navlink" style="text-decoration:none;color:inherit">Home</a> ' +
    '<a href="/pastes" class="navlink">Pastes</a> ' +
    '<a href="/forum" class="navlink">Forum</a> ' +
    '<a href="/users" class="navlink">Users</a> ' +
    '<a href="/upgrade" class="navlink">Upgrade</a> ' +
    '<a href="/tos" class="navlink">Terms of Service</a> ' +
    profile + ' ' +
    adminLink + account +
    '</nav>' +
    '</div>' +
    '</div>'
  );
}

function pageShell(title, nav, body) {
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escHtml(title) + ' - Fedwiki Forum</title>' +
    '<link rel="stylesheet" href="/styles.css"></head><body>' +
    nav +
    '<div class="page">' +
    '<aside class="ad-sidebar left" id="adLeft"><div class="ad-slot" id="adLeft1" data-position="left1"></div><div class="ad-slot" id="adLeft2" data-position="left2"></div></aside>' +
    '<main id="view" class="content">' +
    '<div class="panel"><div class="panel-head">' + escHtml(title) + '</div><div class="panel-body">' + body + '</div></div>' +
    '</main>' +
    '<aside class="ad-sidebar right" id="adRight"><div class="ad-slot" id="adRight1" data-position="right1"></div><div class="ad-slot" id="adRight2" data-position="right2"></div></aside>' +
    '</div>' +
    '<footer class="footer"><p>Fedwiki Forum &middot; <a href="/tos">Terms of Service</a></p></footer>' +
    '<script>document.addEventListener("contextmenu",e=>e.preventDefault())</script>' +
    '</body></html>'
  );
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
