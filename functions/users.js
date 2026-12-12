// Fedwiki Forum - Server-side rendered users list (GET /users)
import { pageShell, navBar, crumbHtml } from '../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const nav = navBar(await currentUser(env, request));
  const { results } = await env.DB.prepare(
    'SELECT username, role, bio, pfp, banner, banned, created_at FROM users ORDER BY created_at DESC LIMIT 300'
  ).all();
  const rows = (results || []).map(u => (
    '<tr><td class="author">'+userNameCell(u.username, u.role, u.banned)+'</td>' +
    '<td>'+(u.banned ? '<span style="color:var(--red)">banned</span>' : '-')+'</td>' +
    '<td class="date">'+fmtDate(u.created_at)+'</td></tr>'
  )).join('');
  const body = '<p class="small">Registered users of the Fedwiki Forum.</p>' +
    '<table class="raw"><thead><tr><th class="author">User</th><th>Status</th><th>Joined</th></tr></thead><tbody>' +
    (rows || '<tr class="empty-row"><td colspan="3">No users registered yet.</td></tr>') +
    '</tbody></table>';
  return new Response(pageShell('Users', nav, body, crumbHtml([{ label: 'Users' }])), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
// ---------------- shared helpers ----------------
function escHtml(s){const ENT={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"};return String(s==null?'':s).replace(/[&<>"']/g,c=>ENT[c]);}
function fmtDate(ms){if(!ms)return'-';const d=new Date(Number(ms));if(isNaN(d.getTime()))return'-';const p=n=>(n<10?'0':'')+n;return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function roleBadge(role){if(!role||role==='member')return'';const L={officer:'[Officer]',fedded:'[Fedded]',swatted:'[Swatted]',admin:'[Admin]'};return' <span class="role-tag role-'+escHtml(role)+'">'+escHtml(L[role]||role)+'</span>';}
function userNameCell(username,role,banned){const cls=banned?'username-banned':'username';return'<span class="'+cls+'"><a href="/user/'+encodeURIComponent(username)+'">'+escHtml(username)+'</a></span>'+roleBadge(role);}
function mediaUrl(ref){const v=String(ref||'');return v.indexOf('media:')===0?'/api/media/'+v.slice(6):(v||'');}
async function currentUser(env,request){const cookie=request.headers.get('cookie')||'';const m=cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);if(!m)return null;const res=await env.DB.prepare('SELECT * FROM users WHERE token=?').bind(decodeURIComponent(m[1])).first();if(!res||res.banned)return null;return res;}
function renderPagination(page,totalPages){if(totalPages<=1)return'';const links=[];if(totalPages<=10){for(let i=1;i<=totalPages;i++)links.push(i);}else{links.push(1);if(page>3)links.push('...');const s=Math.max(2,page-2),e=Math.min(totalPages-1,page+2);for(let i=s;i<=e;i++)links.push(i);if(page<totalPages-2)links.push('...');links.push(totalPages);}let h='<div class="pagination">';h+='<a href="?page='+(page-1)+'" class="'+(page<=1?'disabled':'')+'">« Prev</a>';for(let i=0;i<links.length;i++){const p=links[i];if(p==='...')h+='<span class="disabled">…</span>';else if(p===page)h+='<span class="current">'+p+'</span>';else h+='<a href="?page='+p+'">'+p+'</a>';}h+='<a href="?page='+(page+1)+'" class="'+(page>=totalPages?'disabled':'')+'">Next »</a></div>';return h;}
