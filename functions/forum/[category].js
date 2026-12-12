// Fedwiki Forum - Server-side rendered forum category (GET /forum/:category)
// Lists posts in a category with pagination. Inline new post form for logged-in users.
import { pageShell, navBar, crumbHtml } from '../../shared/shell.js';
export async function onRequest(context) {
  const { request, env, params } = context;
  const category = params.category;
  const VALID_CATEGORIES = ['gaming', 'breach', 'stealer'];
  if (!VALID_CATEGORIES.includes(category)) return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
  const PAGE_SIZE = 25;
  const offset = (page - 1) * PAGE_SIZE;

  const nav = navBar(await currentUser(env, request));
  const viewer = await currentUser(env, request);

  const CATEGORY_LABELS = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };
  const label = CATEGORY_LABELS[category];

  // Get posts with comment counts and author roles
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

  const postRows = (posts || []).map(p => (
    '<tr>' +
    '<td><a href="/forum/' + category + '/' + p.id + '" class="paste-title" data-link>' + escHtml(p.title) + '</a></td>' +
    '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
    '<td class="num">' + (p.comment_count || 0) + '</td>' +
    '<td class="date">' + fmtDate(p.created_at) + '</td>' +
    '</tr>'
  )).join('');

  // New Post button (top right) for logged-in users
  let newPostBtn = '';
  if (viewer) {
    newPostBtn = '<a href="/forum/new/' + category + '" data-link class="btn btn-green" style="float:right;margin-bottom:8px">New Post</a>';
  }

  // Inline new post form for logged-in users
  let newPostForm = '';
  if (viewer) {
    newPostForm =
      '<div class="panel" style="margin-bottom:14px;display:none" id="newPostForm">' +
      '<div class="panel-head">New Post in ' + escHtml(label) + ' <a href="#" id="cancelNewPost" class="btn btn-grey" style="float:right;font-size:10px;padding:2px 8px">Cancel</a></div>' +
      '<div class="panel-body">' +
      '<form id="forumPostForm" method="post" action="/api/forum/posts" class="form-narrow">' +
      '<input type="hidden" name="category" value="' + category + '">' +
      '<div class="form-row"><label>Title</label><input type="text" name="title" required maxlength="200" placeholder="Your post title (emojis allowed)">' + emojiRowHtml('title') + '</div>' +
      '<div class="form-row"><label>Description</label><textarea name="description" required minlength="10" placeholder="Describe what you are sharing..."></textarea>' + emojiRowHtml('description') + '</div>' +
      '<div class="form-row"><label>Link (gofile, mega, etc.)</label><input type="url" name="link" required placeholder="https://gofile.io/d/... or https://mega.nz/..."></div>' +
      '<div class="btn-row"><button class="btn btn-green" type="submit">Create Post</button></div>' +
      '</form>' +
      '</div></div>';
  } else {
    newPostForm = '<p class="small" style="margin-bottom:10px"><a href="/login" data-link>Log in</a> to create a post.</p>';
  }

  const body =
    newPostBtn +
    '<div style="clear:both"></div>' +
    newPostForm +
    '<table class="raw"><thead><tr><th>Title</th><th class="author">Author</th><th class="num">Replies</th><th class="date">Date</th></tr></thead><tbody>' +
    (postRows || '<tr class="empty-row"><td colspan="4">No posts in this category yet.</td></tr>') +
    '</tbody></table>' +
    renderPagination(page, totalPages) +
    // Client-side toggle for new post form
    '<script>' +
    'document.addEventListener("DOMContentLoaded", function() {' +
    '  var newPostLink = document.querySelector(\'a[href="/forum/new/' + category + '"]\');' +
    '  var newPostFormEl = document.getElementById("newPostForm");' +
    '  var cancelBtn = document.getElementById("cancelNewPost");' +
    '  if (newPostLink && newPostFormEl) {' +
    '    newPostLink.addEventListener("click", function(e) { e.preventDefault(); newPostFormEl.style.display = "block"; newPostLink.style.display = "none"; });' +
    '  }' +
    '  if (cancelBtn && newPostFormEl && newPostLink) {' +
    '    cancelBtn.addEventListener("click", function(e) { e.preventDefault(); newPostFormEl.style.display = "none"; newPostLink.style.display = "block"; });' +
    '  }' +
    '  document.querySelectorAll(".emoji-btn").forEach(function(b) { b.addEventListener("click", function() { var t = document.querySelector("[name=" + b.getAttribute("data-target") + "]"); if (t) { t.focus(); t.value += b.textContent; } }); });' +
    '  var postForm = document.getElementById("forumPostForm");' +
    '  if (postForm) postForm.addEventListener("submit", function(e) {' +
    '    e.preventDefault();' +
    '    var fd = new FormData(postForm); var body = {}; fd.forEach(function(v, k) { body[k] = v; });' +
    '    fetch("/api/forum/posts", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) })' +
    '      .then(function(r) { return r.json(); })' +
    '      .then(function(r) { if (r.ok) { window.location.reload(); } else { alert(r.error || "Failed to create post"); } })' +
    '      .catch(function() { alert("Failed to create post"); });' +
    '  });' +
    '});' +
    '</script>';

  return new Response(pageShell('Forum / ' + escHtml(label), nav, body, crumbHtml([{ label: 'Forum', url: '/forum' }, { label: label }])), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// ---------------- shared helpers ----------------
function escHtml(s){const ENT={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"};return String(s==null?'':s).replace(/[&<>"']/g,c=>ENT[c]);}
function fmtDate(ms){if(!ms)return'-';const d=new Date(Number(ms));if(isNaN(d.getTime()))return'-';const p=n=>(n<10?'0':'')+n;return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function roleBadge(role){if(!role||role==='member')return'';const L={officer:'Officer',fedded:'Fedded',swatted:'Swatted',admin:'Admin'};return' <span class="role-tag role-'+escHtml(role)+'">'+escHtml(L[role]||role)+'</span>';}
function userNameCell(username,role,banned){const cls=banned?'username-banned':'username';return'<span class="'+cls+'"><a href="/user/'+encodeURIComponent(username)+'">'+escHtml(username)+'</a></span>'+roleBadge(role);}
function mediaUrl(ref){const v=String(ref||'');return v.indexOf('media:')===0?'/api/media/'+v.slice(6):(v||'');}
async function currentUser(env,request){const cookie=request.headers.get('cookie')||'';const m=cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);if(!m)return null;const res=await env.DB.prepare('SELECT * FROM users WHERE token=?').bind(decodeURIComponent(m[1])).first();if(!res||res.banned)return null;return res;}
function renderPagination(page,totalPages){if(totalPages<=1)return'';const links=[];if(totalPages<=10){for(let i=1;i<=totalPages;i++)links.push(i);}else{links.push(1);if(page>3)links.push('...');const s=Math.max(2,page-2),e=Math.min(totalPages-1,page+2);for(let i=s;i<=e;i++)links.push(i);if(page<totalPages-2)links.push('...');links.push(totalPages);}let h='<div class="pagination">';h+='<a href="?page='+(page-1)+'" class="'+(page<=1?'disabled':'')+'">« Prev</a>';for(let i=0;i<links.length;i++){const p=links[i];if(p==='...')h+='<span class="disabled">…</span>';else if(p===page)h+='<span class="current">'+p+'</span>';else h+='<a href="?page='+p+'">'+p+'</a>';}h+='<a href="?page='+(page+1)+'" class="'+(page>=totalPages?'disabled':'')+'">Next »</a></div>';return h;}

function emojiRowHtml(target){const E=['🔥','💀','👑','☠️','💎','🎮','🧲','📦','🔑','🛡️','⚡','🚀'];return '<div class="emoji-row">'+E.map(function(e){return '<button type="button" class="emoji-btn" data-target="'+target+'">'+e+'</button>';}).join('')+'</div>';}
