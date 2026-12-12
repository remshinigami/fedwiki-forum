// Fedwiki Forum - Cloudflare Pages Function (ESM)
// API router mounted at /api/*
// D1 access uses the correct prepare()/bind()/run()/all() API.

const ROLES = {
  officer:  { label: 'Officer',  css: 'officer',  deletions: 1,  privates: 1,  nameChanges: 0,  canPin: false, canGif: false, privateOneTime: true },
  fedded:   { label: 'Fedded',   css: 'fedded',   deletions: 2,  privates: 3,  nameChanges: 2,  canPin: false, canGif: true,  privateOneTime: false },
  swatted:  { label: 'Swatted',  css: 'swatted',  deletions: 10, privates: 40, nameChanges: 10, canPin: true,  canGif: true,  privateOneTime: false },
};

const ADMIN_USER = 'Bluten';
const ADMIN_PASS = 'Blutenfedwiki123';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

// ---------------------------------------------------------------- helpers

function json(data, status = 200, headers = {}) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': 'https://fedwiki-forum.pages.dev',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Credentials': 'true',
    'Content-Type': 'application/json; charset=utf-8',
    ...headers,
  };
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

function err(message, status = 400) {
  return json({ ok: false, error: message }, status);
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function readBody(request) {
  const type = request.headers.get('content-type') || '';
  try {
    if (type.includes('application/json')) return await request.json();
    if (type.includes('multipart/form-data') || type.includes('x-www-form-urlencoded')) {
      return await request.formData();
    }
    const text = await request.text();
    try { return JSON.parse(text); } catch { return { raw: text }; }
  } catch {
    return {};
  }
}

function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'unknown'
  );
}

function tokenFrom(request) {
  const auth = request.headers.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function roleOf(user) {
  if (!user) return { key: 'member', label: 'Member', css: 'member', deletions: 0, privates: 0, nameChanges: 0, canPin: false, canGif: false, privateOneTime: false };
  if (user.role === 'admin') return { key: 'admin', label: 'Admin', css: 'admin', deletions: Infinity, privates: Infinity, nameChanges: Infinity, canPin: true, canGif: true, privateOneTime: false };
  return ROLES[user.role] || { key: 'member', label: 'Member', css: 'member', deletions: 0, privates: 0, nameChanges: 0, canPin: false, canGif: false, privateOneTime: false };
}

// ---- Quests & Points ----
// officer 25 pts, fedded 50 pts, swatted 100 pts.
const ROLE_POINTS_COST = { officer: 25, fedded: 50, swatted: 100 };
const ROLE_RANK = { member: 0, officer: 1, fedded: 2, swatted: 3, admin: 4 };

async function awardPoints(env, username, n) {
  if (!username || !n) return;
  try {
    await env.DB.prepare('UPDATE users SET points = COALESCE(points, 0) + ? WHERE lower(username) = lower(?)').bind(n, username).run();
  } catch (e) {
    // points column not migrated yet - never block content creation on it
  }
}

// Rome-day key used for the Swatted daily self-pin allowance (resets 00:00 Europe/Rome).
function romeDayKey(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function sanitizeName(name) {
  return String(name || '').trim().slice(0, 32).replace(/[<>]/g, '');
}

// ---------------------------------------------------------------- auth

async function currentUser(env, request) {
  const token = tokenFrom(request);
  if (!token) return null;
  const res = await env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(token).first();
  if (!res) return null;
  if (res.banned) return null; // banned users are blocked from using the site
  return res;
}

async function requireUser(env, request) {
  const user = await currentUser(env, request);
  if (!user) return { error: err('Not logged in', 401) };
  return { user };
}

async function requireAdmin(env, request) {
  const token = tokenFrom(request);
  if (!token) return { error: err('Admin login required', 401) };
  const sess = await env.DB.prepare('SELECT * FROM admin_sessions WHERE token = ?').bind(token).first();
  if (sess) {
    const res = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(ADMIN_USER).first();
    if (!res || res.banned) return { error: err('Admin login required', 401) };
    return { user: res };
  }
  const user = await env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(token).first();
  if (!user || user.banned) return { error: err('Admin login required', 401) };
  if (user.role !== 'admin') return { error: err('Admin login required', 401) };
  return { user: user };
}

// ---------------------------------------------------------------- main router

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '') || '/';
  const method = request.method.toUpperCase();

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': 'https://fedwiki-forum.pages.dev',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  try {
    // ---- session ----
    if (path === '/session' && method === 'GET') {
      const user = await currentUser(env, request);
      if (!user) return json({ ok: true, user: null });
      return json({ ok: true, user: await publicUser(user, env) });
    }

    if (path === '/session' && method === 'DELETE') {
      const token = tokenFrom(request);
      if (token) await env.DB.prepare('UPDATE users SET token = NULL WHERE token = ?').bind(token).run();
      return json({ ok: true }, 200, { 'Set-Cookie': 'fw_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' });
    }

    // ---- auth ----
    if (path === '/register' && method === 'POST') {
      const body = await readBody(request);
      const username = sanitizeName(body.username);
      const password = String(body.password || '');
      if (username.length < 2) return err('Username must be at least 2 characters');
      if (password.length < 3) return err('Password must be at least 3 characters');

      const exists = await env.DB.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').bind(username).first();
      if (exists) return err('Username already taken', 409);

      const token = 'u_' + crypto.randomUUID();
      const hash = await sha256Hex(password);
      await env.DB.prepare(
        `INSERT INTO users (username, password, password_hash, role, bio, banned, ip_address, token, created_at)
         VALUES (?, ?, ?, 'member', '', 0, ?, ?, ?)`
      ).bind(username, password, hash, clientIp(request), token, Date.now()).run();

      const user = await env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(token).first();
      return json({ ok: true, token, user: await publicUser(user, env) }, 200, { 'Set-Cookie': 'fw_token=' + token + '; Path=/; HttpOnly; SameSite=Lax' });
    }

    if (path === '/login' && method === 'POST') {
      const body = await readBody(request);
      const username = sanitizeName(body.username);
      const password = String(body.password || '');

      const user = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').bind(username).first();
      if (!user) return err('Invalid username or password', 401);
      if (user.banned) return err('Your account has been banned', 403);
      if (user.password !== password) return err('Invalid username or password', 401);

      const token = 'u_' + crypto.randomUUID();
      await env.DB.prepare('UPDATE users SET token = ? WHERE id = ?').bind(token, user.id).run();
      const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
      return json({ ok: true, token, user: await publicUser(fresh, env) }, 200, { 'Set-Cookie': 'fw_token=' + token + '; Path=/; HttpOnly; SameSite=Lax' });
    }

    // ---- admin auth (hardcoded) ----
    if (path === '/admin/login' && method === 'POST') {
      const body = await readBody(request);
      if (body.username !== ADMIN_USER || body.password !== ADMIN_PASS) {
        return err('Invalid admin credentials', 401);
      }
      let admin = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(ADMIN_USER).first();
      if (!admin) {
        await env.DB.prepare(
          `INSERT INTO users (username, password, password_hash, role, pfp, banner, bio, banned, ip_address, token, created_at)
           VALUES (?, ?, ?, 'admin', NULL, NULL, '', 0, ?, ?, ?)`
        ).bind(ADMIN_USER, ADMIN_PASS, await sha256Hex(ADMIN_PASS), clientIp(request), null, Date.now()).run();
      }
      const token = 'a_' + crypto.randomUUID();
      await env.DB.prepare('DELETE FROM admin_sessions WHERE token = ?').bind(token).run();
      await env.DB.prepare('INSERT INTO admin_sessions (token, created_at) VALUES (?, ?)').bind(token, Date.now()).run();
      const fresh = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(ADMIN_USER).first();
      return json({ ok: true, token, user: await publicUser(fresh, env) }, 200, { 'Set-Cookie': 'fw_token=' + token + '; Path=/; HttpOnly; SameSite=Lax' });
    }

    // ---- ad slots ----
    if (path === '/ads' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT position, image_data, link_url FROM ad_slots').all();
      const ads = { left1: null, left2: null, right1: null, right2: null };
      for (const r of results || []) {
        ads[r.position] = {
          position: r.position,
          image: r.image_data ? (r.image_data.startsWith('media:') ? '/api/media/' + r.image_data.slice(6) : r.image_data) : null,
          link: r.link_url || null,
        };
      }
      return json({ ok: true, ads });
    }

    if (path === '/ads' && method === 'POST') {
      const auth = await requireAdmin(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const position = body.position;
      if (!['left1', 'left2', 'right1', 'right2'].includes(position)) return err('Invalid position');
      const imageData = body.image_data || '';
      const linkUrl = body.link_url || '';
      await env.DB.prepare(
        `INSERT INTO ad_slots (position, image_data, link_url, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(position) DO UPDATE SET image_data=?, link_url=?, updated_at=?`
      ).bind(position, imageData, linkUrl, Date.now(), imageData, linkUrl, Date.now()).run();
      return json({ ok: true });
    }

    // ---- pastes ----
    if (path === '/pastes' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const author = (url.searchParams.get('author') || '').trim();
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
      const perPage = Math.min(25, Math.max(1, parseInt(url.searchParams.get('perPage') || '5', 10) || 5));
      const offset = (page - 1) * perPage;

      let sql = `SELECT p.id, p.title, p.author, p.views, p.comment_count, p.is_private, p.one_time,
                        p.pinned, p.pin_until, p.created_at,
                        u.role AS author_role, u.banned AS author_banned
                 FROM pastes p LEFT JOIN users u ON u.username = p.author
                 WHERE p.is_private = 0`;
      const binds = [];
      if (q) { sql += ` AND (p.title LIKE ? OR p.content LIKE ?)`; binds.push(`%${q}%`, `%${q}%`); }
      if (author) { sql += ` AND p.author = ?`; binds.push(author); }
      sql += ` ORDER BY (p.pinned = 1 AND (p.pin_until = 0 OR p.pin_until > ${Date.now()})) DESC, p.created_at DESC LIMIT ? OFFSET ?`;
      binds.push(perPage, offset);

      const { results } = await env.DB.prepare(sql).bind(...binds).all();

      // Get total count for pagination
      let countSql = `SELECT COUNT(*) as total FROM pastes p WHERE p.is_private = 0`;
      const countBinds = [];
      if (q) { countSql += ` AND (p.title LIKE ? OR p.content LIKE ?)`; countBinds.push(`%${q}%`, `%${q}%`); }
      if (author) { countSql += ` AND p.author = ?`; countBinds.push(author); }
      const countRes = await env.DB.prepare(countSql).bind(...countBinds).first();
      const total = countRes?.total || 0;
      const totalPages = Math.ceil(total / perPage);

      return json({ ok: true, pastes: results.map(shapePaste), pagination: { page, perPage, total, totalPages } });
    }

    if (path === '/pastes' && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const title = String(body.title || '').trim().slice(0, 200);
      const content = String(body.content || '').slice(0, 200000);
      if (!title) return err('Title is required');
      if (!content) return err('Content is required');

      const role = roleOf(auth.user);
      let isPrivate = 0;
      if (body.is_private) {
        if (role.privates <= 0) return err('Your role does not allow private pastes', 403);
        const used = await env.DB.prepare('SELECT COUNT(*) AS c FROM pastes WHERE author = ? AND is_private = 1').bind(auth.user.username).first();
        if ((used?.c || 0) >= role.privates) return err(`Private paste limit reached (${role.privates})`, 403);
        isPrivate = 1;
      }
      const isEncrypted = isPrivate && !!body.is_encrypted ? 1 : 0;

      const created = Date.now();
      const res = await env.DB.prepare(
        `INSERT INTO pastes (title, content, author, views, comment_count, is_private, is_encrypted, pinned, one_time, created_at)
         VALUES (?, ?, ?, 0, 0, ?, ?, 0, ?, ?)`
      ).bind(title, content, auth.user.username, isPrivate, isEncrypted, role.privateOneTime ? 1 : 0, created).run();

      await awardPoints(env, auth.user.username, 1);
      const paste = await env.DB.prepare('SELECT * FROM pastes WHERE id = ?').bind(res.meta.last_row_id).first();
      const meAfterPaste = await env.DB.prepare('SELECT points FROM users WHERE id = ?').bind(auth.user.id).first();
      return json({ ok: true, paste: shapePaste(paste), pointsEarned: 1, points: meAfterPaste?.points || 0 });
    }

    const pasteMatch = path.match(/^\/pastes\/(\d+)$/);
    if (pasteMatch) {
      const id = Number(pasteMatch[1]);

      if (method === 'GET') {
        const paste = await env.DB.prepare(
          `SELECT p.id, p.title, p.content, p.author, p.views, p.comment_count, p.is_private, p.one_time,
                  p.consumed, p.pinned, p.pin_until, p.created_at,
                  u.role AS author_role, u.banned AS author_banned
           FROM pastes p LEFT JOIN users u ON u.username = p.author WHERE p.id = ?`
        ).bind(id).first();
        if (!paste) return err('Paste not found', 404);

        const viewer = await currentUser(env, request);
        const isOwner = viewer && viewer.username === paste.author;
        const isAdmin = viewer && viewer.role === 'admin';

        // Private pastes are unlisted but reachable through their direct link.
        // One-time pastes can only be read once by anyone other than the owner.
        if (paste.one_time && paste.consumed && !isOwner && !isAdmin) {
          return err('This private paste has already been used', 410);
        }

        await env.DB.prepare('UPDATE pastes SET views = views + 1 WHERE id = ?').bind(id).run();
        if (paste.one_time && !isOwner && !isAdmin) {
          await env.DB.prepare('UPDATE pastes SET consumed = 1 WHERE id = ?').bind(id).run();
        }

        const comments = await env.DB.prepare(
          `SELECT c.*, u.role AS author_role, u.banned AS author_banned
           FROM comments c LEFT JOIN users u ON u.username = c.author
           WHERE c.paste_id = ? ORDER BY c.created_at ASC`
        ).bind(id).all();
        return json({
          ok: true,
          paste: shapePaste({ ...paste, views: paste.views + 1 }),
          comments: comments.results || [],
        });
      }

      if (method === 'DELETE') {
        const paste = await env.DB.prepare('SELECT * FROM pastes WHERE id = ?').bind(id).first();
        if (!paste) return err('Paste not found', 404);
        const auth = await requireUser(env, request);
        if (auth.error) return auth.error;

        const isAdmin = auth.user.role === 'admin';
        const isOwner = auth.user.username === paste.author;
        if (!isAdmin && !isOwner) return err('Not allowed', 403);

        if (!isAdmin) {
          const role = roleOf(auth.user);
          const used = await env.DB.prepare('SELECT COUNT(*) AS c FROM deletions WHERE username = ?').bind(auth.user.username).first();
          if ((used?.c || 0) >= role.deletions) return err(`Deletion limit reached (${role.deletions})`, 403);
          await env.DB.prepare('INSERT INTO deletions (username, paste_id, created_at) VALUES (?, ?, ?)').bind(auth.user.username, id, Date.now()).run();
        }

        await env.DB.prepare('DELETE FROM comments WHERE paste_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM pastes WHERE id = ?').bind(id).run();
        return json({ ok: true });
      }

      if (method === 'PATCH') {
        // pin / unpin
        const auth = await requireAdmin(env, request);
        if (auth.error) return auth.error;
        const body = await readBody(request);
        await env.DB.prepare('UPDATE pastes SET pinned = ? WHERE id = ?').bind(body.pinned ? 1 : 0, id).run();
        return json({ ok: true });
      }
    }

    // ---- comments ----
    const commentMatch = path.match(/^\/pastes\/(\d+)\/comments$/);
    if (commentMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const id = Number(commentMatch[1]);
      const paste = await env.DB.prepare('SELECT * FROM pastes WHERE id = ?').bind(id).first();
      if (!paste) return err('Paste not found', 404);
      const body = await readBody(request);
      const content = String(body.content || '').trim().slice(0, 5000);
      if (!content) return err('Comment cannot be empty');
      await env.DB.prepare('INSERT INTO comments (paste_id, author, content, created_at) VALUES (?, ?, ?, ?)').bind(id, auth.user.username, content, Date.now()).run();
      await env.DB.prepare('UPDATE pastes SET comment_count = comment_count + 1 WHERE id = ?').bind(id).run();
      if (paste.author !== auth.user.username) await awardPoints(env, paste.author, 1);
      return json({ ok: true });
    }

    // ---- users ----
    if (path === '/users' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT username, role, bio, pfp, banner, banned, points, created_at FROM users ORDER BY created_at DESC LIMIT 300`
      ).all();
      return json({ ok: true, users: results.map((u) => ({
        username: u.username, role: u.role, bio: u.bio, pfp: mediaUrl(u.pfp), banner: mediaUrl(u.banner),
        banned: !!u.banned, points: u.points || 0, created_at: u.created_at, roleInfo: roleOf(u),
      })) });
    }

    const userMatch = path.match(/^\/users\/([^/]+)$/);
    if (userMatch) {
      const username = decodeURIComponent(userMatch[1]);

      if (method === 'GET') {
        const user = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').bind(username).first();
        if (!user) return err('User not found', 404);
        const pastes = await env.DB.prepare(
          `SELECT * FROM pastes WHERE author = ? AND is_private = 0 ORDER BY created_at DESC`
        ).bind(user.username).all();
        const comments = await env.DB.prepare(
          `SELECT c.*, p.title AS paste_title, u.role AS author_role, u.banned AS author_banned
           FROM comments c
           LEFT JOIN pastes p ON p.id = c.paste_id
           LEFT JOIN users u ON u.username = c.author
           WHERE c.author = ? ORDER BY c.created_at DESC LIMIT 50`
        ).bind(user.username).all();
        const pasteCount = await env.DB.prepare('SELECT COUNT(*) AS c FROM pastes WHERE author = ?').bind(user.username).first();
        const commentCount = await env.DB.prepare('SELECT COUNT(*) AS c FROM comments WHERE author = ?').bind(user.username).first();
        let followsInfo = { followers: 0, following: 0, isFollowing: false };
        try {
          const [fr, fg] = await Promise.all([
            env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE following = ?').bind(user.username).first(),
            env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE follower = ?').bind(user.username).first(),
          ]);
          followsInfo.followers = fr?.c || 0;
          followsInfo.following = fg?.c || 0;
          const viewer = await currentUser(env, request);
          if (viewer && viewer.username.toLowerCase() !== user.username.toLowerCase()) {
            const rel = await env.DB.prepare('SELECT follower FROM follows WHERE follower = ? AND following = ?')
              .bind(viewer.username, user.username).first();
            followsInfo.isFollowing = !!rel;
          }
        } catch (e) { /* follows table not migrated yet */ }
        return json({
          ok: true,
          user: await publicUser(user, env),
          follows: followsInfo,
          pastes: (pastes.results || []).map(shapePaste),
          comments: comments.results || [],
          stats: { pastes: pasteCount?.c || 0, comments: commentCount?.c || 0 },
        });
      }

      if (method === 'PATCH') {
        const auth = await requireUser(env, request);
        if (auth.error) return auth.error;
        if (auth.user.username.toLowerCase() !== username.toLowerCase()) return err('Not allowed', 403);
        const body = await readBody(request);
        const bio = String(body.bio ?? auth.user.bio).slice(0, 2000);
        const pfp = body.pfp ? String(body.pfp).slice(0, 400) : auth.user.pfp;
        const banner = body.banner ? String(body.banner).slice(0, 400) : auth.user.banner;
        let newName = auth.user.username;
        if (body.username != null && String(body.username).trim() !== '') {
          newName = sanitizeName(body.username);
          if (!/^[A-Za-z0-9_.\-]{3,32}$/.test(newName)) return err('Username must be 3-32 characters: letters, numbers, _ . -');
          if (newName.toLowerCase() !== auth.user.username.toLowerCase()) {
            const clash = await env.DB.prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?').bind(newName, auth.user.id).first();
            if (clash) return err('Username already taken', 409);
          }
        }
        await env.DB.prepare('UPDATE users SET username = ?, bio = ?, pfp = ?, banner = ? WHERE id = ?')
          .bind(newName, bio, pfp, banner, auth.user.id).run();
        if (newName !== auth.user.username) {
          const oldName = auth.user.username;
          await env.DB.prepare('UPDATE pastes SET author = ? WHERE author = ?').bind(newName, oldName).run();
          await env.DB.prepare('UPDATE comments SET author = ? WHERE author = ?').bind(newName, oldName).run();
          await env.DB.prepare('UPDATE forum_posts SET author = ? WHERE author = ?').bind(newName, oldName).run();
          await env.DB.prepare('UPDATE forum_comments SET author = ? WHERE author = ?').bind(newName, oldName).run();
          await env.DB.prepare('INSERT INTO name_changes (username, old_name, new_name, created_at) VALUES (?, ?, ?, ?)')
            .bind(newName, oldName, newName, Date.now()).run();
        }
        const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.user.id).first();
        return json({ ok: true, user: await publicUser(fresh, env) });
      }
    }

    // ---- username change (role-limited) ----
    const nameMatch = path.match(/^\/users\/([^/]+)\/name$/);
    if (nameMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const username = decodeURIComponent(nameMatch[1]);
      if (auth.user.username.toLowerCase() !== username.toLowerCase()) return err('Not allowed', 403);
      const role = roleOf(auth.user);
      if (role.nameChanges <= 0) return err('Your role does not allow username changes', 403);
      const used = await env.DB.prepare('SELECT COUNT(*) AS c FROM name_changes WHERE username = ?').bind(auth.user.username).first();
      if ((used?.c || 0) >= role.nameChanges) return err(`Username change limit reached (${role.nameChanges})`, 403);

      const body = await readBody(request);
      const newName = sanitizeName(body.username);
      if (newName.length < 2) return err('Username must be at least 2 characters');
      const clash = await env.DB.prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?').bind(newName, auth.user.id).first();
      if (clash) return err('Username already taken', 409);

      await env.DB.prepare('UPDATE users SET username = ? WHERE id = ?').bind(newName, auth.user.id).run();
      await env.DB.prepare('UPDATE pastes SET author = ? WHERE author = ?').bind(newName, auth.user.username).run();
      await env.DB.prepare('UPDATE comments SET author = ? WHERE author = ?').bind(newName, auth.user.username).run();
      await env.DB.prepare('INSERT INTO name_changes (username, old_name, new_name, created_at) VALUES (?, ?, ?, ?)')
        .bind(newName, auth.user.username, newName, Date.now()).run();
      const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.user.id).first();
      return json({ ok: true, user: await publicUser(fresh, env) });
    }

    // ---- self-pin (Swatted: 1 hour per day, resets 00:00 Europe/Rome) ----
    const pinMatch = path.match(/^\/pastes\/(\d+)\/pin$/);
    if (pinMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const id = Number(pinMatch[1]);
      const paste = await env.DB.prepare('SELECT * FROM pastes WHERE id = ?').bind(id).first();
      if (!paste) return err('Paste not found', 404);
      if (paste.author !== auth.user.username) return err('You can only pin your own pastes', 403);

      const role = roleOf(auth.user);
      if (!role.canPin) return err('Your role does not allow pinning', 403);

      const today = romeDayKey();
      const used = await env.DB.prepare('SELECT COUNT(*) AS c FROM self_pins WHERE username = ? AND day = ?').bind(auth.user.username, today).first();
      if ((used?.c || 0) >= 1) return err('Daily self-pin allowance used (resets at 00:00 Europe/Rome)', 429);

      await env.DB.prepare('INSERT INTO self_pins (username, paste_id, day, created_at) VALUES (?, ?, ?, ?)')
        .bind(auth.user.username, id, today, Date.now()).run();
      await env.DB.prepare('UPDATE pastes SET pinned = 1, pin_until = ? WHERE id = ?').bind(Date.now() + 3600 * 1000, id).run();
      return json({ ok: true, until: Date.now() + 3600 * 1000 });
    }

    // ---- quest rewards: buy a role with points ----
    if (path === '/upgrade/buy' && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const roleKey = String(body.role || '');
      const cost = ROLE_POINTS_COST[roleKey];
      if (!cost) return err('Invalid role');
      const me = auth.user;
      if (me.role === 'admin') return err('Admins already have full access');
      if ((ROLE_RANK[me.role] || 0) >= (ROLE_RANK[roleKey] || 0)) return err('You already own this role (or a higher one)');
      const balance = me.points || 0;
      if (balance < cost) return err('Not enough points: you have ' + balance + ', this role costs ' + cost + ' points', 403);
      const res = await env.DB.prepare('UPDATE users SET points = points - ?, role = ? WHERE id = ? AND points >= ?').bind(cost, roleKey, me.id, cost).run();
      if (!res.meta || !res.meta.changes) return err('Not enough points', 403);
      const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(me.id).first();
      return json({ ok: true, user: await publicUser(fresh, env), role: roleKey, cost, points: fresh.points || 0 });
    }

    // ---- upgrade info ----
    if (path === '/upgrade' && method === 'GET') {
      return json({ ok: true, roles: Object.entries(ROLES).map(([key, r]) => ({
        key, label: r.label, css: r.css, deletions: r.deletions, privates: r.privates,
        nameChanges: r.nameChanges, canPin: r.canPin, canGif: r.canGif,
        price: ROLE_POINTS_COST[key], cost: ROLE_POINTS_COST[key],
      })) });
    }

    // ---- media upload (profile picture / banner) ----
    if (path === '/media' && method === 'POST') {
      let auth = await requireUser(env, request);
      if (auth.error) {
        const adminAuth = await requireAdmin(env, request);
        if (adminAuth.error) return auth.error;
        auth = { user: adminAuth.user };
      }
      const body = await readBody(request);
      const kind = body.kind === 'banner' ? 'banner' : 'pfp';
      const dataUrl = String(body.data || '');
      const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
      if (!match) return err('Invalid file data');
      const mime = match[1].toLowerCase();
      if (!['image/gif', 'image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
        return err('Only GIF, PNG, JPEG or WEBP images are accepted');
      }
      const bytes = Math.floor((match[2].length * 3) / 4);
      const role = roleOf(auth.user);
      const isGif = mime === 'image/gif';
      const limit = isGif && role.canGif ? MAX_IMAGE_BYTES : 2 * 1024 * 1024;
      if (bytes > limit) {
        return err(
          isGif
            ? 'GIF uploads are limited to ' + Math.round(limit / (1024 * 1024)) + 'MB'
            : 'Image uploads are limited to ' + Math.round(limit / (1024 * 1024)) + 'MB',
          413
        );
      }

      const mediaId = 'm_' + crypto.randomUUID();
      const b64 = match[2];
      const CHUNK = 400000; // stay well under the D1 row size limit
      const chunks = [];
      for (let i = 0; i < b64.length; i += CHUNK) chunks.push(b64.slice(i, i + CHUNK));

      await env.DB.prepare('INSERT INTO media (id, username, kind, mime, size, chunks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(mediaId, auth.user.username, kind, mime, bytes, chunks.length, Date.now()).run();
      for (let i = 0; i < chunks.length; i++) {
        await env.DB.prepare('INSERT INTO media_chunks (media_id, seq, data) VALUES (?, ?, ?)').bind(mediaId, i, chunks[i]).run();
      }
      return json({ ok: true, ref: 'media:' + mediaId, size: bytes, mime });
    }

    const mediaMatch = path.match(/^\/media\/([A-Za-z0-9_-]+)$/);
    if (mediaMatch && method === 'GET') {
      const id = mediaMatch[1];
      const meta = await env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(id).first();
      if (!meta) return err('Media not found', 404);
      const rows = await env.DB.prepare('SELECT data FROM media_chunks WHERE media_id = ? ORDER BY seq ASC').bind(id).all();
      let b64 = '';
      for (const r of rows.results || []) b64 += r.data;
      let bin;
      try {
        bin = atob(b64);
      } catch {
        return err('Media could not be decoded', 500);
      }
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, {
        headers: {
          'Content-Type': meta.mime,
          'Content-Length': String(bytes.length),
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': 'https://fedwiki-forum.pages.dev',
        },
      });
    }

    // ---- forum posts GET ----
    if (path === '/forum/posts' && method === 'GET') {
      const url = new URL(request.url);
      const list = url.searchParams.get('list');
      const category = url.searchParams.get('category');
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
      const PAGE_SIZE = 25;
      const offset = (page - 1) * PAGE_SIZE;

      if (list === 'categories') {
        const CATEGORIES = ['gaming', 'breach', 'stealer'];
        const cats = [];
        for (const cat of CATEGORIES) {
          const { results } = await env.DB.prepare(
            'SELECT COUNT(*) as c FROM forum_posts WHERE category = ?'
          ).bind(cat).all();
          cats.push({ category: cat, count: results?.[0]?.c || 0 });
        }
        return json({ ok: true, categories: cats });
      }

      if (category) {
        const { results: posts } = await env.DB.prepare(
          `SELECT fp.*,
            (SELECT COUNT(*) FROM forum_comments fc WHERE fc.post_id = fp.id) AS comment_count,
            u.role AS author_role, u.banned AS author_banned
           FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author
           WHERE fp.category = ?
           ORDER BY fp.created_at DESC LIMIT ? OFFSET ?`
        ).bind(category, PAGE_SIZE, offset).all();

        const { results: countRes } = await env.DB.prepare(
          'SELECT COUNT(*) as c FROM forum_posts WHERE category = ?'
        ).bind(category).first();
        const totalPosts = countRes?.c || 0;
        const totalPages = Math.ceil(totalPosts / PAGE_SIZE);

        return json({ ok: true, posts, pagination: { page, perPage: PAGE_SIZE, total: totalPosts, totalPages } });
      }

      return err('Missing category parameter');
    }

    // ---- forum post detail GET ----
    const forumPostMatch = path.match(/^\/forum\/posts\/(\d+)$/);
    if (forumPostMatch && method === 'GET') {
      const id = Number(forumPostMatch[1]);
      const viewer = await currentUser(env, request);

      const post = await env.DB.prepare(
        `SELECT fp.*,
          (SELECT COUNT(*) FROM forum_comments fc WHERE fc.post_id = fp.id) AS comment_count,
          u.role AS author_role, u.banned AS author_banned
         FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author WHERE fp.id = ?`
      ).bind(id).first();
      if (!post) return err('Post not found', 404);

      const isAuthor = viewer && viewer.username === post.author;
      const isAdmin = viewer && viewer.role === 'admin';

      let hasCommented = false;
      if (viewer) {
        const { results } = await env.DB.prepare(
          'SELECT 1 FROM forum_comments WHERE post_id = ? AND author = ? LIMIT 1'
        ).bind(id, viewer.username).all();
        hasCommented = !!(results && results.length);
      }

      const canSeeLink = isAuthor || isAdmin || hasCommented;

      const { results: comments } = await env.DB.prepare(
        `SELECT fc.*, u.role AS author_role, u.banned AS author_banned
         FROM forum_comments fc LEFT JOIN users u ON u.username = fc.author
         WHERE fc.post_id = ? ORDER BY fc.created_at ASC`
      ).bind(id).all();

      return json({
        ok: true,
        post: { ...post, can_see_link: canSeeLink, link: canSeeLink ? post.link : null },
        comments: comments || [],
      });
    }


    // ---- forum categories summary (home panel) ----
    if (path === '/forum/categories' && method === 'GET') {
      const cats = [];
      for (const slug of ['gaming', 'breach', 'stealer']) {
        const [tc, cc, latest] = await Promise.all([
          env.DB.prepare('SELECT COUNT(*) AS c FROM forum_posts WHERE category = ?').bind(slug).first(),
          env.DB.prepare(
            `SELECT COUNT(*) AS c FROM forum_comments fc
             JOIN forum_posts fp ON fp.id = fc.post_id WHERE fp.category = ?`
          ).bind(slug).first(),
          env.DB.prepare(
            `SELECT fp.id, fp.title, fp.author, fp.created_at, u.role AS author_role
             FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author
             WHERE fp.category = ? ORDER BY fp.created_at DESC LIMIT 1`
          ).bind(slug).first(),
        ]);
        cats.push({
          slug,
          threads: tc?.c || 0,
          comments: cc?.c || 0,
          latest: latest ? { id: latest.id, title: latest.title, author: latest.author, author_role: latest.author_role, created_at: latest.created_at } : null,
        });
      }
      return json({ ok: true, categories: cats });
    }

    // ---- follows ----
    const followMatch = path.match(/^\/users\/([^/]+)\/follow$/);
    if (followMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const targetName = decodeURIComponent(followMatch[1]);
      const target = await env.DB.prepare('SELECT username FROM users WHERE lower(username) = lower(?)').bind(targetName).first();
      if (!target) return err('User not found', 404);
      if (target.username.toLowerCase() === auth.user.username.toLowerCase()) return err('You cannot follow yourself');
      const existing = await env.DB.prepare('SELECT follower FROM follows WHERE follower = ? AND following = ?')
        .bind(auth.user.username, target.username).first();
      let following;
      if (existing) {
        await env.DB.prepare('DELETE FROM follows WHERE follower = ? AND following = ?')
          .bind(auth.user.username, target.username).run();
        following = false;
      } else {
        await env.DB.prepare('INSERT INTO follows (follower, following, created_at) VALUES (?, ?, ?)')
          .bind(auth.user.username, target.username, Date.now()).run();
        following = true;
      }
      const [fr, fg] = await Promise.all([
        env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE following = ?').bind(target.username).first(),
        env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE follower = ?').bind(auth.user.username).first(),
      ]);
      return json({ ok: true, following, followers: fr?.c || 0, followingCount: fg?.c || 0 });
    }

    const followsListMatch = path.match(/^\/users\/([^/]+)\/follows$/);
    if (followsListMatch && method === 'GET') {
      const targetName = decodeURIComponent(followsListMatch[1]);
      const target = await env.DB.prepare('SELECT username FROM users WHERE lower(username) = lower(?)').bind(targetName).first();
      if (!target) return err('User not found', 404);
      const type = url.searchParams.get('type') === 'following' ? 'following' : 'followers';
      const { results } = type === 'followers'
        ? await env.DB.prepare(
            `SELECT u.username, u.role, u.pfp, u.banned, f.created_at
             FROM follows f JOIN users u ON u.username = f.follower
             WHERE f.following = ? ORDER BY f.created_at DESC LIMIT 200`
          ).bind(target.username).all()
        : await env.DB.prepare(
            `SELECT u.username, u.role, u.pfp, u.banned, f.created_at
             FROM follows f JOIN users u ON u.username = f.following
             WHERE f.follower = ? ORDER BY f.created_at DESC LIMIT 200`
          ).bind(target.username).all();
      return json({
        ok: true, type,
        users: (results || []).map((u) => ({ username: u.username, role: u.role, pfp: mediaUrl(u.pfp), banned: !!u.banned, created_at: u.created_at })),
      });
    }

    // ---- services marketplace ----
    const SVC_CURRENCIES = ['EUR', 'USD', 'GBP'];

    function shapeService(s) {
      return {
        id: s.id, seller: s.seller, seller_role: s.seller_role || 'member', seller_banned: !!s.seller_banned,
        title: s.title, description: s.description, price_cents: s.price_cents, price_currency: s.price_currency,
        image: mediaUrl(s.image), status: s.status, created_at: s.created_at,
        rating_avg: s.rating_avg != null ? Math.round(s.rating_avg * 10) / 10 : null,
        rating_count: s.rating_count || 0,
      };
    }

    async function loadService(env, id) {
      return env.DB.prepare(
        `SELECT s.*, u.role AS seller_role, u.banned AS seller_banned, u.pfp AS seller_pfp,
                (SELECT AVG(rating) FROM service_reviews r WHERE r.service_id = s.id) AS rating_avg,
                (SELECT COUNT(*) FROM service_reviews r WHERE r.service_id = s.id) AS rating_count
         FROM services s LEFT JOIN users u ON lower(u.username) = lower(s.seller)
         WHERE s.id = ?`
      ).bind(id).first();
    }

    async function ratingSummary(env, serviceId) {
      const { results } = await env.DB.prepare(
        'SELECT rating, COUNT(*) AS c FROM service_reviews WHERE service_id = ? GROUP BY rating'
      ).bind(serviceId).all();
      const dist = [0, 0, 0, 0, 0, 0];
      let total = 0, sum = 0;
      for (const r of results || []) { dist[r.rating] = r.c; total += r.c; sum += r.rating * r.c; }
      return { avg: total ? Math.round((sum / total) * 10) / 10 : null, count: total, dist: dist.slice(1) };
    }

    function parsePrice(body) {
      const raw = parseFloat(body.price != null ? body.price : (body.price_cents != null ? body.price_cents / 100 : 0));
      if (!isFinite(raw) || raw <= 0 || raw > 100000) return null;
      return Math.round(raw * 100);
    }

    if (path === '/services' && method === 'GET') {
      const viewer = await currentUser(env, request);
      const isAdmin = !!(viewer && viewer.role === 'admin');
      const sellerQ = (url.searchParams.get('seller') || '').trim();
      const q = (url.searchParams.get('q') || '').trim();
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
      const perPage = Math.min(24, Math.max(1, parseInt(url.searchParams.get('perPage') || '12', 10) || 12));
      let sql =
        `SELECT s.*, u.role AS seller_role, u.banned AS seller_banned,
                (SELECT AVG(rating) FROM service_reviews r WHERE r.service_id = s.id) AS rating_avg,
                (SELECT COUNT(*) FROM service_reviews r WHERE r.service_id = s.id) AS rating_count
         FROM services s LEFT JOIN users u ON lower(u.username) = lower(s.seller)`;
      const where = [];
      const binds = [];
      if (!isAdmin) where.push(`s.status = 'active'`);
      if (sellerQ) { where.push('lower(s.seller) = lower(?)'); binds.push(sellerQ); }
      if (q) { where.push('(lower(s.title) LIKE ? OR lower(s.description) LIKE ?)'); binds.push('%' + q.toLowerCase() + '%', '%' + q.toLowerCase() + '%'); }
      if (where.length) sql += ' WHERE ' + where.join(' AND ');
      sql += ' ORDER BY s.created_at DESC LIMIT ? OFFSET ?';
      binds.push(perPage, (page - 1) * perPage);
      const { results } = await env.DB.prepare(sql).bind(...binds).all();
      return json({ ok: true, services: (results || []).map(shapeService), page, perPage });
    }

    if (path === '/services' && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const title = String(body.title || '').trim().slice(0, 120);
      const description = String(body.description || '').trim().slice(0, 4000);
      if (title.length < 3) return err('Service name must be at least 3 characters');
      if (!description) return err('Description is required');
      const priceCents = parsePrice(body);
      if (priceCents == null) return err('Enter a valid price greater than 0');
      const currency = SVC_CURRENCIES.includes(String(body.currency || 'EUR').toUpperCase())
        ? String(body.currency || 'EUR').toUpperCase() : 'EUR';
      const image = String(body.image || '').slice(0, 400);
      const now = Date.now();
      const res = await env.DB.prepare(
        `INSERT INTO services (seller, title, description, price_cents, price_currency, image, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
      ).bind(auth.user.username, title, description, priceCents, currency, image, now).run();
      const id = res.meta && res.meta.last_row_id;
      const svc = id ? await loadService(env, id) : null;
      return json({ ok: true, service: svc ? shapeService(svc) : null });
    }

    const svcMatch = path.match(/^\/services\/(\d+)$/);
    const svcReviewsMatch = path.match(/^\/services\/(\d+)\/reviews$/);
    const svcCommentsMatch = path.match(/^\/services\/(\d+)\/comments$/);
    const svcCommentDelMatch = path.match(/^\/services\/(\d+)\/comments\/(\d+)$/);
    const svcBuyMatch = path.match(/^\/services\/(\d+)\/buy$/);

    if (svcMatch && method === 'GET') {
      const svc = await loadService(env, Number(svcMatch[1]));
      if (!svc) return err('Service not found', 404);
      const viewer = await currentUser(env, request);
      const isAdmin = !!(viewer && viewer.role === 'admin');
      if (svc.status !== 'active' && !isAdmin && (!viewer || viewer.username !== svc.seller)) return err('Service not found', 404);
      const [reviewsRes, commentsRes, summary, sellerRow] = await Promise.all([
        env.DB.prepare(
          `SELECT r.*, u.role AS author_role, u.banned AS author_banned
           FROM service_reviews r LEFT JOIN users u ON u.username = r.author
           WHERE r.service_id = ? ORDER BY r.created_at DESC LIMIT 100`
        ).bind(svc.id).all(),
        env.DB.prepare(
          `SELECT c.*, u.role AS author_role, u.banned AS author_banned
           FROM service_comments c LEFT JOIN users u ON u.username = c.author
           WHERE c.service_id = ? ORDER BY c.created_at ASC LIMIT 200`
        ).bind(svc.id).all(),
        ratingSummary(env, svc.id),
        env.DB.prepare('SELECT username, role, pfp, points, created_at, banned FROM users WHERE lower(username) = lower(?)').bind(svc.seller).first(),
      ]);
      return json({
        ok: true,
        service: shapeService(svc),
        seller: sellerRow ? { username: sellerRow.username, role: sellerRow.role, pfp: mediaUrl(sellerRow.pfp), points: sellerRow.points || 0, created_at: sellerRow.created_at, banned: !!sellerRow.banned } : null,
        rating: summary,
        reviews: reviewsRes.results || [],
        comments: commentsRes.results || [],
        paymentsConfigured: !!env.STRIPE_SECRET_KEY,
      });
    }

    if (svcMatch && method === 'PATCH') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const svc = await loadService(env, Number(svcMatch[1]));
      if (!svc) return err('Service not found', 404);
      if (auth.user.username !== svc.seller && auth.user.role !== 'admin') return err('Not allowed', 403);
      const body = await readBody(request);
      const title = body.title != null ? String(body.title).trim().slice(0, 120) : svc.title;
      const description = body.description != null ? String(body.description).trim().slice(0, 4000) : svc.description;
      if (title.length < 3) return err('Service name must be at least 3 characters');
      if (!description) return err('Description is required');
      let priceCents = svc.price_cents;
      if (body.price != null || body.price_cents != null) {
        priceCents = parsePrice(body);
        if (priceCents == null) return err('Enter a valid price greater than 0');
      }
      const currency = body.currency && SVC_CURRENCIES.includes(String(body.currency).toUpperCase())
        ? String(body.currency).toUpperCase() : svc.price_currency;
      const image = body.image != null ? String(body.image).slice(0, 400) : svc.image;
      const status = body.status === 'hidden' || body.status === 'active' ? body.status : svc.status;
      await env.DB.prepare(
        'UPDATE services SET title = ?, description = ?, price_cents = ?, price_currency = ?, image = ?, status = ? WHERE id = ?'
      ).bind(title, description, priceCents, currency, image, status, svc.id).run();
      const fresh = await loadService(env, svc.id);
      return json({ ok: true, service: fresh ? shapeService(fresh) : null });
    }

    if (svcMatch && method === 'DELETE') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const svc = await loadService(env, Number(svcMatch[1]));
      if (!svc) return err('Service not found', 404);
      if (auth.user.username !== svc.seller && auth.user.role !== 'admin') return err('Not allowed', 403);
      await env.DB.prepare('DELETE FROM service_reviews WHERE service_id = ?').bind(svc.id).run();
      await env.DB.prepare('DELETE FROM service_comments WHERE service_id = ?').bind(svc.id).run();
      await env.DB.prepare('DELETE FROM services WHERE id = ?').bind(svc.id).run();
      return json({ ok: true });
    }

    if (svcReviewsMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const svc = await loadService(env, Number(svcReviewsMatch[1]));
      if (!svc || svc.status !== 'active') return err('Service not found', 404);
      if (auth.user.username.toLowerCase() === svc.seller.toLowerCase()) return err('You cannot review your own service', 403);
      const body = await readBody(request);
      const rating = parseInt(body.rating, 10);
      if (!isFinite(rating) || rating < 1 || rating > 5) return err('Pick a star rating from 1 to 5');
      const reviewBody = String(body.body || '').trim().slice(0, 2000);
      const now = Date.now();
      await env.DB.prepare(
        `INSERT INTO service_reviews (service_id, author, rating, body, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(service_id, author) DO UPDATE SET rating = excluded.rating, body = excluded.body, created_at = excluded.created_at`
      ).bind(svc.id, auth.user.username, rating, reviewBody, now).run();
      const summary = await ratingSummary(env, svc.id);
      return json({ ok: true, rating: summary });
    }

    if (svcReviewsMatch && method === 'DELETE') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      await env.DB.prepare('DELETE FROM service_reviews WHERE service_id = ? AND author = ?')
        .bind(Number(svcReviewsMatch[1]), auth.user.username).run();
      const summary = await ratingSummary(env, Number(svcReviewsMatch[1]));
      return json({ ok: true, rating: summary });
    }

    if (svcCommentsMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const svc = await loadService(env, Number(svcCommentsMatch[1]));
      if (!svc || svc.status !== 'active') return err('Service not found', 404);
      const body = await readBody(request);
      const text = String(body.body || '').trim().slice(0, 1000);
      if (!text) return err('Comment cannot be empty');
      const now = Date.now();
      const res = await env.DB.prepare(
        'INSERT INTO service_comments (service_id, author, body, created_at) VALUES (?, ?, ?, ?)'
      ).bind(svc.id, auth.user.username, text, now).run();
      const id = res.meta && res.meta.last_row_id;
      const row = id
        ? await env.DB.prepare(
            `SELECT c.*, u.role AS author_role, u.banned AS author_banned
             FROM service_comments c LEFT JOIN users u ON u.username = c.author WHERE c.id = ?`
          ).bind(id).first()
        : null;
      return json({ ok: true, comment: row });
    }

    if (svcCommentDelMatch && method === 'DELETE') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const cid = Number(svcCommentDelMatch[2]);
      const row = await env.DB.prepare('SELECT author FROM service_comments WHERE id = ?').bind(cid).first();
      if (!row) return err('Comment not found', 404);
      if (row.author !== auth.user.username && auth.user.role !== 'admin') return err('Not allowed', 403);
      await env.DB.prepare('DELETE FROM service_comments WHERE id = ?').bind(cid).run();
      return json({ ok: true });
    }

    // ---- purchase via Stripe Checkout (real money to the seller) ----
    // Requires env vars: STRIPE_SECRET_KEY (+ STRIPE_WEBHOOK_SECRET for the
    // webhook). Without them the buy button reports that payments are not
    // configured instead of pretending a purchase happened.
    if (svcBuyMatch && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const svc = await loadService(env, Number(svcBuyMatch[1]));
      if (!svc || svc.status !== 'active') return err('Service not found', 404);
      if (auth.user.username.toLowerCase() === svc.seller.toLowerCase()) return err('You cannot buy your own service', 403);
      if (!env.STRIPE_SECRET_KEY) {
        return err('Payments are not configured yet. The admin must connect Stripe to enable checkout.', 503);
      }
      const origin = new URL(request.url).origin;
      const now = Date.now();
      const ins = await env.DB.prepare(
        `INSERT INTO orders (service_id, buyer, seller, amount_cents, currency, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`
      ).bind(svc.id, auth.user.username, svc.seller, svc.price_cents, svc.price_currency.toLowerCase(), now).run();
      const orderId = ins.meta && ins.meta.last_row_id;
      const form = new URLSearchParams();
      form.set('mode', 'payment');
      form.set('success_url', origin + '/services/' + svc.id + '/success');
      form.set('cancel_url', origin + '/services/' + svc.id);
      form.set('client_reference_id', String(orderId));
      form.set('line_items[0][quantity]', '1');
      form.set('line_items[0][price_data][currency]', svc.price_currency.toLowerCase());
      form.set('line_items[0][price_data][unit_amount]', String(svc.price_cents));
      form.set('line_items[0][price_data][product_data][name]', svc.title.slice(0, 120));
      form.set('metadata[order_id]', String(orderId));
      form.set('metadata[service_id]', String(svc.id));
      form.set('metadata[buyer]', auth.user.username);
      form.set('metadata[seller]', svc.seller);
      let resp;
      try {
        resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + env.STRIPE_SECRET_KEY,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        });
      } catch (e) {
        return err('Payment provider unreachable. Please try again later.', 502);
      }
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || !data.url) {
        return err('Stripe rejected the checkout session. Please try again later.', 502);
      }
      await env.DB.prepare('UPDATE orders SET stripe_session_id = ? WHERE id = ?').bind(data.id, orderId).run();
      return json({ ok: true, url: data.url, orderId });
    }

    if (path === '/payments/stripe/webhook' && method === 'POST') {
      if (!env.STRIPE_WEBHOOK_SECRET) return err('Webhook not configured', 503);
      const raw = await request.text();
      const sigHeader = request.headers.get('stripe-signature') || '';
      const parts = {};
      for (const kv of sigHeader.split(',')) {
        const i = kv.indexOf('=');
        if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
      }
      if (!parts.t || !parts.v1) return err('Invalid signature', 400);
      const signedPayload = parts.t + '.' + raw;
      const key = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
      );
      const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
      const expected = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, '0')).join('');
      let valid = expected.length === parts.v1.length;
      if (valid) {
        let diff = 0;
        for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ parts.v1.charCodeAt(i);
        valid = diff === 0;
      }
      if (!valid) return err('Invalid signature', 400);
      let evt;
      try { evt = JSON.parse(raw); } catch { return err('Bad payload', 400); }
      if (evt && evt.type === 'checkout.session.completed' && evt.data && evt.data.object) {
        const sess = evt.data.object;
        const orderId = parseInt(sess.client_reference_id || (sess.metadata && sess.metadata.order_id) || '', 10);
        if (isFinite(orderId)) {
          await env.DB.prepare(
            `UPDATE orders SET status = 'paid', paid_at = ?
             WHERE id = ? AND status != 'paid'`
          ).bind(Date.now(), orderId).run();
        }
      }
      return json({ ok: true, received: true });
    }

    // ---- stats ----
    if (path === '/stats' && method === 'GET') {
      const [users, pastes, forumPosts, oldest, commentsTotal, newest] = await Promise.all([
        env.DB.prepare('SELECT COUNT(*) as c FROM users').first(),
        env.DB.prepare('SELECT COUNT(*) as c FROM pastes WHERE is_private = 0').first(),
        env.DB.prepare('SELECT COUNT(*) as c FROM forum_posts').first(),
        env.DB.prepare('SELECT MIN(created_at) as t FROM users').first(),
        env.DB.prepare('SELECT COUNT(*) as c FROM comments').first(),
        env.DB.prepare('SELECT username, role, created_at FROM users ORDER BY created_at DESC, id DESC LIMIT 1').first(),
      ]);
      return json({
        ok: true,
        users: users?.c || 0,
        pastes: pastes?.c || 0,
        forum_posts: forumPosts?.c || 0,
        comments: commentsTotal?.c || 0,
        since: oldest?.t || null,
        newest: newest ? { username: newest.username, role: newest.role, created_at: newest.created_at } : null,
      });
    }

    // ---- sidebar widgets ----
    if (path === '/widgets/operatives' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT u.username, u.role, COALESCE(u.points, 0) AS points,
                (SELECT COUNT(*) FROM pastes p WHERE p.author = u.username) AS paste_count,
                (SELECT COUNT(*) FROM comments c WHERE c.author = u.username) AS comment_count,
                (SELECT COUNT(*) FROM forum_posts fp WHERE fp.author = u.username) AS forum_count
         FROM users u
         WHERE u.banned = 0
         ORDER BY COALESCE(u.points, 0) DESC, (paste_count + comment_count + forum_count) DESC, u.created_at ASC
         LIMIT 8`
      ).all();
      return json({ ok: true, operatives: results || [] });
    }

    if (path === '/widgets/recent-users' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT username, role, banned, created_at FROM users
         WHERE banned = 0
         ORDER BY created_at DESC, id DESC LIMIT 8`
      ).all();
      return json({ ok: true, users: results || [] });
    }

    if (path === '/widgets/dispatches' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT fp.id, fp.title, fp.author, fp.category, fp.created_at,
                u.role AS author_role, u.banned AS author_banned,
                (SELECT COUNT(*) FROM forum_comments fc WHERE fc.post_id = fp.id) AS comment_count
         FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author
         ORDER BY fp.created_at DESC LIMIT 8`
      ).all();
      return json({ ok: true, dispatches: results || [] });
    }

    // ---- global live chat ----
    // 2-hour reset: messages are visible only from the start of the current
    // UTC 2-hour block (timestamp >= now - (now % 7200000)).
    const CHAT_BLOCK_MS = 2 * 60 * 60 * 1000; // 7,200,000 ms

    function chatBlockStart(now = Date.now()) {
      return now - (now % CHAT_BLOCK_MS);
    }

    if (path === '/chat/messages' && method === 'GET') {
      const since = chatBlockStart();
      const { results } = await env.DB.prepare(
        `SELECT id, user_id, username, role, message, timestamp
         FROM chat_messages
         WHERE timestamp >= ?
         ORDER BY timestamp ASC
         LIMIT 200`
      ).bind(since).all();
      return json({ ok: true, messages: results || [], blockStart: since });
    }

    if (path === '/chat/messages' && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const message = String(body.message || '').trim().slice(0, 500);
      if (!message) return err('Message cannot be empty');
      const now = Date.now();
      const res = await env.DB.prepare(
        `INSERT INTO chat_messages (user_id, username, role, message, timestamp)
         VALUES (?, ?, ?, ?, ?)`
      ).bind(auth.user.id, auth.user.username, auth.user.role || 'member', message, now).run();
      const id = res.meta && res.meta.last_row_id ? res.meta.last_row_id : null;
      const inserted = id
        ? await env.DB.prepare(
            `SELECT id, user_id, username, role, message, timestamp FROM chat_messages WHERE id = ?`
          ).bind(id).first()
        : null;
      return json({ ok: true, message: inserted || null });
    }

    // ---- forum posts ----
    if (path === '/forum/posts' && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const category = String(body.category || '');
      const VALID_CATEGORIES = ['gaming', 'breach', 'stealer'];
      if (!VALID_CATEGORIES.includes(category)) return err('Invalid category');
      const title = String(body.title || '').trim().slice(0, 200);
      const description = String(body.description || '').slice(0, 5000);
      const link = String(body.link || '').trim();
      if (!title) return err('Title is required');
      if (!description) return err('Description is required');
      if (!link) return err('Link is required');

      const created = Date.now();
      const res = await env.DB.prepare(
        `INSERT INTO forum_posts (author, category, title, description, link, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(auth.user.username, category, title, description, link, created).run();

      await awardPoints(env, auth.user.username, 2);
      const post = await env.DB.prepare('SELECT * FROM forum_posts WHERE id = ?').bind(res.meta.last_row_id).first();
      const meAfterThread = await env.DB.prepare('SELECT points FROM users WHERE id = ?').bind(auth.user.id).first();
      return json({ ok: true, post, pointsEarned: 2, points: meAfterThread?.points || 0 });
    }

    // ---- forum comments ----
    if (path === '/forum/comments' && method === 'POST') {
      const auth = await requireUser(env, request);
      if (auth.error) return auth.error;
      const body = await readBody(request);
      const postId = Number(body.post_id);
      const content = String(body.content || '').trim().slice(0, 5000);
      if (!postId) return err('Post ID is required');
      if (!content) return err('Comment cannot be empty');

      const post = await env.DB.prepare('SELECT * FROM forum_posts WHERE id = ?').bind(postId).first();
      if (!post) return err('Post not found', 404);

      await env.DB.prepare(
        'INSERT INTO forum_comments (post_id, author, content, created_at) VALUES (?, ?, ?, ?)'
      ).bind(postId, auth.user.username, content, Date.now()).run();
      if (post.author !== auth.user.username) await awardPoints(env, post.author, 1);

      return json({ ok: true });
    }

    // ---- admin ----
    if (path.startsWith('/admin')) {
      const auth = await requireAdmin(env, request);
      if (auth.error) return auth.error;

      if (path === '/admin/users' && method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT id, username, password, role, pfp, banner, bio, banned, ip_address, created_at,
                  (SELECT COUNT(*) FROM pastes WHERE author = users.username) AS paste_count
           FROM users ORDER BY created_at DESC`
        ).all();
        return json({ ok: true, users: results.map((u) => ({ ...u, banned: !!u.banned, roleInfo: roleOf(u) })) });
      }

      if (path === '/admin/roles' && method === 'GET') {
        const auth = await requireAdmin(env, request);
        if (auth.error) return auth.error;
        return json({ ok: true, roles: Object.entries(ROLES).map(([key, r]) => ({
          key, label: r.label, css: r.css, deletions: r.deletions, privates: r.privates,
          nameChanges: r.nameChanges, canPin: r.canPin, canGif: r.canGif,
          price: ROLE_POINTS_COST[key], cost: ROLE_POINTS_COST[key],
        })) });
      }

      const adminUserMatch = path.match(/^\/admin\/users\/([^/]+)\/(ban|role|unban)$/);
      if (adminUserMatch && method === 'POST') {
        const username = decodeURIComponent(adminUserMatch[1]);
        const action = adminUserMatch[2];
        const body = await readBody(request);

        // Prevent admin self-ban
        if (username.toLowerCase() === ADMIN_USER.toLowerCase() && (action === 'ban' || action === 'unban')) {
          return err('Cannot ban/unban the admin account', 403);
        }

        if (action === 'ban' || action === 'unban') {
          const banned = action === 'ban' ? 1 : 0;
          const target = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').bind(username).first();
          if (!target) return err('User not found', 404);
          await env.DB.prepare('UPDATE users SET banned = ? WHERE id = ?').bind(banned, target.id).run();
          if (banned) await env.DB.prepare('UPDATE users SET token = NULL WHERE id = ?').bind(target.id).run();
          return json({ ok: true, banned: !!banned });
        }

        if (action === 'role') {
          const role = String(body.role || 'member');
          if (!['member', 'officer', 'fedded', 'swatted', 'admin'].includes(role)) return err('Invalid role');
          const target = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').bind(username).first();
          if (!target) return err('User not found', 404);
          await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(role, target.id).run();
          return json({ ok: true, role });
        }
      }

      if (path === '/admin/pastes' && method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT p.id, p.title, p.author, p.views, p.comment_count, p.is_private, p.one_time,
                  p.pinned, p.pin_until, p.created_at,
                  u.role AS author_role, u.banned AS author_banned
           FROM pastes p LEFT JOIN users u ON u.username = p.author
           ORDER BY p.created_at DESC LIMIT 300`
        ).all();
        return json({ ok: true, pastes: results.map(shapePaste) });
      }

      // Admin forum posts
      if (path === '/admin/forum-posts' && method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT fp.id, fp.category, fp.title, fp.author, fp.created_at,
                  u.role AS author_role, u.banned AS author_banned,
                  (SELECT COUNT(*) FROM forum_comments fc WHERE fc.post_id = fp.id) AS comment_count
           FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author
           ORDER BY fp.created_at DESC LIMIT 300`
        ).all();
        return json({ ok: true, posts: results });
      }

      const adminForumPostMatch = path.match(/^\/admin\/forum-posts\/(\d+)\/delete$/);
      if (adminForumPostMatch && method === 'POST') {
        const id = Number(adminForumPostMatch[1]);
        await env.DB.prepare('DELETE FROM forum_comments WHERE post_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM forum_posts WHERE id = ?').bind(id).run();
        return json({ ok: true });
      }

      const adminPasteMatch = path.match(/^\/admin\/pastes\/(\d+)\/(delete|pin)$/);
      if (adminPasteMatch && method === 'POST') {
        const id = Number(adminPasteMatch[1]);
        const action = adminPasteMatch[2];
        if (action === 'delete') {
          await env.DB.prepare('DELETE FROM comments WHERE paste_id = ?').bind(id).run();
          await env.DB.prepare('DELETE FROM pastes WHERE id = ?').bind(id).run();
          return json({ ok: true });
        }
        if (action === 'pin') {
          const body = await readBody(request);
          await env.DB.prepare('UPDATE pastes SET pinned = ? WHERE id = ?').bind(body.pinned ? 1 : 0, id).run();
          return json({ ok: true });
        }
      }

      // Admin ad slots management
      if (path === '/admin/ads' && method === 'GET') {
        const { results } = await env.DB.prepare('SELECT position, image_data, link_url, updated_at FROM ad_slots ORDER BY position').all();
        return json({ ok: true, ads: results });
      }

      if (path === '/admin/ads' && method === 'POST') {
        const body = await readBody(request);
        const position = body.position;
        if (!['left1', 'left2', 'right1', 'right2'].includes(position)) return err('Invalid position');
        const imageData = body.image_data || '';
        const linkUrl = body.link_url || '';
        await env.DB.prepare(
          `INSERT INTO ad_slots (position, image_data, link_url, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(position) DO UPDATE SET image_data=?, link_url=?, updated_at=?`
        ).bind(position, imageData, linkUrl, Date.now(), imageData, linkUrl, Date.now()).run();
        return json({ ok: true });
      }
    }

    return err('Unknown endpoint: ' + method + ' ' + path, 404);
  } catch (e) {
    return json({ ok: false, error: 'Server error: ' + (e && e.message ? e.message : String(e)) }, 500);
  }
}

// ---------------------------------------------------------------- shaping

function shapePaste(p, now = Date.now()) {
  if (!p) return null;
  const pinned = !!p.pinned && (!p.pin_until || p.pin_until > now);
  return {
    id: p.id,
    title: p.title,
    content: p.content,
    author: p.author,
    author_role: p.author_role || null,
    author_banned: !!p.author_banned,
    views: p.views || 0,
    comment_count: p.comment_count || 0,
    is_private: !!p.is_private,
    is_encrypted: !!p.is_encrypted,
    one_time: !!p.one_time,
    pinned,
    pin_until: p.pin_until || null,
    created_at: p.created_at,
  };
}

// Profile images are stored either as a plain URL or as a "media:<id>" reference.
function mediaUrl(ref) {
  const v = String(ref || '');
  if (v.indexOf('media:') === 0) return '/api/media/' + v.slice(6);
  return v || '';
}

async function publicUser(user, env) {
  if (!user) return null;
  const role = roleOf(user);
  const [deletions, privates, names] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS c FROM deletions WHERE username = ?').bind(user.username).first(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM pastes WHERE author = ? AND is_private = 1').bind(user.username).first(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM name_changes WHERE username = ?').bind(user.username).first(),
  ]);
  const pasteCount = await env.DB.prepare('SELECT COUNT(*) AS c FROM pastes WHERE author = ?').bind(user.username).first();
  let followCounts = { followers: 0, following: 0 };
  try {
    const [fr, fg] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE following = ?').bind(user.username).first(),
      env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE follower = ?').bind(user.username).first(),
    ]);
    followCounts = { followers: fr?.c || 0, following: fg?.c || 0 };
  } catch (e) { /* follows table not migrated yet */ }
  return {
    username: user.username,
    role: user.role,
    points: user.points || 0,
    roleInfo: role,
    pfp: mediaUrl(user.pfp),
    banner: mediaUrl(user.banner),
    bio: user.bio || '',
    banned: !!user.banned,
    created_at: user.created_at,
    follows: followCounts,
    stats: {
      points: user.points || 0,
      pastes: pasteCount?.c || 0,
      deletions: deletions?.c || 0,
      privates: privates?.c || 0,
      nameChanges: names?.c || 0,
    },
    limits: {
      deletions: role.deletions,
      privates: role.privates,
      nameChanges: role.nameChanges,
      canPin: role.canPin,
      canGif: role.canGif,
      canUpload: true,
      maxImageBytes: MAX_IMAGE_BYTES,
    },
  };
}