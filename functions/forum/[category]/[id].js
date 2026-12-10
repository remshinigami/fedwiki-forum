// Fedwiki Forum - Server-side rendered forum post detail (GET /forum/:category/:id)
// Shows post, comments, and locked link (unlocked if user commented or is author/admin).
export async function onRequest(context) {
  const { request, env, params } = context;
  const category = params.category;
  const VALID_CATEGORIES = ['gaming', 'breach', 'stealer'];
  if (!VALID_CATEGORIES.includes(category)) return new Response('Not found', { status: 404 });

  const id = Number(params.id);
  if (!id) return new Response('Not found', { status: 404 });

  const nav = await renderNav(env, request);
  const viewer = await currentUser(env, request);

  const CATEGORY_LABELS = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };

  const post = await env.DB.prepare(
    `SELECT fp.*, u.role AS author_role, u.banned AS author_banned
     FROM forum_posts fp LEFT JOIN users u ON u.username = fp.author
     WHERE fp.id = ? AND fp.category = ?`
  ).bind(id, category).first();

  if (!post) return new Response('Not found', { status: 404 });

  const isAuthor = viewer && viewer.username === post.author;
  const isAdmin = viewer && viewer.role === 'admin';

  // Check if viewer has commented on this post
  let hasCommented = false;
  if (viewer) {
    const { results } = await env.DB.prepare(
      'SELECT 1 FROM forum_comments WHERE post_id = ? AND author = ? LIMIT 1'
    ).bind(id, viewer.username).all();
    hasCommented = !!(results && results.length);
  }

  const canSeeLink = isAuthor || isAdmin || hasCommented;

  // Get comments
  const { results: comments } = await env.DB.prepare(
    'SELECT * FROM forum_comments WHERE post_id = ? ORDER BY created_at ASC'
  ).bind(id).all();

  const commentHtml = (comments || []).map(c => (
    '<div class="comment">' +
    '<div class="comment-head">' + userNameCell(c.author, null, null) + ' &middot; ' + fmtDate(c.created_at) + '</div>' +
    '<div class="comment-body">' + escHtml(String(c.content || '')) + '</div>' +
    '</div>'
  )).join('');

  // Comment form (only for logged-in users)
  const commentForm = viewer
    ? '<form id="commentForm" method="post" action="/api/forum/comments" style="margin-top:14px">' +
      '<input type="hidden" name="post_id" value="' + id + '">' +
      '<textarea name="content" placeholder="Write a comment to unlock the link..." required style="min-height:80px"></textarea>' +
      '<div style="margin-top:8px"><button class="btn btn-green" type="submit">Post Comment</button></div>' +
      '</form>'
    : '<p class="small" style="margin-top:14px"><a href="/login">Log in</a> to comment and unlock the link.</p>';

  // Link display
  let linkHtml;
  if (canSeeLink) {
    linkHtml =
      '<div class="msg msg-ok" style="margin-top:14px;padding:12px">' +
      '<strong>Unlocked Link:</strong><br>' +
      '<a href="' + escHtml(post.link) + '" target="_blank" rel="noopener" style="color:var(--link);word-break:break-all">' + escHtml(post.link) + '</a>' +
      '</div>';
  } else {
    linkHtml =
      '<div class="msg msg-warn" style="margin-top:14px;padding:12px">' +
      '<strong>Reply to this post, to unlock access.</strong>' +
      '</div>';
  }

  // Breadcrumb navigation
  const breadcrumb =
    '<div class="breadcrumb" style="margin-bottom:8px;font-size:11px;color:var(--text-dim)">' +
    '<a href="/" data-link style="color:var(--link)">[ Index ]</a> &gt; ' +
    '<a href="/forum" data-link style="color:var(--link)">[ Forum ]</a> &gt; ' +
    '<a href="/forum/' + category + '" data-link style="color:var(--link)">[ ' + escHtml(CATEGORY_LABELS[category]) + ' ]</a> &gt; ' +
    '<span style="color:var(--text-bright)">[ ' + escHtml(post.title) + ' ]</span>' +
    '</div>';

  const body =
    breadcrumb +
    '<div class="paste-meta-line"><strong>' + escHtml(post.title) + '</strong> &middot; by ' + userNameCell(post.author, post.author_role, post.author_banned) +
    ' &middot; ' + fmtDate(post.created_at) + '</div>' +
    '<div class="paste-body" style="margin-top:10px">' + escHtml(String(post.description || '')) + '</div>' +
    linkHtml +
    '<h3 style="margin:18px 0 8px">Comments (' + (comments?.length || 0) + ')</h3>' +
    (commentHtml || '<p class="small">No comments yet. Be the first to reply!</p>') +
    commentForm;

  return new Response(pageShell(escHtml(post.title), nav, body), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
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