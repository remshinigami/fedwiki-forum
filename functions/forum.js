// Fedwiki Forum - Server-side rendered forum index (GET /forum)
// Lists categories with post counts.
export async function onRequest(context) {
  const { request, env } = context;
  const nav = await renderNav(env, request);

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

  const body =
    '<p class="small">Forum categories. Click a category to browse posts. Logged-in users can create new posts.</p>' +
    '<table class="raw"><thead><tr><th class="cat-name">Category</th><th>Description</th><th class="cat-count">Posts</th></tr></thead><tbody>' +
    catRows +
    '</tbody></table>';

  return new Response(pageShell('Forum', nav, body), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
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