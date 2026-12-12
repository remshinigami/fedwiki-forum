// Fedwiki Forum - Server-side rendered user profile (GET /user/:name)
import { pageShell, navBar, crumbHtml } from '../../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const seg = url.pathname.split('/');
  const username = decodeURIComponent(seg[seg.length - 1] || '');
  if (!username) return new Response('Not found', { status: 404 });

  const viewer = await currentUser(env, request);
  const nav = navBar(viewer);
  const user = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').bind(username).first();
  if (!user) return new Response('Not found', { status: 404 });
  const isSelf = !!(viewer && viewer.username.toLowerCase() === user.username.toLowerCase());
  let followsInfo = { followers: 0, following: 0, isFollowing: false };
  try {
    const fr = await env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE following = ?').bind(user.username).first();
    const fg = await env.DB.prepare('SELECT COUNT(*) AS c FROM follows WHERE follower = ?').bind(user.username).first();
    followsInfo.followers = fr?.c || 0;
    followsInfo.following = fg?.c || 0;
    if (viewer && !isSelf) {
      const rel = await env.DB.prepare('SELECT follower FROM follows WHERE follower = ? AND following = ?').bind(viewer.username, user.username).first();
      followsInfo.isFollowing = !!rel;
    }
  } catch (e) { /* follows table not migrated yet */ }

  const pastes = await env.DB.prepare('SELECT * FROM pastes WHERE author = ? AND is_private = 0 ORDER BY created_at DESC').bind(user.username).all();
  const pasteRows = (pastes.results || []).map(p => (
    '<tr><td class="num">'+(p.views||0)+'</td><td class="num">'+(p.comment_count||0)+'</td>' +
    '<td><a href="/paste/'+p.id+'">'+escHtml(p.title)+'</a></td>' +
    '<td class="date">'+fmtDate(p.created_at)+'</td></tr>'
  )).join('');

  const role = roleOf(user);
  const pfpSrc = user.pfp ? mediaUrl(user.pfp) : '';
  const bannerSrc = user.banner ? mediaUrl(user.banner) : '';
  const body =
    '<div class="prof-card">' +
    (bannerSrc ? '<div class="prof-banner" style="background-image:url('+escHtml(bannerSrc)+')"></div>' : '<div class="prof-banner none">No banner</div>') +
    '<div class="prof-headrow">' +
    (pfpSrc ? '<img class="prof-avatar" src="'+escHtml(pfpSrc)+'" alt="pfp">' : '<div class="prof-avatar prof-avatar-fallback">'+escHtml((user.username||'?').charAt(0).toUpperCase())+'</div>') +
    '<div class="prof-id"><div class="prof-name" style="color:'+roleColorCss(user.role)+'">'+escHtml(user.username)+roleBadge(user.role)+(user.banned?' <span class="username-banned">BANNED</span>':'')+'</div>' +
    '<div class="profile-sub">'+escHtml(role.label)+' &middot; member since '+fmtDate(user.created_at)+'</div>' +
    '<div class="profile-bio">'+escHtml(user.bio||'No bio provided.')+'</div>' +
    '<div class="prof-meta"><span>'+(pastes.results||[]).length+' pastes</span><span>'+(user.points||0)+' points</span><span>'+followsInfo.followers+' followers</span><span>'+followsInfo.following+' following</span></div></div>' +
    '<div class="prof-actions">' +
    (isSelf ? '<button class="btn btn-grey" id="editProfToggle" type="button">Edit profile</button>'
      : (viewer ? '<button class="btn follow-btn'+(followsInfo.isFollowing?' following':'')+'" id="followBtn" type="button">'+(followsInfo.isFollowing?'Following':'Follow')+'</button>'
      : '<a class="btn btn-grey" href="/login">Log in to follow</a>')) +
    '</div></div></div>' +
    '<p class="small" style="margin-top:12px">Pastes by '+escHtml(user.username)+':</p>' +
    '<table class="raw"><thead><tr><th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Date</th></tr></thead><tbody>' +
    (pasteRows || '<tr class="empty-row"><td colspan="4">No public pastes.</td></tr>') +
    '</tbody></table>' +
    (isSelf ? (
      '<div id="editBoxWrap" style="display:none"><div class="panel" style="margin-top:16px"><div class="panel-head">Edit Profile</div><div class="panel-body">' +
      '<div id="profMsg"></div>' +
      '<form id="profForm" class="form-narrow">' +
      '<div class="form-row"><label>Username</label><input type="text" name="username" maxlength="32" value="'+escHtml(user.username)+'"></div>' +
      '<div class="form-row"><label>Bio</label><textarea name="bio" maxlength="2000">'+escHtml(user.bio||'')+'</textarea></div>' +
      '<div class="form-row"><label>Profile picture</label><input type="file" name="pfpFile" accept="image/gif,image/png,image/jpeg,image/webp"></div>' +
      '<div class="form-row"><label>Banner</label><input type="file" name="bannerFile" accept="image/gif,image/png,image/jpeg,image/webp"></div>' +
      '<div class="btn-row"><button type="submit" class="btn btn-gold">Save Profile</button></div>' +
      '</form></div></div></div>' +
      '<script>' +
      'document.getElementById("profForm").addEventListener("submit",function(ev){' +
      'ev.preventDefault();var f=ev.target,msg=document.getElementById("profMsg");' +
      'function dataUrl(file){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result);};r.onerror=rej;r.readAsDataURL(file);});}' +
      'function upload(file,kind){return dataUrl(file).then(function(d){return fetch("/api/media",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({kind:kind,data:d})}).then(function(r){return r.json();}).then(function(j){if(!j.ok)throw new Error(j.error||"Upload failed");return j.ref;});});}' +
      'var jobs=[];' +
      'if(f.pfpFile.files[0])jobs.push(upload(f.pfpFile.files[0],"pfp").then(function(r){f._pfp=r;}));' +
      'if(f.bannerFile.files[0])jobs.push(upload(f.bannerFile.files[0],"banner").then(function(r){f._banner=r;}));' +
      'Promise.all(jobs).then(function(){' +
      'var body={username:f.username.value.trim(),bio:f.bio.value,pfp:f._pfp||"",banner:f._banner||""};' +
      'return fetch("/api/users/"+encodeURIComponent(' + JSON.stringify(user.username) + '),{method:"PATCH",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(body)}).then(function(r){return r.json();});' +
      '}).then(function(r){' +
      'if(r.ok){if(r.user.username!==(' + JSON.stringify(user.username) + ')){location.href="/user/"+encodeURIComponent(r.user.username);}else{location.reload();}}' +
      'else{msg.innerHTML="<div class=\"msg-error\">"+(r.error||"Save failed.")+"</div>";}' +
      '}).catch(function(e){msg.innerHTML="<div class=\"msg-error\">"+e.message+"</div>";});' +
      '});' +
      '</scr'+'ipt>'
    ) : '');
  const followScript = '<scr'+'ipt>' +
    'var fb=document.getElementById("followBtn");if(fb){fb.addEventListener("click",function(){fetch("/api/users/"+encodeURIComponent(' + JSON.stringify(user.username) + ')+"/follow",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:"{}"}).then(function(r){return r.json();}).then(function(r){if(r.ok){fb.textContent=r.following?"Following":"Follow";fb.classList.toggle("following",!!r.following);}});});}' +
    'var et=document.getElementById("editProfToggle");if(et){et.addEventListener("click",function(){var w=document.getElementById("editBoxWrap");if(w)w.style.display=w.style.display==="none"?"":"none";});}' +
    '</scr'+'ipt>';
  return new Response(pageShell('User: '+escHtml(user.username), nav, body + followScript, crumbHtml([{ label: 'Users', url: '/users' }, { label: user.username }])), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
// ---------------- shared helpers ----------------
function escHtml(s){const ENT={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"};return String(s==null?'':s).replace(/[&<>"']/g,c=>ENT[c]);}
function fmtDate(ms){if(!ms)return'-';const d=new Date(Number(ms));if(isNaN(d.getTime()))return'-';const p=n=>(n<10?'0':'')+n;return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function roleColorCss(role){const M={admin:'#ff4545',swatted:'#ffffff',fedded:'#d93b3b',officer:'#9aa0a8',member:'#e6e6e6'};return M[role]||M.member;}
function roleBadge(role){if(!role||role==='member')return'';const L={officer:'Officer',fedded:'Fedded',swatted:'Swatted',admin:'Admin'};return' <span class="role-tag role-'+escHtml(role)+'">'+escHtml(L[role]||role)+'</span>';}
function roleOf(u){if(!u)return{key:'member',label:'Member',css:'member',deletions:0,privates:0,nameChanges:0,canPin:false,canGif:false,privateOneTime:false};if(u.role==='admin')return{key:'admin',label:'Admin',css:'admin',deletions:Infinity,privates:Infinity,nameChanges:Infinity,canPin:true,canGif:true,privateOneTime:false};const R={officer:{label:'Officer',css:'officer',deletions:1,privates:1,nameChanges:0,canPin:false,canGif:false,privateOneTime:true},fedded:{label:'Fedded',css:'fedded',deletions:2,privates:3,nameChanges:2,canPin:false,canGif:true,privateOneTime:false},swatted:{label:'Swatted',css:'swatted',deletions:10,privates:40,nameChanges:10,canPin:true,canGif:true,privateOneTime:false}};return R[u.role]||{key:'member',label:'Member',css:'member',deletions:0,privates:0,nameChanges:0,canPin:false,canGif:false,privateOneTime:false};}
function userNameCell(username,role,banned){const cls=banned?'username-banned':'username';return'<span class="'+cls+'"><a href="/user/'+encodeURIComponent(username)+'">'+escHtml(username)+'</a></span>'+roleBadge(role);}
function mediaUrl(ref){const v=String(ref||'');return v.indexOf('media:')===0?'/api/media/'+v.slice(6):(v||'');}
async function currentUser(env,request){const cookie=request.headers.get('cookie')||'';const m=cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);if(!m)return null;const res=await env.DB.prepare('SELECT * FROM users WHERE token=?').bind(decodeURIComponent(m[1])).first();if(!res||res.banned)return null;return res;}
function renderPagination(page,totalPages){if(totalPages<=1)return'';const links=[];if(totalPages<=10){for(let i=1;i<=totalPages;i++)links.push(i);}else{links.push(1);if(page>3)links.push('...');const s=Math.max(2,page-2),e=Math.min(totalPages-1,page+2);for(let i=s;i<=e;i++)links.push(i);if(page<totalPages-2)links.push('...');links.push(totalPages);}let h='<div class="pagination">';h+='<a href="?page='+(page-1)+'" class="'+(page<=1?'disabled':'')+'">« Prev</a>';for(let i=0;i<links.length;i++){const p=links[i];if(p==='...')h+='<span class="disabled">…</span>';else if(p===page)h+='<span class="current">'+p+'</span>';else h+='<a href="?page='+p+'">'+p+'</a>';}h+='<a href="?page='+(page+1)+'" class="'+(page>=totalPages?'disabled':'')+'">Next »</a></div>';return h;}
