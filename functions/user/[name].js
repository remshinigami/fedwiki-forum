// Fedwiki Forum - Server-side rendered user profile (GET /user/:name)
import { pageShell, navBar, crumbHtml } from '../../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const seg = url.pathname.split('/');
  const username = decodeURIComponent(seg[seg.length - 1] || '');
  if (!username) return new Response('Not found', { status: 404 });

  const nav = navBar(await currentUser(env, request));
  const user = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').bind(username).first();
  if (!user) return new Response('Not found', { status: 404 });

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
    (bannerSrc ? '<img src="'+escHtml(bannerSrc)+'" class="profile-banner" alt="banner">' : '<div class="profile-banner"></div>') +
    '<div class="profile-head">' +
    (pfpSrc ? '<img src="'+escHtml(pfpSrc)+'" class="profile-pfp" alt="pfp">' : '<div class="profile-pfp"></div>') +
    '<div><div class="profile-name">'+escHtml(user.username)+'</div>' +
    '<div class="profile-sub">'+roleBadge(user.role)+' &middot; member since '+fmtDate(user.created_at)+'</div>' +
    '<div class="profile-bio">'+escHtml(user.bio||'')+'</div></div></div>' +
    '<div class="stat-row"><div class="stat"><span class="stat-num">'+(pastes.results||[]).length+'</span><span class="stat-lab">pastes</span></div></div>' +
    '<p class="small" style="margin-top:12px">Pastes by '+escHtml(user.username)+':</p>' +
    '<table class="raw"><thead><tr><th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Date</th></tr></thead><tbody>' +
    (pasteRows || '<tr class="empty-row"><td colspan="4">No public pastes.</td></tr>') +
    '</tbody></table>';
  return new Response(pageShell('User: '+escHtml(user.username), nav, body, crumbHtml([{ label: 'Users', url: '/users' }, { label: user.username }])), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
// ---------------- shared helpers ----------------
function escHtml(s){const ENT={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"};return String(s==null?'':s).replace(/[&<>"']/g,c=>ENT[c]);}
function fmtDate(ms){if(!ms)return'-';const d=new Date(Number(ms));if(isNaN(d.getTime()))return'-';const p=n=>(n<10?'0':'')+n;return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function roleBadge(role){if(!role||role==='member')return'';const L={officer:'[Officer]',fedded:'[Fedded]',swatted:'[Swatted]',admin:'[Admin]'};return' <span class="role-tag role-'+escHtml(role)+'">'+escHtml(L[role]||role)+'</span>';}
function roleOf(u){if(!u)return{key:'member',label:'Member',css:'member',deletions:0,privates:0,nameChanges:0,canPin:false,canGif:false,privateOneTime:false};if(u.role==='admin')return{key:'admin',label:'Admin',css:'admin',deletions:Infinity,privates:Infinity,nameChanges:Infinity,canPin:true,canGif:true,privateOneTime:false};const R={officer:{label:'Officer',css:'officer',deletions:1,privates:1,nameChanges:0,canPin:false,canGif:false,privateOneTime:true},fedded:{label:'Fedded',css:'fedded',deletions:2,privates:3,nameChanges:2,canPin:false,canGif:true,privateOneTime:false},swatted:{label:'Swatted',css:'swatted',deletions:10,privates:40,nameChanges:10,canPin:true,canGif:true,privateOneTime:false}};return R[u.role]||{key:'member',label:'Member',css:'member',deletions:0,privates:0,nameChanges:0,canPin:false,canGif:false,privateOneTime:false};}
function userNameCell(username,role,banned){const cls=banned?'username-banned':'username';return'<span class="'+cls+'"><a href="/user/'+encodeURIComponent(username)+'">'+escHtml(username)+'</a></span>'+roleBadge(role);}
function mediaUrl(ref){const v=String(ref||'');return v.indexOf('media:')===0?'/api/media/'+v.slice(6):(v||'');}
async function currentUser(env,request){const cookie=request.headers.get('cookie')||'';const m=cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);if(!m)return null;const res=await env.DB.prepare('SELECT * FROM users WHERE token=?').bind(decodeURIComponent(m[1])).first();if(!res||res.banned)return null;return res;}
function renderPagination(page,totalPages){if(totalPages<=1)return'';const links=[];if(totalPages<=10){for(let i=1;i<=totalPages;i++)links.push(i);}else{links.push(1);if(page>3)links.push('...');const s=Math.max(2,page-2),e=Math.min(totalPages-1,page+2);for(let i=s;i<=e;i++)links.push(i);if(page<totalPages-2)links.push('...');links.push(totalPages);}let h='<div class="pagination">';h+='<a href="?page='+(page-1)+'" class="'+(page<=1?'disabled':'')+'">« Prev</a>';for(let i=0;i<links.length;i++){const p=links[i];if(p==='...')h+='<span class="disabled">…</span>';else if(p===page)h+='<span class="current">'+p+'</span>';else h+='<a href="?page='+p+'">'+p+'</a>';}h+='<a href="?page='+(page+1)+'" class="'+(page>=totalPages?'disabled':'')+'">Next »</a></div>';return h;}
