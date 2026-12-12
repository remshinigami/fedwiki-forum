// Fedwiki Forum - Server-side rendered forum index (GET /forum)
// Lists categories with post counts.
import { pageShell, navBar, crumbHtml } from '../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const nav = navBar(await currentUser(env, request));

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

  return new Response(pageShell('Forum', nav, body, crumbHtml([{ label: 'Forum' }])), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// ---------------- shared helpers ----------------
function escHtml(s){const ENT={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"};return String(s==null?'':s).replace(/[&<>"']/g,c=>ENT[c]);}
function fmtDate(ms){if(!ms)return'-';const d=new Date(Number(ms));if(isNaN(d.getTime()))return'-';const p=n=>(n<10?'0':'')+n;return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function roleBadge(role){if(!role||role==='member')return'';const L={officer:'[Officer]',fedded:'[Fedded]',swatted:'[Swatted]',admin:'[Admin]'};return' <span class="role-tag role-'+escHtml(role)+'">'+escHtml(L[role]||role)+'</span>';}
function userNameCell(username,role,banned){const cls=banned?'username-banned':'username';return'<span class="'+cls+'"><a href="/user/'+encodeURIComponent(username)+'">'+escHtml(username)+'</a></span>'+roleBadge(role);}
function mediaUrl(ref){const v=String(ref||'');return v.indexOf('media:')===0?'/api/media/'+v.slice(6):(v||'');}
async function currentUser(env,request){const cookie=request.headers.get('cookie')||'';const m=cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);if(!m)return null;const res=await env.DB.prepare('SELECT * FROM users WHERE token=?').bind(decodeURIComponent(m[1])).first();if(!res||res.banned)return null;return res;}
function renderPagination(page,totalPages){if(totalPages<=1)return'';const links=[];if(totalPages<=10){for(let i=1;i<=totalPages;i++)links.push(i);}else{links.push(1);if(page>3)links.push('...');const s=Math.max(2,page-2),e=Math.min(totalPages-1,page+2);for(let i=s;i<=e;i++)links.push(i);if(page<totalPages-2)links.push('...');links.push(totalPages);}let h='<div class="pagination">';h+='<a href="?page='+(page-1)+'" class="'+(page<=1?'disabled':'')+'">« Prev</a>';for(let i=0;i<links.length;i++){const p=links[i];if(p==='...')h+='<span class="disabled">…</span>';else if(p===page)h+='<span class="current">'+p+'</span>';else h+='<a href="?page='+p+'">'+p+'</a>';}h+='<a href="?page='+(page+1)+'" class="'+(page>=totalPages?'disabled':'')+'">Next »</a></div>';return h;}