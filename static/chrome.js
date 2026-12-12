/* ============================================================
   Fedwiki Forum - shared page chrome
   Sidebar profile/points widget, sponsor banners, home
   widgets (Top Operatives, Recent Dispatches), breadcrumbs
   and the Global Live Chat docked in the left sidebar.
   Loaded by both the SPA shell (index.html) and the
   server-rendered Pages Functions.
   ============================================================ */

(function () {
  'use strict';

  var TOKEN_KEY = 'fw_token';
  var ENT = { '&': '&' + 'amp;', '<': '&' + 'lt;', '>': '&' + 'gt;', '"': '&' + 'quot;', "'": '&' + '#39;' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ENT[c];
    });
  }

  function fmtDate(ms) {
    if (!ms) return '-';
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '-';
    function p(n) {
      return (n < 10 ? '0' : '') + n;
    }
    return (
      d.getFullYear() +
      '-' +
      p(d.getMonth() + 1) +
      '-' +
      p(d.getDate()) +
      ' ' +
      p(d.getHours()) +
      ':' +
      p(d.getMinutes())
    );
  }

  function token() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch (e) {
      return null;
    }
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    var t = token();
    if (t) headers['Authorization'] = 'Bearer ' + t;
    var body = opts.body ? JSON.stringify(opts.body) : undefined;
    return fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: body,
    })
      .then(function (r) {
        return r
          .json()
          .catch(function () {
            return { ok: false, error: 'Unreadable response (' + r.status + ')' };
          });
      })
      .catch(function () {
        return { ok: false, error: 'Network error. The forum API could not be reached.' };
      });
  }

  // ------------------------------------------------------------ sidebar profile + points

  var ROLE_LABELS = { officer: 'Officer', fedded: 'Fedded', swatted: 'Swatted', admin: 'Admin' };

  function roleBadge(role) {
    if (!role || role === 'member') return '';
    return ' <span class="role-tag role-' + esc(role) + '">' + esc(ROLE_LABELS[role] || role) + '</span>';
  }

  function avatarHtml(user) {
    var pfp = user && user.pfp ? String(user.pfp) : '';
    if (pfp) {
      return '<div class="side-avatar"><img src="' + esc(pfp) + '" alt=""></div>';
    }
    var initial = user && user.username ? String(user.username).charAt(0).toUpperCase() : '?';
    return '<div class="side-avatar">' + esc(initial) + '</div>';
  }

  function renderSidebarProfile(user) {
    var box = document.getElementById('sidebarProfile');
    if (!box) return;
    box.removeAttribute('data-rendered');
    if (user) {
      var pts = user.points || 0;
      box.innerHTML =
        '<div class="profile-row">' +
        avatarHtml(user) +
        '<div class="p-info">' +
        '<div class="p-name"><a href="/user/' + encodeURIComponent(user.username) + '" data-link>' + esc(user.username) + '</a>' + roleBadge(user.role) + '</div>' +
        '<div class="p-sub"><span class="points-pill"><span class="gem">◆</span>' + pts + ' pts</span></div>' +
        '</div></div>' +
        '<div class="p-actions"><a href="/" data-logout class="btn btn-grey">Logout</a></div>';
    } else {
      box.innerHTML =
        '<div class="profile-row">' +
        '<div class="side-avatar">?</div>' +
        '<div class="p-info">' +
        '<div class="p-name">Guest</div>' +
        '<div class="p-sub">Not logged in</div>' +
        '</div></div>' +
        '<div class="p-actions">' +
        '<a href="/login" data-link class="btn btn-gold">Login</a>' +
        '<a href="/register" data-link class="btn btn-grey">Register</a>' +
        '</div>';
    }
  }

  function refreshSidebarProfile() {
    return api('/session').then(function (r) {
      var u = r && r.ok ? r.user : null;
      renderSidebarProfile(u);
      return u;
    }).catch(function () {
      return null;
    });
  }

  function pointsToast(n) {
    if (!n) return;
    var old = document.querySelector('.points-toast');
    if (old) old.parentNode.removeChild(old);
    var t = document.createElement('div');
    t.className = 'points-toast';
    t.textContent = '+' + n + (n === 1 ? ' point' : ' points') + ' ◆';
    document.body.appendChild(t);
    setTimeout(function () {
      if (t.parentNode) t.parentNode.removeChild(t);
    }, 2600);
  }

  // ------------------------------------------------------------ sponsor banners (top of main)

  function renderAds() {
    api('/ads').then(function (data) {
      var ads = data && data.ok && data.ads ? data.ads : {};
      var slots = [
        { el: 'adTop1', pos: 'left1' },
        { el: 'adTop2', pos: 'right1' },
        { el: 'adLeft1', pos: 'left1' },
        { el: 'adLeft2', pos: 'left2' },
        { el: 'adRight1', pos: 'right1' },
        { el: 'adRight2', pos: 'right2' },
      ];
      slots.forEach(function (s) {
        var slot = document.getElementById(s.el);
        if (!slot) return;
        var inner = document.getElementById(s.el + 'Inner');
        if (!inner) return;
        var ad = ads[s.pos] || null;
        if (ad && ad.image) {
          slot.className = slot.className.replace(/\bempty\b/g, '').trim() || 'ad-banner';
          var wrap = ad.link
            ? '<a href="' + esc(ad.link) + '" target="_blank" rel="noopener nofollow" style="display:block">'
            : '';
          var close = ad.link ? '</a>' : '';
          inner.innerHTML =
            wrap +
            '<img src="' + esc(ad.image) + '" alt="Advertisement">' +
            close;
        } else {
          if (slot.className.indexOf('ad-banner') !== -1 || slot.className.indexOf('empty') === -1) {
            slot.classList.add('empty');
          }
          inner.innerHTML =
            '<strong>Buy 1 week</strong> <span>15 euros — contact an admin</span>';
        }
      });
    });
  }

  // ------------------------------------------------------------ home widgets (backend-fed)

  function userNameCell(username, role) {
    return (
      '<span class="username"><a href="/user/' + encodeURIComponent(username) + '" data-link>' +
      esc(username) +
      '</a></span>' +
      roleBadge(role)
    );
  }

  function renderTopOperatives() {
    var list = document.getElementById('topOperatives');
    if (!list) return;
    api('/widgets/operatives').then(function (data) {
      var rows = data && data.ok && data.operatives ? data.operatives : [];
      if (!rows.length) {
        list.innerHTML = '<li><em>No data available</em></li>';
        return;
      }
      list.innerHTML = rows
        .map(function (u) {
          var activity =
            (u.paste_count || 0) + (u.comment_count || 0) + (u.forum_count || 0);
          var pts = typeof u.points === 'number' ? u.points : activity;
          return (
            '<li>' +
            '<span>' + userNameCell(u.username, u.role) + '</span>' +
            '<span class="widget-value">' + pts + ' pts</span>' +
            '</li>'
          );
        })
        .join('');
    }).catch(function () {
      list.innerHTML = '<li><em>No data available</em></li>';
    });
  }

  function renderRecentDispatches() {
    var list = document.getElementById('recentDispatches');
    if (!list) return;
    api('/widgets/dispatches').then(function (data) {
      var rows = data && data.ok && data.dispatches ? data.dispatches : [];
      if (!rows.length) {
        list.innerHTML = '<li><em>No data available</em></li>';
        return;
      }
      list.innerHTML = rows
        .map(function (d) {
          return (
            '<li>' +
            '<span><a href="/forum/' + esc(d.category) + '/' + d.id + '" data-link>' + esc(d.title) + '</a></span>' +
            '<span class="widget-value">' + fmtDate(d.created_at) + '</span>' +
            '</li>'
          );
        })
        .join('');
    }).catch(function () {
      list.innerHTML = '<li><em>No data available</em></li>';
    });
  }

  function renderServerStatus() {
    var meta = document.getElementById('serverUptime');
    if (!meta) return;
    api('/stats').then(function (data) {
      if (!data || !data.ok) {
        meta.textContent = 'Status: unavailable';
        return;
      }
      var since = data.since ? fmtDate(data.since) : '—';
      meta.innerHTML =
        'Active since <span class="widget-value">' + esc(since) + '</span><br>' +
        '<span class="widget-value">' + (data.users || 0) + '</span> members &middot; ' +
        '<span class="widget-value">' + (data.forum_posts || 0) + '</span> dispatches';
    }).catch(function () {
      meta.textContent = 'Status: unavailable';
    });
  }

  function renderRecentUsers() {
    var list = document.getElementById('recentUsers');
    if (!list) return;
    api('/widgets/recent-users').then(function (data) {
      var rows = data && data.ok && data.users ? data.users : [];
      if (!rows.length) {
        list.innerHTML = '<li><em>No data available</em></li>';
        return;
      }
      list.innerHTML = rows
        .map(function (u) {
          return (
            '<li>' +
            '<span>' + userNameCell(u.username, u.role) + '</span>' +
            '<span class="widget-value">' + fmtDate(u.created_at) + '</span>' +
            '</li>'
          );
        })
        .join('');
    }).catch(function () {
      list.innerHTML = '<li><em>No data available</em></li>';
    });
  }

  function renderWidgets() {
    renderTopOperatives();
    renderRecentDispatches();
    renderRecentUsers();
    renderServerStatus();
  }

  // ------------------------------------------------------------ breadcrumb

  var CATEGORIES = ['gaming', 'breach', 'stealer'];

  function cap(s) {
    return String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
  }

  function renderBreadcrumb(path) {
    var parts = String(path || '').split('/').filter(Boolean);
    if (!parts.length) return '';

    var trail = [];
    var head = parts[0];
    if (head === 'forum') {
      trail.push({ label: 'Forum', url: '/forum' });
      if (parts[1] && CATEGORIES.indexOf(parts[1]) !== -1) {
        trail.push({
          label: cap(parts[1]),
          url: parts.length > 2 ? '/forum/' + parts[1] : null,
        });
      }
    } else if (head === 'paste') {
      trail.push({ label: 'Pastes', url: '/pastes' });
    } else if (head === 'user') {
      trail.push({ label: 'Users', url: '/users' });
      if (parts[1]) trail.push({ label: parts[1], url: null });
    } else if (head === 'pastes') {
      trail.push({ label: 'Pastes', url: null });
    } else if (head === 'users') {
      trail.push({ label: 'Users', url: null });
    } else if (head === 'upgrade') {
      trail.push({ label: 'Quests', url: null });
    } else if (head === 'admin') {
      trail.push({ label: 'Admin', url: null });
    } else if (head === 'tos') {
      trail.push({ label: 'Terms of Service', url: null });
    } else if (head === 'login') {
      trail.push({ label: 'Login', url: null });
    } else if (head === 'register') {
      trail.push({ label: 'Register', url: null });
    } else if (head === 'upload') {
      trail.push({ label: 'New Paste', url: null });
    } else {
      trail.push({ label: cap(head), url: null });
    }

    var html = '<div class="breadcrumb">';
    html += '<a href="/" data-link style="color:var(--accent-gold)">[ Index ]</a>';
    trail.forEach(function (c) {
      html += ' > ';
      if (c.url) {
        html +=
          '<a href="' + c.url + '" data-link style="color:var(--accent-gold)">[ ' +
          esc(c.label) + ' ]</a>';
      } else {
        html += '<span style="color:var(--text-bright)">[ ' + esc(c.label) + ' ]</span>';
      }
    });
    html += '</div>';
    return html;
  }

  function renderBreadcrumbForLocation() {
    var bc = document.getElementById('breadcrumbContainer');
    if (!bc) return;
    // Server-rendered pages provide their own (more precise) crumb.
    if (bc.innerHTML.trim()) return;
    // Also skip if there's already a breadcrumb rendered elsewhere on the page
    if (document.querySelector('.breadcrumb')) return;
    bc.innerHTML = renderBreadcrumb(location.pathname);
  }

  // ------------------------------------------------------------ global live chat (popup)

  var chatState = {
    enabled: false,
    lastId: 0,
    blockStart: 0,
    polling: null,
  };

  function chatShell() {
    if (document.getElementById('global-chat')) return;
    var host = document.getElementById('chatPopupBody') || document.getElementById('sidebarChat');
    if (!host) return;
    var wrap = document.createElement('div');
    wrap.id = 'global-chat';
    wrap.innerHTML =
      '<div class="chat-head">' +
      '<span><span class="chat-dot">●</span> Global Live Chat</span>' +
      '<span style="display:inline-flex;align-items:center;gap:8px"><span class="small">2h reset</span>' +
      '<button type="button" class="chat-close" id="chatCloseBtn" aria-label="Close chat">×</button></span>' +
      '</div>' +
      '<div class="chat-body" id="chatBody">' +
      '<div class="chat-empty" id="chatEmpty">No messages yet. Say something!</div>' +
      '</div>' +
      '<div class="chat-input">' +
      '<input type="text" id="chatInput" placeholder="Type a message…" maxlength="500">' +
      '<button class="btn btn-green" id="chatSendBtn">Send</button>' +
      '</div>';
    host.appendChild(wrap);
  }

  function renderChatMessage(m) {
    var roleClass = 'msg-' + (m.role || 'member');
    var roleBadgeHtml = '';
    if (m.role && m.role !== 'member') {
      roleBadgeHtml =
        ' <span style="font-size:9px;opacity:.75;margin-left:6px">' + esc(ROLE_LABELS[m.role] || m.role) + '</span>' ;
    }
    return (
      '<div class="chat-msg ' + roleClass + '">' +
      '<div class="msg-user">' + esc(m.username || 'Anonymous') + roleBadgeHtml + '</div>' +
      '<div class="msg-text">' + esc(m.message) + '</div>' +
      '<div class="msg-time">' + esc(fmtDate(m.timestamp)) + '</div>' +
      '</div>'
    );
  }

  function loadChatMessages() {
    api('/chat/messages').then(function (data) {
      if (!data || !data.ok) return;
      var messages = data.messages || [];
      var body = document.getElementById('chatBody');
      var empty = document.getElementById('chatEmpty');
      if (!body) return;

      // When the 2-hour block rolls over, wipe the visible chat.
      if (data.blockStart && chatState.blockStart && data.blockStart !== chatState.blockStart) {
        body.innerHTML = '';
        chatState.lastId = 0;
        if (empty) empty.style.display = 'block';
      }
      chatState.blockStart = data.blockStart || chatState.blockStart;

      if (messages.length) {
        if (empty) empty.style.display = 'none';
        var newMsgs = messages.filter(function (m) {
          return m.id > chatState.lastId;
        });
        if (newMsgs.length) {
          chatState.lastId = Math.max.apply(
            null,
            newMsgs.map(function (m) {
              return m.id;
            })
          );
          var html = '';
          newMsgs.forEach(function (m) {
            html += renderChatMessage(m);
          });
          body.insertAdjacentHTML('beforeend', html);
          body.scrollTop = body.scrollHeight;
        }
      } else if (empty && chatState.lastId === 0) {
        empty.style.display = 'block';
      }
    });
  }

  function startChatPolling() {
    loadChatMessages();
    if (!chatState.polling) chatState.polling = setInterval(loadChatMessages, 3000);
  }

  function setChatOpen(open) {
    var popup = document.getElementById('chatPopup');
    var chat = document.getElementById('global-chat');
    if (!chat && !popup) return;
    if (open) {
      chatState.enabled = true;
      if (popup) popup.classList.add('open');
      if (chat) chat.style.display = 'flex';
      document.body.classList.add('chat-open');
      chatState.lastId = 0;
      var body = document.getElementById('chatBody');
      if (body) body.innerHTML = '';
      var empty = document.getElementById('chatEmpty');
      if (empty) empty.style.display = 'block';
      startChatPolling();
      var input = document.getElementById('chatInput');
      if (input) setTimeout(function () { input.focus(); }, 60);
    } else {
      chatState.enabled = false;
      if (popup) popup.classList.remove('open');
      document.body.classList.remove('chat-open');
      if (chatState.polling) {
        clearInterval(chatState.polling);
        chatState.polling = null;
      }
    }
  }

  function toggleChat() {
    setChatOpen(!chatState.enabled);
  }

  function initChatSend() {
    var input = document.getElementById('chatInput');
    var btn = document.getElementById('chatSendBtn');
    if (!input || !btn) return;
    function send() {
      var text = input.value.trim();
      if (!text) return;
      btn.disabled = true;
      api('/chat/messages', { method: 'POST', body: { message: text } }).then(function (r) {
        btn.disabled = false;
        input.value = '';
        if (r && r.ok && r.message) {
          var body = document.getElementById('chatBody');
          var empty = document.getElementById('chatEmpty');
          if (empty) empty.style.display = 'none';
          if (body) {
            body.insertAdjacentHTML('beforeend', renderChatMessage(r.message));
            body.scrollTop = body.scrollHeight;
            chatState.lastId = Math.max(chatState.lastId, r.message.id);
          }
        } else {
          alert((r && r.error) || 'Send failed');
        }
      });
    }
    btn.addEventListener('click', send);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });
  }

  function initChatToggle() {
    ['chatToggleBtn', 'chatFab'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn || btn.getAttribute('data-bound')) return;
      btn.setAttribute('data-bound', '1');
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        toggleChat();
      });
    });
    var closeBtn = document.getElementById('chatCloseBtn');
    if (closeBtn && !closeBtn.getAttribute('data-bound')) {
      closeBtn.setAttribute('data-bound', '1');
      closeBtn.addEventListener('click', function () { setChatOpen(false); });
    }
  }

  // ------------------------------------------------------------ logout

  function initLogout() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a[data-logout]') : null;
      if (!a) return;
      e.preventDefault();
      api('/session', { method: 'DELETE' }).then(function () {
        try {
          localStorage.removeItem(TOKEN_KEY);
        } catch (err) {
          /* ignore */
        }
        location.href = '/';
      });
    });
  }

  // ------------------------------------------------------------ boot

  function boot() {
    renderAds();
    renderServerStatus();
    renderBreadcrumbForLocation();
    chatShell();
    initChatToggle();
    initChatSend();
    initLogout();
    // Server-rendered pages already have their profile widget; only fill
    // it from the session when the shell left it empty (SPA / static pages).
    var box = document.getElementById('sidebarProfile');
    if (box && box.getAttribute('data-rendered') !== 'server') {
      refreshSidebarProfile();
    }
  }

  window.FedChrome = {
    esc: esc,
    fmtDate: fmtDate,
    renderAds: renderAds,
    renderWidgets: renderWidgets,
    renderBreadcrumb: renderBreadcrumb,
    renderBreadcrumbForLocation: renderBreadcrumbForLocation,
    toggleChat: toggleChat,
    setChatOpen: setChatOpen,
    renderSidebarProfile: renderSidebarProfile,
    refreshSidebarProfile: refreshSidebarProfile,
    pointsToast: pointsToast,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
