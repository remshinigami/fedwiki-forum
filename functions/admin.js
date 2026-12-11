// Fedwiki Forum - Server-side rendered admin panel (GET /admin)
// Non-admin visitors receive a 404. Admins (authenticated via fw_token cookie)
// get a read/write dashboard whose forms POST to the JSON API and are
// authenticated automatically by the browser-sent cookie.
export async function onRequest(context) {
  const { request, env } = context;
  const user = await currentUser(env, request);
  if (!user || user.role !== 'admin') return new Response('Not found', { status: 404 });

  const nav = await renderNav(env, request);
  const { results: users } = await env.DB.prepare(
    `SELECT id, username, role, banned, (SELECT COUNT(*) FROM pastes WHERE author = users.username) AS paste_count
     FROM users ORDER BY created_at DESC`
  ).all();
  const { results: pastes } = await env.DB.prepare(
    `SELECT p.id, p.title, p.author, p.is_private, p.pinned, p.created_at FROM pastes p ORDER BY p.created_at DESC LIMIT 200`
  ).all();
  const { results: forumPosts } = await env.DB.prepare(
    `SELECT fp.id, fp.category, fp.title, fp.author, fp.created_at,
            u.role AS author_role, u.banned AS author_banned,
            (SELECT COUNT(*) FROM forum_comments fc WHERE fc.post_id = fp.id) AS comment_count
     FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author
     ORDER BY fp.created_at DESC LIMIT 200`
  ).all();
  const { results: ads } = await env.DB.prepare('SELECT position, image_data, link_url FROM ad_slots ORDER BY position').all();
  const adByPos = { left1: null, left2: null, right1: null, right2: null };
  for (const a of ads || []) adByPos[a.position] = a;

  const userRows = (users || []).map(u => {
    const banned = !!u.banned;
    return (
      '<tr>' +
      '<td class="author">'+escHtml(u.username)+'</td>' +
      '<td>'+roleBadge(u.role)+'</td>' +
      '<td class="num">'+(banned?'<span style="color:var(--red)">banned</span>':'-')+'</td>' +
      '<td class="num">'+(u.paste_count||0)+'</td>' +
      '<td class="actions">' +
      '<form method="post" action="/api/admin/users/'+encodeURIComponent(u.username)+'/'+(banned?'unban':'ban')+'" style="display:inline"><button class="btn btn-'+(banned?'green':'red')+'" style="padding:2px 8px;font-size:10px">'+(banned?'Unban':'Ban')+'</button></form> ' +
      '<form method="post" action="/api/admin/users/'+encodeURIComponent(u.username)+'/role" style="display:inline;margin-top:4px">' +
      '<select name="role" style="font-size:10px;padding:2px"><option value="member" '+(u.role==='member'?'selected':'')+'>member</option><option value="officer" '+(u.role==='officer'?'selected':'')+'>officer</option><option value="fedded" '+(u.role==='fedded'?'selected':'')+'>fedded</option><option value="swatted" '+(u.role==='swatted'?'selected':'')+'>swatted</option><option value="admin" '+(u.role==='admin'?'selected':'')+'>admin</option></select> ' +
      '<button class="btn" style="padding:2px 8px;font-size:10px">Set role</button></form>' +
      '</td></tr>'
    );
  }).join('');

  const pasteRows = (pastes || []).map(p => (
    '<tr>' +
    '<td class="num">'+p.id+'</td>' +
    '<td><a href="/paste/'+p.id+'">'+escHtml(p.title)+'</a></td>' +
    '<td class="author">'+escHtml(p.author)+'</td>' +
    '<td class="num">'+(p.is_private?'private':'public')+'</td>' +
    '<td class="num">'+(p.pinned?'pinned':'-')+'</td>' +
    '<td class="actions">' +
    '<form method="post" action="/api/admin/pastes/'+p.id+'/delete" style="display:inline"><button class="btn btn-red" style="padding:2px 8px;font-size:10px">Delete</button></form> ' +
    '<form method="post" action="/api/admin/pastes/'+p.id+'/pin" style="display:inline"><input name="pinned" value="1" style="display:none"><button class="btn" style="padding:2px 8px;font-size:10px">Pin</button></form>' +
    '</td></tr>'
  )).join('');

  const forumPostRows = (forumPosts || []).map(p => (
    '<tr>' +
    '<td class="num">'+p.id+'</td>' +
    '<td>'+escHtml(p.category)+'</td>' +
    '<td><a href="/forum/'+p.category+'/'+p.id+'">'+escHtml(p.title)+'</a></td>' +
    '<td class="author">'+userNameCell(p.author, p.author_role, p.author_banned)+'</td>' +
    '<td class="date">'+fmtDate(p.created_at)+'</td>' +
    '<td class="num">'+(p.comment_count||0)+'</td>' +
    '<td class="actions">' +
    '<form method="post" action="/api/admin/forum-posts/'+p.id+'/delete" style="display:inline" onsubmit="return confirm(\'Delete this forum post?\')"><button class="btn btn-red" style="padding:2px 8px;font-size:10px">Delete</button></form>' +
    '</td></tr>'
  )).join('');

  const adRows = ['left1','left2','right1','right2'].map(pos => {
    const a = adByPos[pos];
    const image = a && a.image_data ? (a.image_data.indexOf('media:')===0 ? '/api/media/'+a.image_data.slice(6) : a.image_data) : '';
    return (
      '<div class="ad-admin-row">' +
      '<label>'+escHtml(pos)+'</label>' +
      '<form method="post" action="/api/admin/ads" style="display:flex;flex:1;gap:6px;align-items:center">' +
      '<input type="hidden" name="position" value="'+escHtml(pos)+'">' +
      '<input name="image_data" type="text" placeholder="image URL or media:<id>" value="'+escHtml(a&&a.image_data?a.image_data:'')+'">' +
      '<input name="link_url" type="text" placeholder="link URL" value="'+escHtml(a&&a.link_url?a.link_url:'')+'">' +
      '<button class="btn btn-green" style="padding:4px 10px;font-size:10px">Save</button>' +
      '</form>' +
      (image ? '<img src="'+escHtml(image)+'" class="ad-preview" alt="preview">' : '<span class="small">empty</span>') +
      '</div>'
    );
  }).join('');

  const body =
    '<h2 style="margin-bottom:8px">Admin Panel</h2>' +
    '<p class="small">Signed in as <strong>'+escHtml(user.username)+'</strong>.</p>' +
    '<h3 style="margin:14px 0 6px">Users</h3>' +
    '<table class="raw"><thead><tr><th class="author">User</th><th>Role</th><th>Status</th><th>Pastes</th><th>Actions</th></tr></thead><tbody>' +
    (userRows || '<tr class="empty-row"><td colspan="5">No users.</td></tr>') +
    '</tbody></table>' +
    '<h3 style="margin:18px 0 6px">Pastes</h3>' +
    '<table class="raw"><thead><tr><th class="num">ID</th><th>Title</th><th>Author</th><th>Type</th><th>State</th><th>Actions</th></tr></thead><tbody>' +
    (pasteRows || '<tr class="empty-row"><td colspan="6">No pastes.</td></tr>') +
    '</tbody></table>' +
    '<h3 style="margin:18px 0 6px">Forum Posts</h3>' +
    '<table class="raw"><thead><tr><th class="num">ID</th><th>Category</th><th>Title</th><th>Author</th><th>Date</th><th class="num">Replies</th><th>Actions</th></tr></thead><tbody>' +
    (forumPostRows || '<tr class="empty-row"><td colspan="7">No forum posts.</td></tr>') +
    '</tbody></table>' +
    '<h3 style="margin:18px 0 6px">Ad slots</h3>' +
    adRows +
    '<p class="small"><form method="post" action="/api/session/delete" style="display:inline"><button class="btn btn-red" style="padding:4px 10px">Logout</button></form></p>';
  return new Response(pageShell('Admin Panel', nav, body), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
// ---------------- shared helpers ----------------
function escHtml(s){const ENT={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"};return String(s==null?'':s).replace(/[&<>"']/g,c=>ENT[c]);}
function fmtDate(ms){if(!ms)return'-';const d=new Date(Number(ms));if(isNaN(d.getTime()))return'-';const p=n=>(n<10?'0':'')+n;return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function roleBadge(role){if(!role||role==='member')return'';const L={officer:'[Officer]',fedded:'[Fedded]',swatted:'[Swatted]',admin:'[Admin]'};return' <span class="role-tag role-'+escHtml(role)+'">'+escHtml(L[role]||role)+'</span>';}
function userNameCell(username,role,banned){const cls=banned?'username-banned':'username';return'<span class="'+cls+'"><a href="/user/'+encodeURIComponent(username)+'">'+escHtml(username)+'</a></span>'+roleBadge(role);}
function mediaUrl(ref){const v=String(ref||'');return v.indexOf('media:')===0?'/api/media/'+v.slice(6):(v||'');}
async function currentUser(env,request){const cookie=request.headers.get('cookie')||'';const m=cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);if(!m)return null;const res=await env.DB.prepare('SELECT * FROM users WHERE token=?').bind(decodeURIComponent(m[1])).first();if(!res||res.banned)return null;return res;}
async function renderNav(env,request){const user=await currentUser(env,request);let account,profile;if(user){const rb=(user.role&&user.role!=='member')?' <span class="role-tag role-'+escHtml(user.role)+'">['+escHtml({officer:'Officer',fedded:'Fedded',swatted:'Swatted',admin:'Admin'}[user.role]||user.role)+']</span>':'';account='Logged in as <span class="username"><a href="/user/'+encodeURIComponent(user.username)+'">'+escHtml(user.username)+'</a></span>'+rb+' <span class="navsep">|</span> <a href="/logout">Logout</a>';profile='<a href="/user/'+encodeURIComponent(user.username)+'" class="navlink profile-link">Profile</a>';}else{account='<a href="/login">Login</a> <span class="navsep">|</span> <a href="/register">Register</a>';}const adminLink=(user&&user.role==='admin')?'<a href="/admin" class="navlink admin-link">Admin</a> <span class="navsep">|</span> ':'';return'<div class="top-bar"><div class="top-inner"><a href="/" class="top-logo"><img src="/logo.png" alt="Fedwiki Forum"></a><nav class="top-nav"><a href="/" class="navlink" style="text-decoration:none;color:inherit">Home</a> <a href="/pastes" class="navlink">Pastes</a> <a href="/forum" class="navlink">Forum</a> <a href="/users" class="navlink">Users</a> <a href="/upgrade" class="navlink">Upgrade</a> <a href="/tos" class="navlink">Terms of Service</a> '+profile+' '+adminLink+account+'</nav></div></div>';}
function pageShell(title,nav,body){return'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escHtml(title)+' - Fedwiki Forum</title><link rel="stylesheet" href="/styles.css"></head><body>'+nav+'<div class="page"><aside class="ad-sidebar left" id="adLeft"><div class="ad-slot" id="adLeft1" data-position="left1"></div><div class="ad-slot" id="adLeft2" data-position="left2"></div></aside><main id="view" class="content"><div class="panel"><div class="panel-head">'+escHtml(title)+'</div><div class="panel-body">'+body+'</div></div></main><aside class="ad-sidebar right" id="adRight"><div class="ad-slot" id="adRight1" data-position="right1"></div><div class="ad-slot" id="adRight2" data-position="right2"></div></aside></div><footer class="footer"><p>Fedwiki Forum &middot; <a href="/tos" class="navlink">Terms of Service</a></p></footer><script>document.addEventListener("contextmenu",e=>e.preventDefault())</script></body></html>';}
function renderPagination(page,totalPages){if(totalPages<=1)return'';const links=[];if(totalPages<=10){for(let i=1;i<=totalPages;i++)links.push(i);}else{links.push(1);if(page>3)links.push('...');const s=Math.max(2,page-2),e=Math.min(totalPages-1,page+2);for(let i=s;i<=e;i++)links.push(i);if(page<totalPages-2)links.push('...');links.push(totalPages);}let h='<div class="pagination">';h+='<a href="?page='+(page-1)+'" class="'+(page<=1?'disabled':'')+'">« Prev</a>';for(let i=0;i<links.length;i++){const p=links[i];if(p==='...')h+='<span class="disabled">…</span>';else if(p===page)h+='<span class="current">'+p+'</span>';else h+='<a href="?page='+p+'">'+p+'</a>';}h+='<a href="?page='+(page+1)+'" class="'+(page>=totalPages?'disabled':'')+'">Next »</a></div>';return h;}
