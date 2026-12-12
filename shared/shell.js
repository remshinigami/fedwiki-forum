/* ============================================================
   Fedwiki Forum - shared server-rendered shell
   Left-sidebar dashboard used by every server-rendered Pages
   Function, identical to the SPA shell in static/index.html.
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

// ------------------------------------------------------------ sidebar helpers

function mediaUrl(ref) {
  const v = String(ref || '');
  if (v.indexOf('media:') === 0) return '/api/media/' + v.slice(6);
  return v || '';
}

const ROLE_LABELS = { officer: 'Officer', fedded: 'Fedded', swatted: 'Swatted', admin: 'Admin' };

function roleTag(role) {
  if (!role || role === 'member') return '';
  return ' <span class="role-tag role-' + escHtml(role) + '">' + escHtml(ROLE_LABELS[role] || role) + '</span>';
}

function sideLink(href, ico, label, extra) {
  const icon = ico ? '<span class="ico"><img src="/icons/' + escHtml(ico) + '.png" alt=""></span>' : '';
  return '<a href="' + href + '" class="side-link"' + (extra || '') + '>' + icon + escHtml(label) + '</a>';
}

function navIcon(name) {
  return '<span class="ico"><img src="/icons/' + name + '.png" alt=""></span>';
}

export function chatPopupHtml() {
  return (
    '<div id="chatPopup" aria-label="Global live chat popup"><div id="chatPopupBody"></div></div>' +
    '<button type="button" id="chatFab" aria-label="Open live chat"><img src="/icons/livechat.png" alt=""></button>'
  );
}

// ------------------------------------------------------------ pixel-art nav icons
// 16px string maps rendered as merged crisp SVG rects (fill=currentColor),
// matching the pixel-art logo. Used by every nav link in the sidebar.

const PIXEL_ICONS = {
  home: [
    '.......##.......',
    '......####......',
    '.....######.....',
    '....########....',
    '...##########...',
    '..############..',
    '.##############.',
    '...##......##...',
    '...##..##..##...',
    '...##..##..##...',
    '...##########...'
  ],
  pastes: [
    '..############..',
    '..#..........#..',
    '..#.########.#..',
    '..#..........#..',
    '..#.########.#..',
    '..#..........#..',
    '..#.########.#..',
    '..#..........#..',
    '..############..'
  ],
  forum: [
    '.##############.',
    '.#............#.',
    '.#..##..##..##.#.',
    '.#............#.',
    '.##############.',
    '....###.........',
    '.....##.........'
  ],
  users: [
    '.....######.....',
    '....########....',
    '....########....',
    '....########....',
    '.....######.....',
    '...##########...',
    '..############..',
    '.##############.',
    '.##############.'
  ],
  upgrade: [
    '.......##.......',
    '......####......',
    '.....######.....',
    '....########....',
    '...##########...',
    '....########....',
    '.....######.....',
    '......####......',
    '.......##.......'
  ],
  profile: [
    '..############..',
    '.##############.',
    '.##############.',
    '.##############.',
    '..############..',
    '...##########...',
    '....########....',
    '.....######.....',
    '......####......'
  ],
  admin: [
    '.......##.......',
    '.......##.......',
    '################',
    '.##############.',
    '..############..',
    '...##########...',
    '....########....',
    '...###....###...',
    '..###......###..'
  ],
  chat: [
    '.##############.',
    '.#............#.',
    '.#..##..##..##.#.',
    '.#............#.',
    '.##############.',
    '......######....',
    '.......####.....'
  ],
  terms: [
    '.#####....#####.',
    '.######..######.',
    '.##############.',
    '.##############.',
    '.##############.',
    '..############..'
  ]
};

function pixelIcon(name) {
  const rows = PIXEL_ICONS[name] || [];
  let w = 0;
  rows.forEach((r) => { if (r.length > w) w = r.length; });
  let rects = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row.charAt(x) === '#') {
        let x2 = x;
        while (x2 < row.length && row.charAt(x2) === '#') x2++;
        rects += '<rect x="' + x + '" y="' + y + '" width="' + (x2 - x) + '" height="1"/>';
        x = x2;
      } else {
        x++;
      }
    }
  });
  return '<svg viewBox="0 0 ' + w + ' ' + rows.length + '" fill="currentColor" aria-hidden="true" focusable="false">' + rects + '</svg>';
}

function profileWidget(user) {
  if (user) {
    const pfp = mediaUrl(user.pfp);
    const initial = String(user.username || '?').charAt(0).toUpperCase();
    const avatar = pfp
      ? '<div class="side-avatar"><img src="' + escHtml(pfp) + '" alt=""></div>'
      : '<div class="side-avatar">' + escHtml(initial) + '</div>';
    const pts = user.points || 0;
    return (
      '<div class="profile-row">' + avatar +
      '<div class="p-info">' +
      '<div class="p-name"><a href="/user/' + encodeURIComponent(user.username) + '">' + escHtml(user.username) + '</a>' + roleTag(user.role) + '</div>' +
      '<div class="p-sub"><span class="points-pill"><span class="gem">◆</span>' + pts + ' pts</span></div>' +
      '</div></div>' +
      '<div class="p-actions"><a href="/" data-logout class="btn btn-grey">Logout</a></div>'
    );
  }
  return (
    '<div class="profile-row">' +
    '<div class="side-avatar">?</div>' +
    '<div class="p-info">' +
    '<div class="p-name">Guest</div>' +
    '<div class="p-sub">Not logged in</div>' +
    '</div></div>' +
    '<div class="p-actions">' +
    '<a href="/login" class="btn btn-gold">Login</a>' +
    '<a href="/register" class="btn btn-grey">Register</a>' +
    '</div>'
  );
}

// ------------------------------------------------------------ navigation (left sidebar)

export function navBar(user) {
  const profileLink = user
    ? '<a href="/profile" class="side-link">' + navIcon('profile') + 'Profile</a>'
    : '';
  const adminLink = user && user.role === 'admin'
    ? '<a href="/admin" class="side-link admin-link" style="display:flex">' + navIcon('admin') + 'Admin</a>'
    : '';
  return (
    '<aside class="sidebar" id="sidebar" aria-label="Sidebar">' +
    '<a href="/" class="side-logo"><img src="/logo.png" alt="Fedwiki Forum"></a>' +
    '<nav class="side-nav">' +
    sideLink('/', 'home', 'Home') +
    sideLink('/pastes', 'pastes', 'Pastes') +
    sideLink('/forum', 'forum', 'Forum') +
    sideLink('/services', 'services', 'Services') +
    sideLink('/users', 'users', 'Users') +
    sideLink('/upgrade', 'upgrades', 'Upgrades') +
    profileLink +
    adminLink +
    '<a href="#" id="chatToggleBtn" class="side-link">' + navIcon('livechat') + 'Live Chat</a>' + +
    sideLink('/tos', 'terms', 'Terms') +
    '</nav>' +
    '<div class="server-mini">' +
    '<div class="server-status"><div class="status-dot"></div><span>Server Online</span></div>' +
    '<div class="widget-meta" id="serverUptime">Loading…</div>' +
    '</div>' +
    '<div class="side-spacer"></div>' +
    '<div class="side-profile" id="sidebarProfile" data-rendered="server">' + profileWidget(user) + '</div>' +
    '</aside>'
  );
}

// ------------------------------------------------------------ ad banners (top of main)

function adBanner(id, position) {
  return (
    '<div class="ad-banner empty" id="' + id + '" data-position="' + position + '">' +
    '<div class="sponsored-label">Sponsored</div>' +
    '<div class="ad-slot-inner" id="' + id + 'Inner"></div>' +
    '</div>'
  );
}

// ------------------------------------------------------------ page shell

export function pageShell(title, nav, body, crumb) {
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escHtml(title) + ' - Fedwiki Forum</title>' +
    '<link rel="stylesheet" href="/styles.css">' +
    '<link rel="icon" href="/logo.png">' +
    '</head><body>' +
    '<div class="app">' +
    nav +
    '<div class="main" id="mainScroll"><div class="main-inner">' +
    adBanner('adTop1', 'left1') +
    adBanner('adTop2', 'right1') +
    '<div id="breadcrumbContainer">' + (crumb || '') + '</div>' +
    '<main id="view" class="content">' +
    '<div class="panel"><div class="panel-head">' + escHtml(title) + '</div><div class="panel-body">' + body + '</div></div>' +
    '</main>' +
    '<footer class="footer"><p>Fedwiki Forum &middot; All content posted here is subject to the ' +
    '<a href="/tos">Terms of Service</a>.</p></footer>' +
    '</div></div>' +
    '</div>' +
    chatPopupHtml() +
    '<script src="/chrome.js"></script>' +
    '<script>document.addEventListener("contextmenu",e=>e.preventDefault())</script>' +
    '</body></html>'
  );
}
