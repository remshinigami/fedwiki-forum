// Fedwiki Forum - Server-side rendered Quest & Rewards page (GET /upgrade)
// Roles are bought with points earned on the forum (paste +1, thread +2,
// comment received +1). Purchase is handled by POST /api/upgrade/buy.
import { pageShell, navBar, crumbHtml, escHtml } from '../shared/shell.js';
export async function onRequest(context) {
  const { request, env } = context;
  const user = await currentUser(env, request);
  const nav = navBar(user);

  const COST = { officer: 25, fedded: 50, swatted: 100 };
  const RANK = { member: 0, officer: 1, fedded: 2, swatted: 3, admin: 4 };
  const ROLES = {
    officer: { label: 'Officer', deletions: 1, privates: 1, nameChanges: 0, canPin: false, canGif: false },
    fedded:  { label: 'Fedded', deletions: 2, privates: 3, nameChanges: 2, canPin: false, canGif: true },
    swatted: { label: 'Swatted', deletions: 10, privates: 40, nameChanges: 10, canPin: true, canGif: true },
  };

  const balance = user ? (user.points || 0) : 0;
  const myRank = user ? (RANK[user.role] || 0) : 0;

  const tiers = Object.entries(ROLES).map(([key, r]) => {
    const cost = COST[key];
    const perks = [
      r.deletions + ' paste deletion(s)',
      r.privates + ' private paste(s)',
      r.nameChanges + ' username change(s)',
    ];
    if (r.canPin) perks.push('Pin own paste to top for 1 hour per day');
    if (r.canGif) perks.push('Upload GIFs (max 10MB) as profile picture or banner');
    const owned = myRank >= (RANK[key] || 0);
    let action;
    if (!user) {
      action = '<a href="/login" class="btn btn-gold buy-btn">Login to claim</a>';
    } else if (user.role === 'admin') {
      action = '<span class="owned-tag">Admin access</span>';
    } else if (owned) {
      action = '<span class="owned-tag">' + (user.role === key ? '◆ Current role' : 'Owned') + '</span>';
    } else if (balance >= cost) {
      action = '<button type="button" class="btn btn-gold buy-btn" data-buy-role="' + escHtml(key) + '">Claim for ' + cost + ' pts</button>';
    } else {
      action = '<button type="button" class="btn btn-grey buy-btn" data-buy-role="' + escHtml(key) + '" disabled>Need ' + (cost - balance) + ' more pts</button>';
    }
    return (
      '<div class="tier ' + escHtml(key) + '" data-role="' + escHtml(key) + '">' +
      '<h3><span class="role-tag role-' + escHtml(key) + '">[' + escHtml(r.label) + ']</span></h3>' +
      '<div class="price">' + cost + ' <span class="pts-unit">points</span></div>' +
      '<ul>' + perks.map(b => '<li>' + escHtml(b) + '</li>').join('') + '</ul>' +
      action +
      '</div>'
    );
  }).join('');

  const balanceHtml =
    '<div class="quest-balance">' +
    '<div><div class="qb-num" id="questBalance">' + balance + '</div><div class="qb-label">Your Points</div></div>' +
    '<div class="quest-rules">' +
    '<div>Publish a <strong>Paste</strong> <span class="q-pts">+1 pt</span></div>' +
    '<div>Create a <strong>Forum Thread</strong> <span class="q-pts">+2 pts</span></div>' +
    '<div>Receive a <strong>comment</strong> on your paste or thread <span class="q-pts">+1 pt</span></div>' +
    '</div>' +
    '</div>';

  const script =
    '<script>' +
    'document.querySelectorAll("[data-buy-role]").forEach(function(btn){' +
    'btn.addEventListener("click",function(){' +
    'var role=btn.getAttribute("data-buy-role");' +
    'btn.disabled=true;btn.textContent="Claiming...";' +
    'fetch("/api/upgrade/buy",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({role:role})})' +
    '.then(function(r){return r.json();})' +
    '.then(function(data){' +
    'if(data&&data.ok){' +
    'var tier=document.querySelector(".tier[data-role=\\""+role+"\\"]");' +
    'if(tier){tier.classList.add("quest-success");}' +
    'var num=document.getElementById("questBalance");' +
    'if(num&&typeof data.points==="number"){num.textContent=data.points;}' +
    'var banner=document.createElement("div");' +
    'banner.className="success-banner";' +
    'banner.innerHTML="<span style=\\"color:var(--accent-gold);font-size:18px\\">◆</span><span><strong>Role claimed!</strong> Your new role is active instantly.</span>";' +
    'var qb=document.querySelector(".quest-balance");' +
    'if(qb&&qb.parentNode){qb.parentNode.insertBefore(banner,qb);}' +
    'btn.outerHTML="<span class=\\"owned-tag\\">◆ Current role</span>";' +
    'if(window.FedChrome&&window.FedChrome.refreshSidebarProfile){window.FedChrome.refreshSidebarProfile();}' +
    'window.scrollTo(0,0);' +
    '}else{' +
    'alert((data&&data.error)||"Claim failed");' +
    'btn.disabled=false;btn.textContent="Claim";' +
    '}' +
    '})' +
    '.catch(function(){btn.disabled=false;btn.textContent="Claim";});' +
    '});' +
    '});' +
    '<\/script>';

  const body =
    '<div id="questBannerSlot"></div>' +
    balanceHtml +
    '<p class="small" style="margin-bottom:14px">Spend your points to claim a permanent role. Roles are applied instantly when you have enough points.</p>' +
    '<div class="upgrade-grid">' + tiers + '</div>' +
    script;

  return new Response(
    pageShell('Quest & Rewards', nav, body, crumbHtml([{ label: 'Quests' }])),
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

// ---------------- shared helpers ----------------
async function currentUser(env, request) {
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);
  if (!m) return null;
  const res = await env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(decodeURIComponent(m[1])).first();
  if (!res || res.banned) return null;
  return res;
}
