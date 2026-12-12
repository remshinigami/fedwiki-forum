/* ============================================================
   Fedwiki Forum - shared server-rendered shell
   Used by every server-rendered Pages Function so the SPA and
   the SSR pages produce the exact same premium dashboard layout.
   ============================================================ */

const ENT = { '&': '&' + 'amp;', '<': '&' + 'lt;', '>': '&' + 'gt;', '"': '&' + 'quot;', "'": '&' + '#39;' };

export function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ENT[c]);
}

// ------------------------------------------------------------ breadcrumb

export function crumbHtml(items) {
  let h = '<div class="breadcrumb"><a href="/" style="color:var(--accent-gold)">[ Index ]</a>';
  (items || []).forEach((it) => {
    h += ' > ';
    if (it.url) {
      h += '<a href="' + escHtml(it.url) + '" style="color:var(--accent-gold)">[ ' + escHtml(it.label) + ' ]</a>';
    } else {
      h += '<span style="color:var(--text-bright)">[ ' + escHtml(it.label) + ' ]</span>';
    }
  });
  h += '</div>';
  return h;
}

// ------------------------------------------------------------ navigation

export function navBar(user) {
  const roleLabels = { officer: 'Officer', fedded: 'Fedded', swatted: 'Swatted', admin: 'Admin' };
  let account = '';
  let profile = '';
  if (user) {
    const rb = user.role && user.role !== 'member'
      ? ' <span class="role-tag role-' + escHtml(user.role) + '">[' + escHtml(roleLabels[user.role] || user.role) + ']</span>'
      : '';
    account =
      'Logged in as <span class="username"><a href="/user/' + encodeURIComponent(user.username) + '">' +
      escHtml(user.username) + '</a></span>' + rb +
      ' <span class="navsep">|</span> <a href="/" data-logout>Logout</a>';
    profile = '<a href="/user/' + encodeURIComponent(user.username) + '" class="navlink profile-link">Profile</a>';
  } else {
    account = '<a href="/login" class="navlink">Login</a> <span class="navsep">|</span> <a href="/register" class="navlink">Register</a>';
  }
  const adminLink = user && user.role === 'admin'
    ? '<a href="/admin" class="navlink admin-link" style="display:inline">Admin</a> <span class="navsep">|</span> '
    : '';
  return (
    '<div class="top-bar"><div class="top-inner">' +
    '<a href="/" class="top-logo"><img src="/logo.png" alt="Fedwiki Forum"></a>' +
    '<nav class="top-nav">' +
    '<a href="/" class="navlink">Home</a> ' +
    '<a href="/pastes" class="navlink">Pastes</a> ' +
    '<a href="/forum" class="navlink">Forum</a> ' +
    '<a href="/users" class="navlink">Users</a> ' +
    '<a href="/upgrade" class="navlink">Upgrade</a> ' +
    '<a href="/tos" class="navlink">Terms of Service</a> ' +
    profile + ' ' + adminLink + account +
    '</nav>' +
    '</div></div>'
  );
}

// ------------------------------------------------------------ page shell

const LEFT_WIDGETS =
  '<div class="sidebar-widget">' +
  '<div class="widget-head">Server Status</div>' +
  '<div class="widget-body">' +
  '<div class="server-status"><div class="status-dot"></div><span>Online</span></div>' +
  '<div class="widget-meta" id="serverUptime">Loading…</div>' +
  '</div></div>' +
  '<div class="sidebar-widget">' +
  '<div class="widget-head">Top Operatives</div>' +
  '<div class="widget-body"><ul class="widget-list" id="topOperatives"><li><em>Loading&hellip;</em></li></ul></div>' +
  '</div>' +
  '<div class="sidebar-widget">' +
  '<div class="widget-head">Recent Dispatches</div>' +
  '<div class="widget-body"><ul class="widget-list" id="recentDispatches"><li><em>Loading&hellip;</em></li></ul></div>' +
  '</div>';

function adSlot(id, position) {
  return (
    '<div class="ad-slot" id="' + id + '" data-position="' + position + '">' +
    '<div class="sponsored-label">SPONSORED</div>' +
    '<div class="ad-slot-inner" id="' + id + 'Inner"></div>' +
    '</div>'
  );
}

export function pageShell(title, nav, body, crumb) {
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escHtml(title) + ' - Fedwiki Forum</title>' +
    '<link rel="stylesheet" href="/styles.css">' +
    '<link rel="icon" href="/logo.png">' +
    '</head><body>' +
    nav +
    '<div class="page">' +
    '<aside class="ad-sidebar left" id="adLeft" aria-label="Left sidebar widgets">' +
    LEFT_WIDGETS +
    adSlot('adLeft1', 'left1') +
    adSlot('adLeft2', 'left2') +
    '</aside>' +
    '<div id="breadcrumbContainer">' + (crumb || '') + '</div>' +
    '<main id="view" class="content">' +
    '<div class="panel"><div class="panel-head">' + escHtml(title) + '</div><div class="panel-body">' + body + '</div></div>' +
    '</main>' +
    '<aside class="ad-sidebar right" id="adRight" aria-label="Right sidebar widgets">' +
    adSlot('adRight1', 'right1') +
    adSlot('adRight2', 'right2') +
    '</aside>' +
    '</div>' +
    '<footer class="footer"><p>Fedwiki Forum &middot; All content posted here is subject to the ' +
    '<a href="/tos">Terms of Service</a>.</p></footer>' +
    '<script src="/chrome.js"></script>' +
    '<script>document.addEventListener("contextmenu",e=>e.preventDefault())</script>' +
    '</body></html>'
  );
}
