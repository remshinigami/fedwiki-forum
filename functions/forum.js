// Fedwiki Forum - Server-side rendered forum index (GET /forum)
// Lists categories with post counts.
import { pageShell, navBar, crumbHtml } from '../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const user = await currentUser(env, request);
  const nav = navBar(user);

  const CATEGORIES = [
    { key: 'gaming', label: 'Gaming', desc: 'Game releases, cracks, mods, and gaming discussion.' },
    { key: 'breach', label: 'Breach', desc: 'Data breaches, leaks, and credential dumps.' },
    { key: 'stealer', label: 'Stealer', desc: 'Stealer logs, configs, and malware discussion.' },
  ];

  // Get post counts per category
  const counts = {};
  for (const cat of CATEGORIES) {
    const { results } = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM forum_posts WHERE category = ?'
    ).bind(cat.key).all();
    counts[cat.key] = results?.[0]?.c || 0;
  }

  const catRows = CATEGORIES.map(cat => (
    '<tr>' +
    '<td class="cat-name"><a href="/forum/' + cat.key + '" data-link style="font-weight:bold;color:var(--link);">' + escHtml(cat.label) + '</a></td>' +
    '<td class="cat-desc">' + escHtml(cat.desc) + '</td>' +
    '<td class="cat-count">' + counts[cat.key] + ' posts</td>' +
    '</tr>'
  )).join('');

  let newPostBtn = '';
  let newPostForm = '';
  if (user) {
    newPostBtn = '<a href="#" id="forumIndexNewPostBtn" class="btn btn-green" style="float:right;margin-bottom:8px">New Post</a>';
    newPostForm =
      '<div class="panel" style="margin-bottom:14px;display:none" id="forumIndexNewPostForm">' +
      '<div class="panel-head">New Post <a href="#" id="cancelIndexNewPost" class="btn btn-grey" style="float:right;font-size:10px;padding:2px 8px">Cancel</a></div>' +
      '<div class="panel-body">' +
      '<form id="forumIndexPostForm" class="form-narrow">' +
      '<div class="form-row"><label>Category</label><select name="category"><option value="gaming">Gaming</option><option value="breach">Breach</option><option value="stealer">Stealer</option></select></div>' +
      '<div class="form-row"><label>Title</label><input type="text" name="title" required maxlength="200" placeholder="Your post title (emojis allowed)">' + emojiRowHtml('title') + '</div>' +
      '<div class="form-row"><label>Description</label><textarea name="description" required minlength="10" placeholder="Describe what you are sharing..."></textarea>' + emojiRowHtml('description') + '</div>' +
      '<div class="form-row"><label>Link (gofile, mega, etc.)</label><input type="url" name="link" required placeholder="https://gofile.io/d/... or https://mega.nz/..."></div>' +
      '<p class="small" style="margin-bottom:10px">Note: the link stays locked until someone replies to your post.</p>' +
      '<div class="btn-row"><button class="btn btn-green" type="submit">Create Post</button></div>' +
      '</form>' +
      '</div></div>';
  } else {
    newPostForm = '<p class="small" style="margin-bottom:10px"><a href="/login">Log in</a> to create a post.</p>';
  }

  const body =
    newPostBtn +
    '<div style="clear:both"></div>' +
    newPostForm +
    '<p class="small">Forum categories. Click a category to browse posts. Logged-in users can create new posts.</p>' +
    '<table class="raw"><thead><tr><th class="cat-name">Category</th><th>Description</th><th class="cat-count">Posts</th></tr></thead><tbody>' +
    catRows +
    '</tbody></table>' +
    '<script>document.addEventListener("DOMContentLoaded", function() {  var btn = document.getElementById("forumIndexNewPostBtn");  var wrap = document.getElementById("forumIndexNewPostForm");  var cancel = document.getElementById("cancelIndexNewPost");  if (btn && wrap) btn.addEventListener("click", function(e) { e.preventDefault(); wrap.style.display = "block"; btn.style.display = "none"; });  if (cancel && wrap && btn) cancel.addEventListener("click", function(e) { e.preventDefault(); wrap.style.display = "none"; btn.style.display = "block"; });  document.querySelectorAll(".emoji-btn").forEach(function(b) { b.addEventListener("click", function() { var t = document.querySelector("[name=" + b.getAttribute("data-target") + "]"); if (t) { t.focus(); t.value += b.textContent; } }); });  var form = document.getElementById("forumIndexPostForm");  if (form) form.addEventListener("submit", function(e) {    e.preventDefault();    var fd = new FormData(form); var body = {}; fd.forEach(function(v, k) { body[k] = v; });    fetch("/api/forum/posts", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) })      .then(function(r) { return r.json(); })      .then(function(r) { if (r.ok) { window.location.href = "/forum/" + body.category; } else { alert(r.error || "Failed to create post"); } })      .catch(function() { alert("Failed to create post"); });  });});</script>';

  return new Response(pageShell('Forum', nav, body, crumbHtml([{ label: 'Forum' }])), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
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
