/* ============================================================
   Fedwiki Forum - client application
   Vanilla JS SPA: History API router, auth, pastes, profiles,
   admin panel, search, ad slots. No frameworks.
   ============================================================ */

(function () {
  'use strict';

  var TOKEN_KEY = 'fw_token';
  var view = document.getElementById('view');
  var navAccount = document.getElementById('navAccount');

  var state = {
    user: null,
    adminToken: null,
    adminAuthed: false,
    search: '',
    homePage: 1,
    pastesPage: 1,
  };

  // ------------------------------------------------------------ api

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    var authToken = opts.admin ? (state.user && state.user.role === 'admin' ? token() : state.adminToken) : token();
    if (authToken) headers['Authorization'] = 'Bearer ' + authToken;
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
            return { ok: false, error: 'Server returned an unreadable response (' + r.status + ')' };
          })
          .then(function (data) {
            if (!r.ok && data && data.error === undefined) {
              data = { ok: false, error: 'Request failed (' + r.status + ')' };
            }
            return data;
          });
      })
      .catch(function () {
        return { ok: false, error: 'Network error. The forum API could not be reached.' };
      });
  }

  function token() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch (e) {
      return null;
    }
  }

  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  // ------------------------------------------------------------ utils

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

  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function mediaUrl(ref) {
    var v = String(ref || '');
    if (v.indexOf('media:') === 0) return '/api/media/' + v.slice(6);
    return v || '';
  }

  function profileImg(ref) {
    var src = mediaUrl(ref);
    if (!src) return 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><rect fill="%230b0b0b" width="100%" height="100%"/><text x="50%" y="50%" fill="%233b3b3b" font-family="Verdana" font-size="10" text-anchor="middle" dominant-baseline="middle">-</text></svg>';
    return src;
  }

  function roleBadge(role) {
    if (!role || role === 'member') return '';
    var labels = { officer: 'Officer', fedded: 'Fedded', swatted: 'Swatted', admin: 'Admin' };
    return ' <span class="role-tag role-' + esc(role) + '">' + esc(labels[role] || role) + '</span>';
  }

  function userNameCell(username, role, banned) {
    var cls = banned ? 'username-banned' : 'username';
    return (
      '<span class="' + cls + '"><a href="/user/' + encodeURIComponent(username) + '" data-link>' +
      esc(username) +
      '</a></span>' +
      roleBadge(role)
    );
  }

  // Breadcrumb navigation (shared implementation lives in /chrome.js)
  function renderBreadcrumb(path) {
    if (window.FedChrome && window.FedChrome.renderBreadcrumb) {
      return window.FedChrome.renderBreadcrumb(path);
    }
    return '<div class="breadcrumb"><a href="/" data-link>[ Index ]</a></div>';
  }

  function readAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(reader.result);
      };
      reader.onerror = function () {
        reject(new Error('File could not be read'));
      };
      reader.readAsDataURL(file);
    });
  }

  function uploadFile(file, kind) {
    return readAsDataUrl(file).then(function (dataUrl) {
      return api('/media', { method: 'POST', body: { kind: kind, data: dataUrl } }).then(function (r) {
        if (!r.ok) throw new Error(r.error || 'Upload failed');
        return r.ref;
      });
    });
  }

  // ------------------------------------------------------------ router

  var routes = [
    { re: /^\/?$/, handler: renderHome },
    { re: /^\/pastes$/, handler: renderPastes },
    { re: /^\/paste\/(\d+)$/, handler: renderPaste },
    { re: /^\/upload$/, handler: renderUpload },
    { re: /^\/users$/, handler: renderUsers },
    { re: /^\/user\/([^/]+)$/, handler: renderProfile },
    { re: /^\/profile$/, handler: renderMyProfile },
    { re: /^\/login$/, handler: renderLogin },
    { re: /^\/register$/, handler: renderRegister },
    { re: /^\/upgrades?$/, handler: renderUpgrade },
    { re: /^\/tos$/, handler: renderTos },
    { re: /^\/admin$/, handler: renderAdmin },
    { re: /^\/forum$/, handler: renderForumIndex },
    { re: /^\/forum\/([a-z]+)$/, handler: renderForumCategory },
    { re: /^\/forum\/([a-z]+)\/(\d+)$/, handler: renderForumPost },
    { re: /^\/services$/, handler: renderServices },
    { re: /^\/services\/(\d+)\/success$/, handler: renderServiceSuccess },
    { re: /^\/services\/(\d+)$/, handler: renderServiceDetail },
  ];

  function navigate(path, replace) {
    if (replace) history.replaceState({}, '', path);
    else history.pushState({}, '', path);
    route();
  }

  function route() {
    var path = location.pathname;
    setActiveNav(path);
    var bc = document.getElementById('breadcrumbContainer');
    if (bc) bc.innerHTML = renderBreadcrumb(path);
    for (var i = 0; i < routes.length; i++) {
      var m = path.match(routes[i].re);
      if (m) {
        routes[i].handler(m);
        window.scrollTo(0, 0);
        return;
      }
    }
    renderNotFound();
  }

  function setActiveNav(path) {
    var links = document.querySelectorAll('.side-link[data-nav]');
    var active = path === '/' ? '/' : path.split('/')[1];
    for (var i = 0; i < links.length; i++) {
      var nav = links[i].getAttribute('data-nav');
      var match = nav === '/' ? path === '/' : path.indexOf(nav) === 0;
      if (match) links[i].classList.add('active');
      else links[i].classList.remove('active');
    }
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[data-link]') : null;
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) !== '/') return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  });

  window.addEventListener('popstate', route);

  // ------------------------------------------------------------ chrome

  function renderAccount() {
    var profileLink = document.getElementById('navProfile');
    if (window.FedChrome && window.FedChrome.renderSidebarProfile) {
      window.FedChrome.renderSidebarProfile(state.user);
    }
    if (profileLink) {
      if (state.user) {
        profileLink.href = '/profile';
        profileLink.setAttribute('data-nav', '/profile');
        profileLink.style.display = 'flex';
      } else {
        profileLink.style.display = 'none';
      }
    }
    var adminLink = document.querySelector('.admin-link');
    if (adminLink) {
      adminLink.style.display = (state.adminAuthed || (state.user && state.user.role === 'admin')) ? 'flex' : 'none';
    }
  }

  // After earning points, refresh the sidebar balance and show a toast.
  function refreshUserPoints(earned) {
    api('/session').then(function (r) {
      if (r && r.ok && r.user) {
        state.user = r.user;
        renderAccount();
      }
    });
    if (earned && window.FedChrome && window.FedChrome.pointsToast) {
      window.FedChrome.pointsToast(earned);
    }
  }

  function msg(kind, text) {
    return '<div class="msg msg-' + kind + '">' + esc(text) + '</div>';
  }

  function panel(title, body) {
    return (
      '<div class="panel"><div class="panel-head">' + esc(title) + '</div><div class="panel-body">' + body + '</div></div>'
    );
  }

  // ------------------------------------------------------------ pagination

  function pageLinks(page, totalPages) {
    var links = [];
    if (totalPages <= 10) {
      for (var i = 1; i <= totalPages; i++) links.push(i);
    } else {
      links.push(1);
      if (page > 3) links.push('...');
      var start = Math.max(2, page - 2);
      var end = Math.min(totalPages - 1, page + 2);
      for (var i = start; i <= end; i++) links.push(i);
      if (page < totalPages - 2) links.push('...');
      links.push(totalPages);
    }
    return links;
  }

  function renderPagination(pag, kind) {
    var page = pag.page || 1;
    var totalPages = pag.totalPages || 1;
    if (totalPages <= 1) return '';
    var html = '<div class="pagination">';
    html +=
      '<a href="#" data-page="' +
      (page - 1) +
      '" data-kind="' +
      kind +
      '" class="' +
      (page <= 1 ? 'disabled' : '') +
      '">« Prev</a>';
    var links = pageLinks(page, totalPages);
    for (var i = 0; i < links.length; i++) {
      var p = links[i];
      if (p === '...') {
        html += '<span class="disabled">…</span>';
      } else if (p === page) {
        html += '<span class="current">' + p + '</span>';
      } else {
        html += '<a href="#" data-page="' + p + '" data-kind="' + kind + '">' + p + '</a>';
      }
    }
    html +=
      '<a href="#" data-page="' +
      (page + 1) +
      '" data-kind="' +
      kind +
      '" class="' +
      (page >= totalPages ? 'disabled' : '') +
      '">Next »</a>';
    html += '</div>';
    return html;
  }

  function wirePagination(kind) {
    var plinks = view.querySelectorAll('.pagination a[data-kind="' + kind + '"]');
    for (var i = 0; i < plinks.length; i++) {
      plinks[i].addEventListener('click', function (e) {
        if (this.classList.contains('disabled')) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        var p = Number(this.getAttribute('data-page'));
        if (p >= 1) {
          if (kind === 'home') state.homePage = p;
          else state.pastesPage = p;
          if (kind === 'home') renderHome();
          else renderPastes();
        }
      });
    }
  }

  // ------------------------------------------------------------ views

  function renderNotFound() {
    view.innerHTML =
      panel(
        'Error',
        '<p>The page you requested does not exist.</p><p><a href="/" data-link class="btn">Back to home</a></p>'
      );
  }

  function renderTos() {
    fetch('/tos.html')
      .then(function (r) {
        return r.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var main = doc.querySelector('main.content');
        view.innerHTML = main ? main.innerHTML : html;
        var h = doc.querySelector('main.content .panel');
        if (h) view.innerHTML = h.outerHTML;
      })
      .catch(function () {
        view.innerHTML = panel('Terms of Service', msg('error', 'The Terms of Service could not be loaded.'));
      });
  }

  function renderHome() {
    var q = state.search;
    var page = state.homePage || 1;
    Promise.all([
      api('/pastes?q=' + encodeURIComponent(q) + '&page=' + page + '&perPage=10'),
      api('/stats'),
      api('/forum/categories')
    ]).then(function (results) {
      var data = results[0];
      var stats = results[1].ok ? results[1] : { users: 0, pastes: 0, forum_posts: 0, comments: 0, newest: null };
      var catsData = results[2] && results[2].ok ? results[2] : { categories: [] };
      var pastes = data.ok && data.pastes ? data.pastes : [];
      var pag = data && data.pagination ? data.pagination : { page: 1, perPage: 5, total: 0, totalPages: 1 };
      var rows = '';
      if (pastes.length) {
        rows = pastes
          .map(function (p) {
            return (
              '<tr>' +
              '<td class="num">' + p.views + '</td>' +
              '<td class="num">' + p.comment_count + '</td>' +
              '<td><a href="/paste/' + p.id + '" data-link class="paste-title">' + esc(p.title) + '</a>' +
              (p.pinned ? '<span class="pinned-flag">Pinned</span>' : '') +
              (p.is_private ? '<span class="private-flag">Private</span>' : '') +
              '</td>' +
              '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
              '<td class="date">' + fmtDate(p.created_at) + '</td>' +
              '</tr>'
            );
          })
          .join('');
      } else {
        rows = '<tr class="empty-row"><td colspan="5">No pastes found.</td></tr>';
      }

      var statsHtml =
        '<div class="stats-box">' +
        '<div class="stat-card"><span class="stat-number">' + (stats.users || 0) + '</span><span class="stat-label">Total Users</span></div>' +
        '<div class="stat-card"><span class="stat-number">' + (stats.pastes || 0) + '</span><span class="stat-label">Total Pastes</span></div>' +
        '<div class="stat-card"><span class="stat-number">' + (stats.forum_posts || 0) + '</span><span class="stat-label">Forum Posts</span></div>' +
        '<div class="stat-card"><span class="stat-number">' + (stats.comments || 0) + '</span><span class="stat-label">Comments</span></div>' +
        '</div>';

      var welcomePanel = panel(
        'Welcome',
        '<p style="font-size:13px;color:var(--text-dim);margin-bottom:12px">' +
          'Fedwiki Forum is a community message board. Publish pastes, open forum threads and earn points to claim exclusive roles.' +
          '</p>' +
          '<div class="searchbar">' +
          '<input type="search" id="homeSearch" placeholder="Search pastes by title or content" value="' + esc(q) + '">' +
          '<button class="btn btn-cyan" id="homeSearchBtn">Search</button>' +
          '<a href="/upload" data-link class="btn btn-gold">Add Paste</a>' +
          '</div>'
      );

      var latestPanel = panel(
        q ? 'Search Results' : 'Latest Pastes',
        '<table class="raw"><thead><tr>' +
          '<th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Author</th><th>Date Added</th>' +
          '</tr></thead><tbody>' +
          rows +
          '</tbody></table>' +
          renderPagination(pag, 'home')
      );

      var catNames = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };
      var catDescs = {
        gaming: 'Game threads, releases and discussion.',
        breach: 'Breach news, dumps and discussion.',
        stealer: 'Stealer logs, builders and discussion.',
      };
      var forumRows = (catsData.categories || [])
        .map(function (c) {
          var latestHtml = c.latest
            ? '<div class="forum-cat-latest">Latest: <a href="/forum/' + esc(c.slug) + '/' + c.latest.id + '" data-link>' +
              esc(c.latest.title) + '</a> by ' + userNameCell(c.latest.author, c.latest.author_role, false) +
              ' &middot; ' + fmtDate(c.latest.created_at) + '</div>'
            : '<div class="forum-cat-latest">No threads yet.</div>';
          return (
            '<div class="forum-cat-row">' +
            '<div><a class="forum-cat-name" href="/forum/' + esc(c.slug) + '" data-link>' + esc(catNames[c.slug] || c.slug) + '</a>' +
            '<div class="forum-cat-desc">' + esc(catDescs[c.slug] || '') + '</div>' + latestHtml + '</div>' +
            '<div class="forum-cat-counts"><b>' + c.threads + '</b> threads<br><b>' + c.comments + '</b> posts</div>' +
            '</div>'
          );
        })
        .join('');
      if (!forumRows) forumRows = '<div class="empty-row" style="padding:14px 16px">No categories available.</div>';
      var forumsPanel = panel('Forum', forumRows);

      var statsWidget =
        '<div class="sidebar-widget">' +
        '<div class="widget-head">Forum Statistics</div>' +
        '<div class="widget-body">' +
        '<div class="kv"><span class="k">Threads</span><span class="v">' + (stats.forum_posts || 0) + '</span></div>' +
        '<div class="kv"><span class="k">Posts</span><span class="v">' + (stats.comments || 0) + '</span></div>' +
        '<div class="kv"><span class="k">Members</span><span class="v">' + (stats.users || 0) + '</span></div>' +
        '<div class="kv"><span class="k">Newest member</span><span class="v">' +
        (stats.newest ? userNameCell(stats.newest.username, stats.newest.role, false) : '-') +
        '</span></div>' +
        '</div></div>';

      var dispatchesWidget =
        '<div class="sidebar-widget">' +
        '<div class="widget-head">Recent Forum Dispatches</div>' +
        '<div class="widget-body"><ul class="widget-list" id="recentDispatches"><li><em>Loading...</em></li></ul></div>' +
        '</div>';

      var operativesWidget =
        '<div class="sidebar-widget">' +
        '<div class="widget-head">Top Operatives</div>' +
        '<div class="widget-body"><ul class="widget-list" id="topOperatives"><li><em>Loading...</em></li></ul></div>' +
        '</div>';

      var recentUsersWidget =
        '<div class="sidebar-widget">' +
        '<div class="widget-head">Recent Users</div>' +
        '<div class="widget-body"><ul class="widget-list" id="recentUsers"><li><em>Loading...</em></li></ul></div>' +
        '</div>';

      view.innerHTML =
        statsHtml +
        '<div class="home-grid">' +
        '<div>' + welcomePanel + forumsPanel + latestPanel + '</div>' +
        '<div>' + dispatchesWidget + operativesWidget + recentUsersWidget + statsWidget + '</div>' +
        '</div>';

      var input = document.getElementById('homeSearch');
      var btn = document.getElementById('homeSearchBtn');
      function doSearch() {
        state.search = (input.value || '').trim();
        state.homePage = 1;
        renderHome();
      }
      if (btn) btn.addEventListener('click', doSearch);
      if (input) {
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') doSearch();
        });
      }

      wirePagination('home');
      if (window.FedChrome) window.FedChrome.renderWidgets();
    });
  }

  function renderPastes() {
    var page = state.pastesPage || 1;
    api('/pastes?page=' + page).then(function (data) {
      var pastes = data.ok && data.pastes ? data.pastes : [];
      var pag = data && data.pagination ? data.pagination : { page: 1, perPage: 5, total: 0, totalPages: 1 };
      var rows = '';
      if (pastes.length) {
        rows = pastes
          .map(function (p) {
            return (
              '<tr>' +
              '<td class="num">' + p.views + '</td>' +
              '<td class="num">' + p.comment_count + '</td>' +
              '<td><a href="/paste/' + p.id + '" data-link class="paste-title">' + esc(p.title) + '</a>' +
              (p.pinned ? '<span class="pinned-flag">Pinned</span>' : '') +
              (p.is_private ? '<span class="private-flag">Private</span>' : '') +
              '</td>' +
              '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
              '<td class="date">' + fmtDate(p.created_at) + '</td>' +
              '</tr>'
            );
          })
          .join('');
      } else {
        rows = '<tr class="empty-row"><td colspan="5">No pastes have been posted yet.</td></tr>';
      }
      view.innerHTML =
        panel(
          'All Pastes',
          '<table class="raw"><thead><tr>' +
            '<th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Author</th><th>Date Added</th>' +
            '</tr></thead><tbody>' +
            rows +
            '</tbody></table>' +
            renderPagination(pag, 'pastes')
        );

      wirePagination('pastes');
    });
  }

  function renderPaste(m) {
    var id = m[1];
    api('/pastes/' + id).then(function (data) {
      if (!data.ok) {
        view.innerHTML = panel('Paste', msg('error', data.error || 'Paste could not be loaded.'));
        return;
      }
      var p = data.paste;
      // Client-side ChaCha20 decryption for encrypted private pastes.
      // The key lives only in this browser's localStorage; the server never sees it.
      if (p.is_encrypted && window.FedCrypto) {
        try {
          var stored = localStorage.getItem('fw_paste_key_' + p.id);
          if (stored) {
            var k = JSON.parse(stored);
            var key = new Uint8Array(k.key);
            var nonce = new Uint8Array(k.nonce);
            var dec = window.FedCrypto.decryptString(key, p.content);
            if (dec !== null) p.content = dec;
            else p.content = '[Encrypted paste: could not decrypt (key mismatch).]';
          } else {
            p.content = '[Encrypted paste: encryption key not found in this browser.]';
          }
        } catch (e) {
          p.content = '[Encrypted paste: decryption unavailable.]';
        }
      }
      var comments = (data.comments || [])
        .map(function (c) {
          return (
            '<div class="comment"><div class="comment-head">' +
            userNameCell(c.author, null, false) +
            ' &middot; ' +
            fmtDate(c.created_at) +
            '</div><div class="comment-body">' +
            esc(c.content) +
            '</div></div>'
          );
        })
        .join('');

      var isOwner = state.user && state.user.username === p.author;
      var isAdmin = state.user && state.user.role === 'admin';
      var canDelete = isAdmin || isOwner;
      var canPin = state.user && state.user.limits && state.user.limits.canPin && isOwner;

      var commentForm = state.user
        ? '<div class="form-row"><label for="cBody">Add comment</label>' +
          '<textarea id="cBody" placeholder="Write a comment"></textarea></div>' +
          '<div class="btn-row"><button class="btn" id="commentBtn">Post comment</button></div>'
        : '<p class="small">You must <a href="/login" data-link>log in</a> to comment.</p>';

      view.innerHTML =
        panel(
          'Paste',
          '<div class="paste-meta-line">Posted by ' +
            userNameCell(p.author, p.author_role, p.author_banned) +
            ' on ' +
            fmtDate(p.created_at) +
            ' &middot; ' +
            p.views +
            ' view(s) &middot; ' +
            p.comment_count +
            ' comment(s)' +
            (p.pinned ? ' <span class="pinned-flag">Pinned</span>' : '') +
            (p.is_private ? ' <span class="private-flag">Private</span>' : '') +
            '</div>' +
            '<h2 style="font-size:14px;color:var(--text-bright);margin-bottom:8px">' +
            esc(p.title) +
            '</h2>' +
            '<pre class="paste-body">' +
            esc(p.content) +
            '</pre>' +
            (canDelete || canPin
              ? '<div class="btn-row" style="margin-top:12px">' +
                (canDelete ? '<button class="btn btn-red" id="delPasteBtn">Delete paste</button>' : '') +
                (canPin ? '<button class="btn" id="pinPasteBtn">Pin to top (1h)</button>' : '') +
                '</div>'
              : '')
        ) +
        panel('Comments (' + p.comment_count + ')', (comments || '<p class="small">No comments yet.</p>') + commentForm);

      var del = document.getElementById('delPasteBtn');
      if (del) {
        del.addEventListener('click', function () {
          if (!confirm('Delete this paste permanently?')) return;
          api('/pastes/' + id, { method: 'DELETE' }).then(function (r) {
            if (r.ok) navigate('/pastes');
            else alert(r.error || 'Delete failed');
          });
        });
      }

      var pin = document.getElementById('pinPasteBtn');
      if (pin) {
        pin.addEventListener('click', function () {
          api('/pastes/' + id + '/pin', { method: 'POST' }).then(function (r) {
            if (r.ok) {
              alert('Paste pinned for one hour.');
              renderPaste(m);
            } else alert(r.error || 'Pin failed');
          });
        });
      }

      var cb = document.getElementById('commentBtn');
      if (cb) {
        cb.addEventListener('click', function () {
          var body = document.getElementById('cBody').value;
          api('/pastes/' + id + '/comments', { method: 'POST', body: { content: body } }).then(function (r) {
            if (r.ok) renderPaste(m);
            else alert(r.error || 'Comment failed');
          });
        });
      }
    });
  }

  function renderUpload() {
    if (!state.user) {
      view.innerHTML = panel(
        'Add Paste',
        msg('warn', 'You must log in to publish a paste.') +
          '<p><a href="/login" data-link class="btn">Login</a> <a href="/register" data-link class="btn btn-grey">Register</a></p>'
      );
      return;
    }

    var limits = state.user.limits || {};
    var canPrivate = limits.privates > 0;
    var privateBox = canPrivate
      ? '<div class="checkline" style="margin-bottom:11px">' +
        '<input type="checkbox" id="isPrivate"><label for="isPrivate" style="margin:0;text-transform:none">Mark as private (' +
        limits.privates +
        ' allowed, ' +
        (state.user.stats ? state.user.stats.privates : 0) +
        ' used)</label></div>'
      : '<p class="small" style="margin-bottom:11px">Private pastes require an Officer, Fedded or Swatted role. ' +
        '<a href="/upgrade" data-link>See upgrades</a>.</p>';

    view.innerHTML = panel(
      'Add Paste',
      '<div id="formMsg"></div>' +
        '<div class="form-row"><label for="pTitle">Title</label><input type="text" id="pTitle" maxlength="200"></div>' +
        '<div class="form-row"><label for="pContent">Content</label><textarea id="pContent" style="min-height:220px"></textarea></div>' +
        privateBox +
        '<div class="btn-row"><button class="btn" id="publishBtn">Publish paste</button>' +
        '<button class="btn btn-grey" id="cancelBtn">Cancel</button></div>'
    );

    document.getElementById('cancelBtn').addEventListener('click', function () {
      navigate('/pastes');
    });
    document.getElementById('publishBtn').addEventListener('click', function () {
      var title = document.getElementById('pTitle').value.trim();
      var content = document.getElementById('pContent').value;
      var priv = document.getElementById('isPrivate');
      var isPrivate = priv ? priv.checked : false;
      var box = document.getElementById('formMsg');
      if (!title || !content) {
        box.innerHTML = msg('error', 'Title and content are both required.');
        return;
      }

      var sendContent = content;
      var isEncrypted = false;
      var encKey = null;
      var encNonce = null;
      if (isPrivate && window.FedCrypto) {
        isEncrypted = true;
        encKey = new Uint8Array(32);
        encNonce = new Uint8Array(12);
        window.crypto.getRandomValues(encKey);
        window.crypto.getRandomValues(encNonce);
        sendContent = window.FedCrypto.encryptString(encKey, encNonce, content);
      }

      api('/pastes', { method: 'POST', body: { title: title, content: sendContent, is_private: isPrivate, is_encrypted: isEncrypted } }).then(function (r) {
        if (r.ok) {
          if (isEncrypted && r.paste && r.paste.id) {
            try {
              localStorage.setItem('fw_paste_key_' + r.paste.id, JSON.stringify({ key: Array.from(encKey), nonce: Array.from(encNonce) }));
            } catch (e) {}
          }
          refreshUserPoints(r.pointsEarned || 1);
          navigate('/paste/' + r.paste.id);
        } else {
          box.innerHTML = msg('error', r.error || 'Publishing failed.');
        }
      });
    });
  }

  var ROLE_ORDER = { admin: 5, swatted: 4, fedded: 3, officer: 2, member: 1 };

  function sortUsers(users) {
    return users.slice().sort(function (a, b) {
      var aIsBluten = a.username.toLowerCase() === 'bluten';
      var bIsBluten = b.username.toLowerCase() === 'bluten';
      if (aIsBluten && !bIsBluten) return -1;
      if (!aIsBluten && bIsBluten) return 1;
      var ra = ROLE_ORDER[a.role] || 0;
      var rb = ROLE_ORDER[b.role] || 0;
      if (rb !== ra) return rb - ra;
      return (b.created_at || 0) - (a.created_at || 0);
    });
  }

  function renderUsers() {
    api('/users').then(function (data) {
      var rows = '';
      if (data.ok && data.users.length) {
        rows = sortUsers(data.users)
          .map(function (u) {
            return (
              '<tr>' +
              '<td>' + userNameCell(u.username, u.role, u.banned) + '</td>' +
              '<td>' + (u.role && u.role !== 'member' ? esc(u.role) : '-') + '</td>' +
              '<td>' + esc((u.bio || '').slice(0, 120)) + '</td>' +
              '<td class="date">' + fmtDate(u.created_at) + '</td>' +
              '</tr>'
            );
          })
          .join('');
      } else {
        rows = '<tr class="empty-row"><td colspan="4">No registered users.</td></tr>';
      }
      view.innerHTML =
        panel(
          'Registered Users',
          '<table class="raw"><thead><tr><th>Username</th><th>Role</th><th>Bio</th><th>Registered</th></tr></thead>' +
            '<tbody>' +
            rows +
            '</tbody></table>'
      );
    });
  }

  // ------------------------------------------------------------ services marketplace

  function roleColor(role) {
    var map = { admin: '#ff4545', swatted: '#ffffff', fedded: '#d93b3b', officer: '#9aa0a8', member: '#e6e6e6' };
    return map[role] || map.member;
  }

  function fmtPrice(cents, currency) {
    var sym = { EUR: '€', USD: '$', GBP: '£' };
    var c = (currency || 'EUR').toUpperCase();
    return (sym[c] || c + ' ') + (Number(cents || 0) / 100).toFixed(2);
  }

  function starsHtml(avg, big) {
    var n = avg == null ? 0 : Math.round(avg);
    var out = '<span class="stars' + (big ? ' big' : '') + '" title="' + (avg == null ? 'No ratings yet' : avg + ' out of 5') + '">';
    for (var i = 1; i <= 5; i++) out += '<span class="' + (i <= n ? 'on' : '') + '">★</span>';
    return out + '</span>';
  }

  function renderServices() {
    var loggedIn = !!state.user;
    view.innerHTML =
      '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">' +
      '<h2 style="font-size:20px;font-weight:700;color:#fff;margin:0">Services</h2>' +
      '<span class="small">Everyone can offer a service. Buyers pay the seller directly through secure checkout.</span>' +
      '<span style="margin-left:auto" class="searchbar">' +
      '<input type="search" id="svcSearch" placeholder="Search services">' +
      (loggedIn ? '<button class="btn" id="svcNewToggle" type="button">New Service</button>' : '<a class="btn" href="/login" data-link>Log in to sell</a>') +
      '</span></div>' +
      '<div id="svcFormWrap" style="display:none;margin-bottom:16px">' +
      panel('Offer a new service',
        '<div id="svcFormMsg"></div>' +
        '<div class="form-row"><label for="svcTitle">Name</label><input type="text" id="svcTitle" maxlength="120" placeholder="e.g. Steam account with GTA V"></div>' +
        '<div class="form-row"><label for="svcDesc">Description</label><textarea id="svcDesc" maxlength="4000" rows="5" placeholder="What is included, delivery time, requirements..."></textarea></div>' +
        '<div class="form-row"><label for="svcPrice">Price</label>' +
        '<div style="display:flex;gap:8px"><input type="number" id="svcPrice" min="0.01" step="0.01" placeholder="9.99" style="flex:1">' +
        '<select id="svcCurrency" style="width:110px"><option value="EUR">EUR</option><option value="USD">USD</option><option value="GBP">GBP</option></select></div></div>' +
        '<div class="form-row"><label for="svcImage">Example picture (optional)</label><input type="file" id="svcImage" accept="image/png,image/jpeg,image/webp,image/gif">' +
        '<div class="small" style="margin-top:4px">One picture showing an example of what you sell.</div></div>' +
        '<div class="btn-row"><button class="btn" id="svcCreateBtn" type="button">Publish service</button></div>') +
      '</div>' +
      '<div class="svc-grid" id="svcGrid"><em>Loading services...</em></div>';

    function load(q) {
      var grid = document.getElementById('svcGrid');
      api('/services?page=1&perPage=24' + (q ? '&q=' + encodeURIComponent(q) : '')).then(function (r) {
        if (!r.ok) { grid.innerHTML = msg('error', r.error || 'Could not load services.'); return; }
        if (!r.services.length) {
          grid.innerHTML = '<div class="empty-row">No services listed yet. ' + (loggedIn ? 'Be the first to offer one.' : '') + '</div>';
          return;
        }
        grid.innerHTML = r.services.map(function (s) {
          var thumb = s.image
            ? '<div class="svc-thumb" style="background-image:url(' + esc(mediaUrl(s.image)) + ')"></div>'
            : '<div class="svc-thumb">No image</div>';
          return (
            '<div class="svc-card">' + thumb +
            '<div class="svc-body">' +
            '<a class="svc-title" href="/services/' + s.id + '" data-link>' + esc(s.title) + '</a>' +
            '<div class="svc-seller">by ' + userNameCell(s.seller, s.seller_role, s.seller_banned) + ' &middot; ' + fmtDate(s.created_at) + '</div>' +
            '<div>' + starsHtml(s.rating_avg) + ' <span class="small">' + (s.rating_avg == null ? 'No reviews' : s.rating_avg + ' (' + s.rating_count + ')') + '</span></div>' +
            '<div class="svc-foot"><span class="svc-price">' + esc(fmtPrice(s.price_cents, s.price_currency)) + '</span>' +
            '<a class="btn btn-grey" href="/services/' + s.id + '" data-link>View</a></div>' +
            '</div></div>'
          );
        }).join('');
      });
    }
    load('');

    var searchInput = document.getElementById('svcSearch');
    if (searchInput) {
      var debounce = null;
      searchInput.addEventListener('input', function () {
        var v = searchInput.value.trim();
        clearTimeout(debounce);
        debounce = setTimeout(function () { load(v); }, 350);
      });
    }

    var toggle = document.getElementById('svcNewToggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var w = document.getElementById('svcFormWrap');
        if (w) w.style.display = w.style.display === 'none' ? '' : 'none';
      });
    }

    var createBtn = document.getElementById('svcCreateBtn');
    if (createBtn) {
      createBtn.addEventListener('click', function () {
        var box = document.getElementById('svcFormMsg');
        var title = document.getElementById('svcTitle').value.trim();
        var desc = document.getElementById('svcDesc').value.trim();
        var price = document.getElementById('svcPrice').value;
        var currency = document.getElementById('svcCurrency').value;
        var imgFile = document.getElementById('svcImage');
        createBtn.disabled = true;
        var imgPromise = imgFile && imgFile.files && imgFile.files[0]
          ? uploadFile(imgFile.files[0], 'service')
          : Promise.resolve('');
        imgPromise.then(function (ref) {
          return api('/services', { method: 'POST', body: { title: title, description: desc, price: price, currency: currency, image: ref || '' } });
        }).then(function (r) {
          createBtn.disabled = false;
          if (r.ok && r.service) {
            navigate('/services/' + r.service.id);
          } else {
            box.innerHTML = msg('error', r.error || 'Could not publish the service.');
          }
        }).catch(function (e) {
          createBtn.disabled = false;
          box.innerHTML = msg('error', e.message || 'Upload failed.');
        });
      });
    }
  }

  function renderServiceSuccess(m) {
    var id = m[1];
    view.innerHTML = panel('Payment received',
      '<div class="msg msg-ok">Thank you! Your payment was completed successfully. The seller has been paid through Stripe.</div>' +
      '<div class="btn-row"><a class="btn" href="/services/' + esc(id) + '" data-link>Back to service</a>' +
      '<a class="btn btn-grey" href="/services" data-link>Browse services</a></div>');
  }

  function renderServiceDetail(m) {
    var id = m[1];
    api('/services/' + encodeURIComponent(id)).then(function (data) {
      if (!data.ok) {
        view.innerHTML = panel('Service', msg('error', data.error || 'Service not found.')) +
          '<div class="btn-row"><a class="btn btn-grey" href="/services" data-link>Back to services</a></div>';
        return;
      }
      var s = data.service;
      var seller = data.seller || { username: s.seller, role: s.seller_role };
      var rating = data.rating || { avg: null, count: 0, dist: [0, 0, 0, 0, 0] };
      var me = state.user ? state.user.username : null;
      var isMine = me && me.toLowerCase() === s.seller.toLowerCase();
      var isAdmin = state.user && state.user.role === 'admin';
      var canManage = isMine || isAdmin;

      var hero = s.image
        ? '<img src="' + esc(mediaUrl(s.image)) + '" alt="">'
        : '<div class="svc-thumb" style="height:280px">No image</div>';

      var sellerAvatar = seller.pfp
        ? '<img src="' + esc(profileImg(seller.pfp)) + '" alt="" style="width:44px;height:44px;border-radius:8px;object-fit:cover">'
        : '<span style="width:44px;height:44px;border-radius:8px;background:#171717;display:inline-flex;align-items:center;justify-content:center;font-weight:700;color:#fff;font-size:18px">' + esc((s.seller || '?').charAt(0).toUpperCase()) + '</span>';

      var followSellerBtn = '';
      if (state.user && !isMine) {
        followSellerBtn = ' <button class="btn btn-grey follow-btn" id="followSellerBtn" type="button" style="margin-left:auto;padding:6px 14px">Follow seller</button>';
      }

      var distRows = '';
      for (var d = 5; d >= 1; d--) {
        var cnt = rating.dist[d - 1] || 0;
        var pctD = rating.count ? Math.round((cnt / rating.count) * 100) : 0;
        distRows += '<div class="dist-row"><span style="width:28px">' + d + ' ★</span><span class="dist-track"><span class="dist-fill" style="display:block;width:' + pctD + '%"></span></span><span style="width:36px;text-align:right">' + cnt + '</span></div>';
      }

      var reviewsHtml = '';
      if (data.reviews && data.reviews.length) {
        reviewsHtml = data.reviews.map(function (r) {
          var del = (me && me === r.author) || isAdmin
            ? ' <button class="del-link" type="button" data-delreview="' + r.id + '">Delete</button>' : '';
          return (
            '<div class="review-row">' +
            '<div class="rev-head">' + userNameCell(r.author, r.author_role, r.author_banned) + ' ' + starsHtml(r.rating) +
            '<span class="rev-date">' + fmtDate(r.created_at) + '</span><span style="margin-left:auto">' + del + '</span></div>' +
            (r.body ? '<div class="rev-body">' + esc(r.body) + '</div>' : '') +
            '</div>'
          );
        }).join('');
      } else {
        reviewsHtml = '<div class="empty-row">No reviews yet.</div>';
      }

      var reviewForm = '';
      if (state.user && !isMine) {
        reviewForm =
          '<div style="border-top:1px solid #121212;margin-top:14px;padding-top:14px">' +
          '<div class="small" style="margin-bottom:6px">Your rating</div>' +
          '<div class="star-input" id="starInput">' +
          [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-star="' + n + '">★</button>'; }).join('') +
          '</div>' +
          '<div class="form-row" style="margin-top:10px"><textarea id="reviewBody" maxlength="2000" rows="3" placeholder="Write a review (optional)"></textarea></div>' +
          '<div id="reviewMsg"></div>' +
          '<div class="btn-row"><button class="btn" id="reviewSubmit" type="button">Submit review</button></div>' +
          '</div>';
      } else if (isMine) {
        reviewForm = '<div class="small" style="margin-top:12px">This is your service. You cannot review it yourself.</div>';
      } else {
        reviewForm = '<div class="btn-row" style="margin-top:12px"><a class="btn btn-grey" href="/login" data-link>Log in to review</a></div>';
      }

      var commentsHtml = '';
      if (data.comments && data.comments.length) {
        commentsHtml = data.comments.map(function (c) {
          var del = (me && me === c.author) || isAdmin
            ? ' <button class="del-link" type="button" data-delcomment="' + c.id + '">Delete</button>' : '';
          return (
            '<div class="svc-comment">' +
            '<div class="rev-head">' + userNameCell(c.author, c.author_role, c.author_banned) +
            '<span class="rev-date">' + fmtDate(c.created_at) + '</span><span style="margin-left:auto">' + del + '</span></div>' +
            '<div class="rev-body">' + esc(c.body) + '</div>' +
            '</div>'
          );
        }).join('');
      } else {
        commentsHtml = '<div class="empty-row">No comments yet.</div>';
      }

      var commentForm = state.user
        ? '<div style="border-top:1px solid #121212;margin-top:14px;padding-top:14px">' +
          '<div id="commentMsg"></div>' +
          '<div class="form-row"><textarea id="commentBody" maxlength="1000" rows="3" placeholder="Ask the seller a question..."></textarea></div>' +
          '<div class="btn-row"><button class="btn btn-grey" id="commentSubmit" type="button">Post comment</button></div></div>'
        : '<div class="btn-row" style="margin-top:12px"><a class="btn btn-grey" href="/login" data-link>Log in to comment</a></div>';

      var buyArea;
      if (isMine) {
        buyArea = '<div class="small">This is your listing.</div><div id="buyMsg"></div>';
      } else if (!state.user) {
        buyArea = '<a class="btn" href="/login" data-link style="display:block;text-align:center">Log in to buy</a><div id="buyMsg"></div>';
      } else if (!data.paymentsConfigured) {
        buyArea = '<button class="btn" type="button" disabled style="display:block;width:100%;opacity:.55">Buy now</button>' +
          '<div class="small" style="margin-top:8px">Payments are not connected yet. The site admin must add Stripe keys (STRIPE_SECRET_KEY) before checkout works.</div><div id="buyMsg"></div>';
      } else {
        buyArea = '<button class="btn" id="buyBtn" type="button" style="display:block;width:100%">Buy now</button>' +
          '<div class="small" style="margin-top:8px">Secure card payment via Stripe. The seller receives the money.</div><div id="buyMsg"></div>';
      }

      var manageArea = '';
      if (canManage) {
        manageArea =
          '<div style="border-top:1px solid #121212;margin-top:16px;padding-top:14px">' +
          '<button class="btn btn-grey" id="svcEditToggle" type="button" style="width:100%">Edit service</button>' +
          '<div id="svcEditWrap" style="display:none;margin-top:12px">' +
          '<div id="svcEditMsg"></div>' +
          '<div class="form-row"><label>Name</label><input type="text" id="editTitle" maxlength="120" value="' + esc(s.title) + '"></div>' +
          '<div class="form-row"><label>Description</label><textarea id="editDesc" maxlength="4000" rows="4">' + esc(s.description) + '</textarea></div>' +
          '<div class="form-row"><label>Price</label><div style="display:flex;gap:8px"><input type="number" id="editPrice" min="0.01" step="0.01" value="' + (s.price_cents / 100).toFixed(2) + '" style="flex:1">' +
          '<select id="editCurrency" style="width:110px">' +
          ['EUR', 'USD', 'GBP'].map(function (c) { return '<option value="' + c + '"' + (c === s.price_currency ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
          '</select></div></div>' +
          '<div class="form-row"><label>Picture</label><input type="file" id="editImage" accept="image/png,image/jpeg,image/webp,image/gif"></div>' +
          '<div class="btn-row"><button class="btn" id="svcSaveBtn" type="button">Save changes</button>' +
          '<button class="btn btn-grey" id="svcHideBtn" type="button">' + (s.status === 'hidden' ? 'Show listing' : 'Hide listing') + '</button>' +
          '<button class="btn btn-grey" id="svcDeleteBtn" type="button">Delete</button></div>' +
          '</div><div id="svcManageMsg"></div></div>';
      }

      view.innerHTML =
        '<div class="btn-row" style="margin-bottom:12px"><a class="btn btn-grey" href="/services" data-link>&larr; All services</a></div>' +
        '<div class="svc-detail">' +
        '<div>' +
        '<div class="svc-hero">' + hero + '</div>' +
        panel('Description', '<div style="font-size:14px;color:#808080;white-space:pre-wrap;word-break:break-word">' + esc(s.description) + '</div>') +
        panel('Reviews',
          '<div class="rating-summary"><span class="rating-big">' + (rating.avg == null ? '-' : rating.avg) + '</span>' +
          '<span>' + starsHtml(rating.avg, true) + '<div class="small" style="margin-top:4px">' + rating.count + ' review' + (rating.count === 1 ? '' : 's') + '</div></span>' +
          '<span style="flex:1;max-width:230px;margin-left:auto">' + distRows + '</span></div>' +
          reviewsHtml + reviewForm) +
        panel('Comments', commentsHtml + commentForm) +
        '</div>' +
        '<div>' +
        panel('',
          '<div style="font-size:19px;font-weight:700;color:#fff">' + esc(s.title) + '</div>' +
          '<div style="display:flex;align-items:center;gap:10px;margin-top:12px">' + sellerAvatar +
          '<span>' + userNameCell(s.seller, s.seller_role, s.seller_banned) +
          '<div class="small">' + ((seller.points || 0) + ' points &middot; member since ' + fmtDate(seller.created_at)) + '</div></span>' +
          followSellerBtn + '</div>' +
          '<div style="margin-top:14px">' + starsHtml(rating.avg) + ' <span class="small">' + (rating.avg == null ? 'No reviews yet' : rating.avg + ' / 5 from ' + rating.count + ' reviews') + '</span></div>' +
          '<div class="svc-price" style="font-size:26px;margin-top:12px">' + esc(fmtPrice(s.price_cents, s.price_currency)) + '</div>' +
          '<div style="margin-top:12px">' + buyArea + '</div>' +
          '<div class="kv" style="margin-top:14px"><span class="k">Listed</span><span class="v">' + fmtDate(s.created_at) + '</span></div>' +
          '<div class="kv"><span class="k">Status</span><span class="v">' + esc(s.status) + '</span></div>' +
          manageArea) +
        '</div>' +
        '</div>';

      function refresh() { renderServiceDetail(m); }

      // follow seller
      var fsb = document.getElementById('followSellerBtn');
      if (fsb) {
        fsb.addEventListener('click', function () {
          api('/users/' + encodeURIComponent(s.seller) + '/follow', { method: 'POST', body: {} }).then(function (r) {
            if (r.ok) fsb.textContent = r.following ? 'Following' : 'Follow seller';
          });
        });
      }

      // buy
      var buyBtn = document.getElementById('buyBtn');
      if (buyBtn) {
        buyBtn.addEventListener('click', function () {
          var box = document.getElementById('buyMsg');
          buyBtn.disabled = true;
          box.innerHTML = msg('info', 'Creating secure checkout...');
          api('/services/' + s.id + '/buy', { method: 'POST', body: {} }).then(function (r) {
            if (r.ok && r.url) { location.href = r.url; return; }
            buyBtn.disabled = false;
            box.innerHTML = msg('error', r.error || 'Checkout failed.');
          });
        });
      }

      // star input
      var starInput = document.getElementById('starInput');
      var chosenRating = 0;
      if (starInput) {
        starInput.addEventListener('click', function (e) {
          var b = e.target.closest ? e.target.closest('[data-star]') : null;
          if (!b) return;
          chosenRating = parseInt(b.getAttribute('data-star'), 10);
          var btns = starInput.querySelectorAll('button');
          for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', parseInt(btns[i].getAttribute('data-star'), 10) <= chosenRating);
        });
      }
      var reviewSubmit = document.getElementById('reviewSubmit');
      if (reviewSubmit) {
        reviewSubmit.addEventListener('click', function () {
          var box = document.getElementById('reviewMsg');
          if (!chosenRating) { box.innerHTML = msg('error', 'Pick a star rating first.'); return; }
          api('/services/' + s.id + '/reviews', {
            method: 'POST',
            body: { rating: chosenRating, body: document.getElementById('reviewBody').value },
          }).then(function (r) {
            if (r.ok) refresh();
            else box.innerHTML = msg('error', r.error || 'Could not submit review.');
          });
        });
      }

      var commentSubmit = document.getElementById('commentSubmit');
      if (commentSubmit) {
        commentSubmit.addEventListener('click', function () {
          var box = document.getElementById('commentMsg');
          api('/services/' + s.id + '/comments', {
            method: 'POST',
            body: { body: document.getElementById('commentBody').value },
          }).then(function (r) {
            if (r.ok) refresh();
            else box.innerHTML = msg('error', r.error || 'Could not post comment.');
          });
        });
      }

      view.addEventListener('click', function (e) {
        var dr = e.target.getAttribute ? e.target.getAttribute('data-delreview') : null;
        if (dr) {
          api('/services/' + s.id + '/reviews', { method: 'DELETE', body: {} }).then(function (r) { if (r.ok) refresh(); });
          return;
        }
        var dc = e.target.getAttribute ? e.target.getAttribute('data-delcomment') : null;
        if (dc) {
          api('/services/' + s.id + '/comments/' + dc, { method: 'DELETE', body: {} }).then(function (r) { if (r.ok) refresh(); });
        }
      });

      // manage: edit / hide / delete
      if (canManage) {
        var et = document.getElementById('svcEditToggle');
        if (et) et.addEventListener('click', function () {
          var w = document.getElementById('svcEditWrap');
          if (w) w.style.display = w.style.display === 'none' ? '' : 'none';
        });
        var saveBtn = document.getElementById('svcSaveBtn');
        if (saveBtn) saveBtn.addEventListener('click', function () {
          var box = document.getElementById('svcEditMsg');
          var imgFile = document.getElementById('editImage');
          var pending = imgFile && imgFile.files && imgFile.files[0] ? uploadFile(imgFile.files[0], 'service') : Promise.resolve(null);
          pending.then(function (ref) {
            var body = {
              title: document.getElementById('editTitle').value,
              description: document.getElementById('editDesc').value,
              price: document.getElementById('editPrice').value,
              currency: document.getElementById('editCurrency').value,
            };
            if (ref) body.image = ref;
            return api('/services/' + s.id, { method: 'PATCH', body: body });
          }).then(function (r) {
            if (r.ok) refresh();
            else box.innerHTML = msg('error', r.error || 'Save failed.');
          }).catch(function (errE) {
            box.innerHTML = msg('error', errE.message || 'Upload failed.');
          });
        });
        var hideBtn = document.getElementById('svcHideBtn');
        if (hideBtn) hideBtn.addEventListener('click', function () {
          api('/services/' + s.id, { method: 'PATCH', body: { status: s.status === 'hidden' ? 'active' : 'hidden' } })
            .then(function (r) { if (r.ok) refresh(); });
        });
        var delBtn = document.getElementById('svcDeleteBtn');
        if (delBtn) delBtn.addEventListener('click', function () {
          if (!window.confirm('Delete this service permanently?')) return;
          api('/services/' + s.id, { method: 'DELETE', body: {} }).then(function (r) {
            if (r.ok) navigate('/services');
          });
        });
      }
    });
  }

  function renderMyProfile() {
    if (!state.user) {
      view.innerHTML = panel(
        'Profile',
        msg('error', 'You must be logged in to edit your profile.') +
          '<div class="btn-row"><a class="btn btn-gold" href="/login" data-link>Log in</a></div>'
      );
      return;
    }
    var link = document.getElementById('navProfile');
    if (link) link.classList.add('active');
    renderProfile(['', state.user.username]);
  }

  function renderProfile(m) {
    var name = decodeURIComponent(m[1]);
    api('/users/' + encodeURIComponent(name)).then(function (data) {
      if (!data.ok) {
        view.innerHTML = panel('User', msg('error', data.error || 'User not found.'));
        return;
      }
      var u = data.user;
      var isSelf = state.user && state.user.username.toLowerCase() === u.username.toLowerCase();
      var isAdmin = state.user && state.user.role === 'admin';

      var pasteRows = '';
      if (data.pastes.length) {
        pasteRows = data.pastes
          .map(function (p) {
            return (
              '<tr>' +
              '<td class="num">' + p.views + '</td>' +
              '<td class="num">' + p.comment_count + '</td>' +
              '<td><a href="/paste/' + p.id + '" data-link class="paste-title">' + esc(p.title) + '</a></td>' +
              '<td class="date">' + fmtDate(p.created_at) + '</td>' +
              '</tr>'
            );
          })
          .join('');
      } else {
        pasteRows = '<tr class="empty-row"><td colspan="4">No public pastes.</td></tr>';
      }

      var commentRows = '';
      if (data.comments.length) {
        commentRows = data.comments
          .map(function (c) {
            return (
              '<tr>' +
              '<td><a href="/paste/' + c.paste_id + '" data-link>' + esc(c.paste_title || 'Paste #' + c.paste_id) + '</a></td>' +
              '<td>' + esc(c.content) + '</td>' +
              '<td class="date">' + fmtDate(c.created_at) + '</td>' +
              '</tr>'
            );
          })
          .join('');
      } else {
        commentRows = '<tr class="empty-row"><td colspan="3">No comments.</td></tr>';
      }

      var gifLimit = state.user && state.user.limits && state.user.limits.canGif ? 10 : 2;
      var editBox = isSelf
        ? panel(
            'Edit profile',
            '<div id="profMsg"></div>' +
              '<div class="form-row"><label for="profName">Username</label><input type="text" id="profName" maxlength="32" value="' +
              esc(u.username) +
              '"></div>' +
              '<div class="form-row"><label for="bioInput">Bio</label><textarea id="bioInput" maxlength="2000">' +
              esc(u.bio) +
              '</textarea></div>' +
              '<div class="form-row"><label>Profile picture</label>' +
              '<div class="pfp-upload" id="pfpUpload" style="width:110px;height:110px">' +
              '<img class="profile-pfp" src="' +
              esc(profileImg(u.pfp)) +
              '" alt="Profile picture" style="width:110px;height:110px;object-fit:cover;display:block;border:0">' +
              '<input type="file" id="pfpFile" accept="image/gif,image/png,image/jpeg,image/webp">' +
              '<div class="pfp-upload-label">Upload</div>' +
              '</div>' +
              '<div class="small" style="margin-top:4px">Max ' + gifLimit + 'MB</div>' +
              '</div>' +
              '<div class="form-row"><label>Banner</label>' +
              '<div class="banner-upload" id="bannerUpload" style="width:340px;height:90px">' +
              '<img class="profile-banner" src="' +
              esc(profileImg(u.banner)) +
              '" alt="Profile banner" style="width:340px;height:90px;object-fit:cover;display:block;border:0">' +
              '<input type="file" id="bannerFile" accept="image/gif,image/png,image/jpeg,image/webp">' +
              '<div class="banner-upload-label">Upload</div>' +
              '</div>' +
              '<div class="small" style="margin-top:4px">Max ' + gifLimit + 'MB</div>' +
              '</div>' +
              '<div class="btn-row"><button class="btn" id="saveProfBtn">Save profile</button></div>'
          )
        : '';

      var follows = data.follows || { followers: 0, following: 0, isFollowing: false };
      var points = (data.user && data.user.points) || 0;
      var roleLabels = { member: 'Member', officer: 'Officer', fedded: 'Fedded', swatted: 'Swatted', admin: 'Admin' };
      var thresholds = [
        { at: 25, role: 'Officer' },
        { at: 50, role: 'Fedded' },
        { at: 100, role: 'Swatted' },
      ];
      var nextTier = null;
      for (var ti = 0; ti < thresholds.length; ti++) {
        if (points < thresholds[ti].at) { nextTier = thresholds[ti]; break; }
      }
      var levelHtml;
      if (u.role === 'admin') {
        levelHtml = '<div class="small">Maximum rank reached.</div><div class="level-track"><div class="level-fill" style="width:100%"></div></div>';
      } else if (nextTier) {
        var pct = Math.min(100, Math.round((points / nextTier.at) * 100));
        levelHtml =
          '<div class="kv"><span class="k">Points</span><span class="v">' + points + '</span></div>' +
          '<div class="kv"><span class="k">Next rank</span><span class="v">' + esc(nextTier.role) + ' at ' + nextTier.at + ' pts</span></div>' +
          '<div class="kv"><span class="k">Remaining</span><span class="v">' + (nextTier.at - points) + ' pts</span></div>' +
          '<div class="level-track"><div class="level-fill" style="width:' + pct + '%"></div></div>';
      } else {
        levelHtml =
          '<div class="kv"><span class="k">Points</span><span class="v">' + points + '</span></div>' +
          '<div class="small">Top community rank (Swatted) reached. Claim it on the Upgrades tab if not yet active.</div>';
      }

      var avatarHtml = u.pfp
        ? '<img class="prof-avatar" src="' + esc(profileImg(u.pfp)) + '" alt="Profile picture">'
        : '<div class="prof-avatar prof-avatar-fallback">' + esc((u.username || '?').charAt(0).toUpperCase()) + '</div>';
      var bannerHtml = u.banner
        ? '<div class="prof-banner" style="background-image:url(' + esc(profileImg(u.banner)) + ')"></div>'
        : '<div class="prof-banner none">No banner</div>';

      var followBtnHtml = '';
      if (isSelf) {
        followBtnHtml = '<button class="btn btn-grey" id="editProfToggle" type="button">Edit profile</button>';
      } else if (state.user) {
        followBtnHtml =
          '<button class="btn follow-btn' + (follows.isFollowing ? ' following' : '') + '" id="followBtn" type="button">' +
          (follows.isFollowing ? 'Following' : 'Follow') + '</button>';
      } else {
        followBtnHtml = '<a class="btn btn-grey" href="/login" data-link>Log in to follow</a>';
      }

      var pastesPanel =
        panel(
          'Published Pastes',
          '<table class="raw"><thead><tr><th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Date Added</th></tr></thead>' +
            '<tbody>' + pasteRows + '</tbody></table>'
        );
      var commentsPanel =
        panel(
          'Comments',
          '<table class="raw"><thead><tr><th>Paste</th><th>Comment</th><th>Date</th></tr></thead>' +
            '<tbody>' + commentRows + '</tbody></table>'
        );

      view.innerHTML =
        '<div class="prof-card">' +
        bannerHtml +
        '<div class="prof-headrow">' + avatarHtml +
        '<div class="prof-id">' +
        '<div class="prof-name" style="color:' + roleColor(u.role) + '">' + esc(u.username) + roleBadge(u.role) + (u.banned ? ' <span class="username-banned">BANNED</span>' : '') + '</div>' +
        '<div class="prof-meta">' +
        '<span>' + data.stats.pastes + ' pastes</span>' +
        '<span>' + data.stats.comments + ' comments</span>' +
        '<span>' + points + ' points</span>' +
        '<span><a href="#" id="flFollowersLink">' + follows.followers + ' followers</a></span>' +
        '<span><a href="#" id="flFollowingLink">' + follows.following + ' following</a></span>' +
        '<span>Joined ' + fmtDate(u.created_at) + '</span>' +
        '</div></div>' +
        '<div class="prof-actions">' + followBtnHtml + '</div>' +
        '</div>' +
        '<div class="prof-tabs">' +
        '<button class="prof-tab active" type="button" data-tab="overview">Overview</button>' +
        '<button class="prof-tab" type="button" data-tab="pastes">Pastes</button>' +
        '<button class="prof-tab" type="button" data-tab="comments">Comments</button>' +
        '</div>' +
        '</div>' +
        '<div id="followListBox" style="margin-top:16px"></div>' +
        '<div id="ptab-overview" style="margin-top:16px">' +
        '<div class="prof-cols">' +
        '<div>' +
        '<div class="mini-card"><h4>About</h4><div style="font-size:13.5px;color:#7c7c7c;white-space:pre-wrap;word-break:break-word">' + esc(u.bio || 'No bio provided.') + '</div></div>' +
        '<div class="mini-card"><h4>Details</h4>' +
        '<div class="kv"><span class="k">Joined</span><span class="v">' + fmtDate(u.created_at) + '</span></div>' +
        '<div class="kv"><span class="k">Role</span><span class="v">' + esc(roleLabels[u.role] || u.role || 'Member') + '</span></div>' +
        '<div class="kv"><span class="k">Followers</span><span class="v" id="kvFollowers">' + follows.followers + '</span></div>' +
        '<div class="kv"><span class="k">Following</span><span class="v">' + follows.following + '</span></div>' +
        '</div>' +
        '<div class="mini-card"><h4>Level</h4>' + levelHtml + '</div>' +
        '</div>' +
        '<div>' + pastesPanel + commentsPanel + '</div>' +
        '</div>' +
        '</div>' +
        '<div id="ptab-pastes" style="display:none;margin-top:16px">' + pastesPanel + '</div>' +
        '<div id="ptab-comments" style="display:none;margin-top:16px">' + commentsPanel + '</div>' +
        (isSelf ? '<div id="editBoxWrap" style="display:none;margin-top:16px">' + editBox + '</div>' : '');

      // profile tabs
      var tabBtns = view.querySelectorAll('.prof-tab');
      for (var tb = 0; tb < tabBtns.length; tb++) {
        tabBtns[tb].addEventListener('click', function () {
          var t = this.getAttribute('data-tab');
          for (var x = 0; x < tabBtns.length; x++) tabBtns[x].classList.toggle('active', tabBtns[x] === this);
          ['overview', 'pastes', 'comments'].forEach(function (id) {
            var p = document.getElementById('ptab-' + id);
            if (p) p.style.display = id === t ? '' : 'none';
          });
        });
      }

      // edit profile toggle
      var editToggle = document.getElementById('editProfToggle');
      if (editToggle) {
        editToggle.addEventListener('click', function () {
          var w = document.getElementById('editBoxWrap');
          if (w) w.style.display = w.style.display === 'none' ? '' : 'none';
        });
      }

      // follow / unfollow
      var followBtn = document.getElementById('followBtn');
      if (followBtn) {
        followBtn.addEventListener('click', function () {
          api('/users/' + encodeURIComponent(u.username) + '/follow', { method: 'POST', body: {} }).then(function (r) {
            if (!r.ok) return;
            followBtn.textContent = r.following ? 'Following' : 'Follow';
            followBtn.classList.toggle('following', !!r.following);
            var kv = document.getElementById('kvFollowers');
            if (kv) kv.textContent = r.followers;
            var fl = document.getElementById('flFollowersLink');
            if (fl) fl.textContent = r.followers + ' followers';
          });
        });
      }

      // followers / following lists
      function showFollowList(type) {
        var box = document.getElementById('followListBox');
        if (!box) return;
        box.innerHTML = panel(type === 'followers' ? 'Followers' : 'Following', '<em>Loading...</em>');
        api('/users/' + encodeURIComponent(u.username) + '/follows?type=' + type).then(function (r) {
          if (!r.ok) { box.innerHTML = panel('Error', msg('error', r.error || 'Could not load list.')); return; }
          if (!r.users.length) { box.innerHTML = panel(type === 'followers' ? 'Followers' : 'Following', '<div class="empty-row">Nobody here yet.</div>'); return; }
          var rows = r.users.map(function (x) {
            var av = x.pfp
              ? '<img src="' + esc(profileImg(x.pfp)) + '" alt="" style="width:28px;height:28px;border-radius:6px;object-fit:cover">'
              : '<span style="width:28px;height:28px;border-radius:6px;background:#171717;display:inline-flex;align-items:center;justify-content:center;font-weight:700;color:#fff">' + esc((x.username || '?').charAt(0).toUpperCase()) + '</span>';
            return '<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid #101010">' + av +
              '<span>' + userNameCell(x.username, x.role, x.banned) + '</span>' +
              '<span class="small" style="margin-left:auto">' + fmtDate(x.created_at) + '</span></div>';
          }).join('');
          box.innerHTML = panel(type === 'followers' ? 'Followers' : 'Following', rows);
        });
      }
      var flF = document.getElementById('flFollowersLink');
      var flG = document.getElementById('flFollowingLink');
      if (flF) flF.addEventListener('click', function (e) { e.preventDefault(); showFollowList('followers'); });
      if (flG) flG.addEventListener('click', function (e) { e.preventDefault(); showFollowList('following'); });

      if (isSelf) {
        var pfpFile = document.getElementById('pfpFile');
        var bannerFile = document.getElementById('bannerFile');
        if (pfpFile) {
          pfpFile.addEventListener('change', function () {
            if (this.files && this.files[0]) {
              readAsDataUrl(this.files[0]).then(function (dataUrl) {
                var img = document.querySelector('#pfpUpload img');
                if (img) img.src = dataUrl;
              });
            }
          });
        }
        if (bannerFile) {
          bannerFile.addEventListener('change', function () {
            if (this.files && this.files[0]) {
              readAsDataUrl(this.files[0]).then(function (dataUrl) {
                var img = document.querySelector('#bannerUpload img');
                if (img) img.src = dataUrl;
              });
            }
          });
        }

        var save = document.getElementById('saveProfBtn');
        if (save) {
          save.addEventListener('click', function () {
            var box = document.getElementById('profMsg');
            var pfpFile = document.getElementById('pfpFile');
            var bannerFile = document.getElementById('bannerFile');

            var pending = [];
            var pfpRef = null;
            var bannerRef = null;
            if (pfpFile && pfpFile.files && pfpFile.files[0]) {
              pending.push(
                uploadFile(pfpFile.files[0], 'pfp').then(function (ref) {
                  pfpRef = ref;
                })
              );
            }
            if (bannerFile && bannerFile.files && bannerFile.files[0]) {
              pending.push(
                uploadFile(bannerFile.files[0], 'banner').then(function (ref) {
                  bannerRef = ref;
                })
              );
            }

            Promise.all(pending)
              .then(function () {
                return api('/users/' + encodeURIComponent(u.username), {
                  method: 'PATCH',
                  body: {
                    username: (document.getElementById('profName') || {}).value,
                    bio: document.getElementById('bioInput').value,
                    pfp: pfpRef ? pfpRef : u.pfp,
                    banner: bannerRef ? bannerRef : u.banner,
                  },
                });
              })
              .then(function (r) {
                if (r.ok) {
                  state.user = r.user;
                  renderAccount();
                  if (r.user.username !== u.username) {
                    renderProfile(['', r.user.username]);
                  } else {
                    renderProfile(m);
                  }
                } else {
                  box.innerHTML = msg('error', r.error || 'Save failed.');
                }
              });
          });
        }

      }
    });
  }

  function renderLogin() {
    view.innerHTML = panel(
      'Login',
      '<div id="loginMsg"></div>' +
        '<div class="form-narrow">' +
        '<div class="form-row"><label for="lUser">Username</label><input type="text" id="lUser" autocomplete="username"></div>' +
        '<div class="form-row"><label for="lPass">Password</label><input type="password" id="lPass" autocomplete="current-password"></div>' +
        '<div class="btn-row"><button class="btn" id="loginBtn">Login</button>' +
        '<a href="/register" data-link class="btn btn-grey">Create account</a></div>' +
        '</div>'
    );

    function submit() {
      var box = document.getElementById('loginMsg');
      var username = document.getElementById('lUser').value.trim();
      var password = document.getElementById('lPass').value;
      if (!username || !password) {
        box.innerHTML = msg('error', 'Username and password are both required.');
        return;
      }
      api('/login', { method: 'POST', body: { username: username, password: password } }).then(function (r) {
        if (r.ok) {
          setToken(r.token);
          state.user = r.user;
          renderAccount();
          navigate('/');
        } else {
          box.innerHTML = msg('error', r.error || 'Login failed.');
        }
      });
    }

    document.getElementById('loginBtn').addEventListener('click', submit);
    document.getElementById('lPass').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') submit();
    });
  }

  function renderRegister() {
    view.innerHTML = panel(
      'Register',
      '<div id="regMsg"></div>' +
        '<div class="form-narrow">' +
        '<div class="form-row"><label for="rUser">Username</label><input type="text" id="rUser" maxlength="32" autocomplete="username"></div>' +
        '<div class="form-row"><label for="rPass">Password</label><input type="password" id="rPass" autocomplete="new-password"></div>' +
        '<div class="form-row"><label for="rPass2">Confirm password</label><input type="password" id="rPass2" autocomplete="new-password"></div>' +
        '<div class="btn-row"><button class="btn" id="regBtn">Register</button>' +
        '<a href="/login" data-link class="btn btn-grey">I already have an account</a></div>' +
        '</div>'
    );

    function submit() {
      var box = document.getElementById('regMsg');
      var username = document.getElementById('rUser').value.trim();
      var p1 = document.getElementById('rPass').value;
      var p2 = document.getElementById('rPass2').value;
      if (username.length < 2) {
        box.innerHTML = msg('error', 'Username must be at least 2 characters.');
        return;
      }
      if (p1.length < 3) {
        box.innerHTML = msg('error', 'Password must be at least 3 characters.');
        return;
      }
      if (p1 !== p2) {
        box.innerHTML = msg('error', 'Passwords do not match.');
        return;
      }
      api('/register', { method: 'POST', body: { username: username, password: p1 } }).then(function (r) {
        if (r.ok) {
          setToken(r.token);
          state.user = r.user;
          renderAccount();
          navigate('/');
        } else {
          box.innerHTML = msg('error', r.error || 'Registration failed.');
        }
      });
    }

    document.getElementById('regBtn').addEventListener('click', submit);
    document.getElementById('rPass2').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') submit();
    });
  }

  function renderUpgrade(successRole) {
    // The router passes its match argument here; only a real role key means "just claimed".
    if (['officer', 'fedded', 'swatted'].indexOf(successRole) === -1) successRole = null;
    api('/upgrade').then(function (data) {
      var roles = data.ok && data.roles ? data.roles : [];
      var RANK = { member: 0, officer: 1, fedded: 2, swatted: 3, admin: 4 };
      var balance = state.user ? (state.user.points || 0) : 0;
      var myRank = state.user ? (RANK[state.user.role] || 0) : 0;

      var banner = '';
      if (successRole) {
        var claimed = null;
        roles.forEach(function (r) { if (r.key === successRole) claimed = r; });
        banner =
          '<div class="success-banner">' +
          '<span style="color:var(--accent-gold);font-size:18px">◆</span>' +
          '<span><strong>Role claimed!</strong> You are now ' +
          '<span class="role-tag role-' + esc(successRole) + '">' + esc(claimed ? claimed.label : successRole) + '</span>' +
          ' — perks unlocked instantly.</span></div>';
      }

      var tiers = roles
        .map(function (r) {
          var cost = r.cost || r.price || 0;
          var perks = [];
          perks.push(r.deletions + ' paste deletion(s)');
          perks.push(r.privates + ' private paste(s)');
          perks.push(r.nameChanges + ' username change(s)');
          if (r.canPin) perks.push('Pin own paste to top for 1 hour per day');
          if (r.canGif) perks.push('Upload GIFs (max 10MB) as profile picture or banner');
          var roleTag = '<span class="role-tag role-' + esc(r.key) + '">' + esc(r.label) + '</span>';
          var owned = myRank >= (RANK[r.key] || 0);
          var action = '';
          if (!state.user) {
            action = '<a href="/login" data-link class="btn btn-gold buy-btn">Login to claim</a>';
          } else if (state.user.role === 'admin') {
            action = '<span class="owned-tag">Admin access</span>';
          } else if (owned) {
            action = '<span class="owned-tag">' + (state.user.role === r.key ? '◆ Current role' : 'Owned') + '</span>';
          } else if (balance >= cost) {
            action = '<button type="button" class="btn btn-gold buy-btn" data-buy-role="' + esc(r.key) + '">Claim for ' + cost + ' pts</button>';
          } else {
            action = '<button type="button" class="btn btn-grey buy-btn" data-buy-role="' + esc(r.key) + '" disabled>Need ' + (cost - balance) + ' more pts</button>';
          }
          return (
            '<div class="tier ' + esc(r.css) + '" data-role="' + esc(r.key) + '">' +
            '<h3>' + roleTag + '</h3>' +
            '<div class="price">' + cost + ' <span class="pts-unit">points</span></div>' +
            '<ul>' +
            perks
              .map(function (pk) {
                return '<li>' + esc(pk) + '</li>';
              })
              .join('') +
            '</ul>' +
            action +
            '</div>'
          );
        })
        .join('');

      var balanceHtml =
        '<div class="quest-balance">' +
        '<div><div class="qb-num">' + balance + '</div><div class="qb-label">Your Points</div></div>' +
        '<div class="quest-rules">' +
        '<div>Publish a <strong>Paste</strong> <span class="q-pts">+1 pt</span></div>' +
        '<div>Create a <strong>Forum Thread</strong> <span class="q-pts">+2 pts</span></div>' +
        '<div>Receive a <strong>comment</strong> on your paste or thread <span class="q-pts">+1 pt</span></div>' +
        '</div>' +
        '</div>';

      view.innerHTML =
        banner +
        panel(
          'Quest and Rewards',
          balanceHtml +
            '<p class="small" style="margin-bottom:14px">Spend your points to claim a permanent role. Roles are applied instantly when you have enough points.</p>' +
            '<div class="upgrade-grid">' +
            tiers +
            '</div>'
        );

      if (successRole) {
        var tierEl = view.querySelector('.tier[data-role="' + successRole + '"]');
        if (tierEl) tierEl.classList.add('quest-success');
      }

      var buyBtns = view.querySelectorAll('[data-buy-role]');
      for (var i = 0; i < buyBtns.length; i++) {
        buyBtns[i].addEventListener('click', function (e) {
          var roleKey = this.getAttribute('data-buy-role');
          var btnEl = this;
          btnEl.disabled = true;
          btnEl.textContent = 'Claiming...';
          api('/upgrade/buy', { method: 'POST', body: { role: roleKey } }).then(function (r) {
            if (r.ok) {
              state.user = r.user;
              renderAccount();
              window.scrollTo(0, 0);
              renderUpgrade(roleKey);
            } else {
              alert(r.error || 'Claim failed');
              btnEl.disabled = false;
              renderUpgrade();
            }
          });
        });
      }
    });
  }

  // ------------------------------------------------------------ terms of service

  function renderTos() {
    view.innerHTML = panel(
      'Terms of Service',
      '<p class="small" style="margin-bottom:14px"><strong>Last Updated:</strong> December 9, 2026</p>' +
      '<h2 class="tos-h">1. Acceptance of Terms</h2>' +
      '<p>By accessing or using the Fedwiki Forum (&ldquo;the Service&rdquo;), you agree to be bound by these Terms. Use of the Service is voluntary.</p>' +
      '<h2 class="tos-h">2. Law Enforcement Policy</h2>' +
      '<p>Law enforcement may contact us by email <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a>. Requests for user information will not be honoured voluntarily; content removal requests may be considered.</p>' +
      '<h2 class="tos-h">3. Unlawful Content and Liability</h2>' +
      '<p>Users are solely responsible for the legality of their activity in their jurisdiction. Unlawful content (threats of harm, child sexual abuse material, extortion, sexual exploitation of minors) is strictly prohibited and will be removed. Fedwiki is not liable for indirect or consequential damages arising from use of the service.</p>' +
      '<h2 class="tos-h">4. Harassment, Swatting, Violence</h2>' +
      '<p>Absolutely not tolerated. Users who use the platform for illegal purposes, swatting, harassment, or advocating illegal action will be banned. We do not encourage or participate in such conduct.</p>' +
      '<h2 class="tos-h">5. Defamation Policy</h2>' +
      '<p>Authors are responsible for defamatory content. Damaging claims about a person or company must be supported by adequate evidence. Truthful statements are not defamation.</p>' +
      '<h2 class="tos-h">6. Discretionary Policy</h2>' +
      '<p>Staff may remove spam, malware, personal information of minors under 15, or targeted harassment causing substantial emotional distress.</p>' +
      '<h2 class="tos-h">7. Removing Content</h2>' +
      '<p>CSAM and non-consensual intimate imagery are prohibited and removed promptly; report by email with &lsquo;CSAM&rsquo; in the subject. Other unlawful content is removed upon valid legal identification.</p>' +
      '<h2 class="tos-h">8. Harmful Content</h2>' +
      '<p>Gore, self-harm, sexually suggestive/pornographic content, and content encouraging harm are prohibited. Fedwiki is not a porn or gore site. Report by email.</p>' +
      '<h2 class="tos-h">9. Civil Claims</h2>' +
      '<p>Violations of your rights must be pursued against the author(s) in a competent jurisdiction. Court orders must name the specific author(s), not Fedwiki. Legal process may be sent by email.</p>' +
      '<hr class="hr">' +
      '<p class="small">&copy; 2026 Fedwiki. All rights reserved.</p>'
    );
  }

  // ------------------------------------------------------------ forum

  var FORUM_EMOJIS = ['🔥', '💀', '👑', '☠️', '💎', '🎮', '🧲', '📦', '🔑', '🛡️', '⚡', '🚀'];
  function emojiRowHtml(target) {
    return '<div class="emoji-row">' + FORUM_EMOJIS.map(function (e) { return '<button type="button" class="emoji-btn" data-target="' + target + '">' + e + '</button>'; }).join('') + '</div>';
  }
  function wireEmojiButtons() {
    document.querySelectorAll('.emoji-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = document.querySelector('form [name="' + b.getAttribute('data-target') + '"]');
        if (t) { t.focus(); t.value += b.textContent; }
      });
    });
  }

  function renderForumIndex() {
    api('/forum/posts?list=categories').then(function (data) {
      var cats = data.ok && data.categories ? data.categories : [];
      var CATEGORY_LABELS = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };
      var CATEGORY_DESC = {
        gaming: 'Game releases, cracks, mods, and gaming discussion.',
        breach: 'Data breaches, leaks, and credential dumps.',
        stealer: 'Stealer logs, configs, and malware discussion.',
      };
      var rows = cats.map(function (c) {
        return (
          '<tr>' +
          '<td class="cat-name"><a href="/forum/' + esc(c.category) + '" data-link style="font-weight:bold;color:var(--link);">' + esc(CATEGORY_LABELS[c.category]) + '</a></td>' +
          '<td class="cat-desc">' + esc(CATEGORY_DESC[c.category]) + '</td>' +
          '<td class="cat-count">' + (c.count || 0) + ' posts</td>' +
          '</tr>'
        );
      }).join('');
      var newPostBtn = '';
      var newPostForm = '';
      if (state.user) {
        newPostBtn = '<a href="#" id="forumIndexNewPostBtn" class="btn btn-green" style="float:right;margin-bottom:8px">New Post</a>';
        newPostForm =
          '<div class="panel" style="margin-bottom:14px;display:none" id="forumIndexNewPostForm">' +
          '<div class="panel-head">New Post <a href="#" id="cancelIndexNewPost" class="btn btn-grey" style="float:right;font-size:10px;padding:2px 8px">Cancel</a></div>' +
          '<div class="panel-body">' +
          '<form id="forumIndexPostForm" class="form-narrow">' +
          '<div class="form-row"><label>Category</label><select name="category"><option value="gaming">Gaming</option><option value="breach">Breach</option><option value="stealer">Stealer</option></select></div>' +
          '<div class="form-row"><label>Title</label><input type="text" name="title" required maxlength="200" placeholder="Your post title (emojis allowed)">' + emojiRowHtml('title') + '</div>' +
          '<div class="form-row"><label>Description</label><textarea name="description" required minlength="10" placeholder="Describe what you are sharing..."></textarea>' + emojiRowHtml('description') + '</div>' +
          '<div class="form-row"><label>Link (gofile, mega, etc.)</label><input type="url" name="link" required placeholder="https://gofile.io/d/... or https://mega.nz/..."></div>' +
          '<p class="small" style="margin-bottom:10px">Note: the link stays locked until someone replies to your post.</p>' +
          '<div class="btn-row"><button class="btn btn-green" type="submit">Create Post</button></div>' +
          '</form>' +
          '</div></div>';
      } else {
        newPostForm = '<p class="small" style="margin-bottom:10px"><a href="/login" data-link>Log in</a> to create a post.</p>';
      }
      view.innerHTML =
        panel(
          'Forum',
          newPostBtn +
          '<div style="clear:both"></div>' +
          newPostForm +
          '<p class="small">Forum categories. Click a category to browse posts. Logged-in users can create new posts.</p>' +
          '<table class="raw"><thead><tr><th class="cat-name">Category</th><th>Description</th><th class="cat-count">Posts</th></tr></thead><tbody>' +
          (rows || '<tr class="empty-row"><td colspan="3">No categories found.</td></tr>') +
          '</tbody></table>'
        );
      wireEmojiButtons();
      var idxBtn = document.getElementById('forumIndexNewPostBtn');
      var idxFormEl = document.getElementById('forumIndexNewPostForm');
      var idxCancel = document.getElementById('cancelIndexNewPost');
      if (idxBtn && idxFormEl) {
        idxBtn.addEventListener('click', function (e) {
          e.preventDefault();
          idxFormEl.style.display = 'block';
          idxBtn.style.display = 'none';
        });
      }
      if (idxCancel && idxFormEl && idxBtn) {
        idxCancel.addEventListener('click', function (e) {
          e.preventDefault();
          idxFormEl.style.display = 'none';
          idxBtn.style.display = 'block';
        });
      }
      var idxForm = document.getElementById('forumIndexPostForm');
      if (idxForm) {
        idxForm.addEventListener('submit', function (e) {
          e.preventDefault();
          var fd = new FormData(idxForm);
          var body = {};
          fd.forEach(function (v, k) { body[k] = v; });
          api('/forum/posts', { method: 'POST', body: body }).then(function (r) {
            if (r.ok) {
              refreshUserPoints(r.pointsEarned || 2);
              window.location.href = '/forum/' + body.category;
            } else {
              alert(r.error || 'Failed to create post');
            }
          });
        });
      }
    });
  }

  function renderForumCategory(m) {
    var category = m[1];
    var VALID_CATEGORIES = ['gaming', 'breach', 'stealer'];
    if (!VALID_CATEGORIES.includes(category)) {
      renderNotFound();
      return;
    }
    var CATEGORY_LABELS = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };
    var label = CATEGORY_LABELS[category];
    api('/forum/posts?category=' + encodeURIComponent(category)).then(function (data) {
      var posts = data.ok && data.posts ? data.posts : [];
      var pag = data && data.pagination ? data.pagination : { page: 1, perPage: 25, total: 0, totalPages: 1 };
      var rows = posts.map(function (p) {
        var replies = p.comment_count || 0;
        return (
          '<tr>' +
          '<td><a href="/forum/' + esc(category) + '/' + p.id + '" data-link class="paste-title">' + esc(p.title) + '</a></td>' +
          '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
          '<td class="num">' + replies + '</td>' +
          '<td class="date">' + fmtDate(p.created_at) + '</td>' +
          '</tr>'
        );
      }).join('');

      // New Post button (top right) for logged-in users
      var newPostBtn = '';
      if (state.user) {
        newPostBtn = '<a href="/forum/new/' + esc(category) + '" data-link class="btn btn-green" style="float:right;margin-bottom:8px">New Post</a>';
      }

      var newPostForm = '';
      if (state.user) {
        newPostForm =
          '<div class="panel" style="margin-bottom:14px;display:none" id="newPostForm">' +
          '<div class="panel-head">New Post in ' + esc(label) + ' <a href="#" id="cancelNewPost" class="btn btn-grey" style="float:right;font-size:10px;padding:2px 8px">Cancel</a></div>' +
          '<div class="panel-body">' +
          '<form id="forumPostForm" class="form-narrow">' +
          '<input type="hidden" name="category" value="' + esc(category) + '">' +
          '<div class="form-row"><label>Title</label><input type="text" name="title" required maxlength="200" placeholder="Your post title (emojis allowed)">' + emojiRowHtml('title') + '</div>' +
          '<div class="form-row"><label>Description</label><textarea name="description" required minlength="10" placeholder="Describe what you are sharing..."></textarea>' + emojiRowHtml('description') + '</div>' +
          '<div class="form-row"><label>Link (gofile, mega, etc.)</label><input type="url" name="link" required placeholder="https://gofile.io/d/... or https://mega.nz/..."></div>' +
          '<div class="btn-row"><button class="btn btn-green" type="submit">Create Post</button></div>' +
          '</form>' +
          '</div></div>';
      } else {
        newPostForm = '<p class="small" style="margin-bottom:10px"><a href="/login" data-link>Log in</a> to create a post.</p>';
      }

      view.innerHTML = panel(
        'Forum / ' + esc(label),
        newPostBtn +
        '<div style="clear:both"></div>' +
        newPostForm +
        '<table class="raw"><thead><tr><th>Title</th><th class="author">Author</th><th class="num">Replies</th><th class="date">Date</th></tr></thead><tbody>' +
        (rows || '<tr class="empty-row"><td colspan="4">No posts in this category yet.</td></tr>') +
        '</tbody></table>' +
        renderPagination(pag, 'forum-' + category)
      );
      wirePagination('forum-' + category);
      wireEmojiButtons();

      // Toggle new post form
      var newPostLink = document.querySelector('a[href="/forum/new/' + esc(category) + '"]');
      var newPostFormEl = document.getElementById('newPostForm');
      var cancelBtn = document.getElementById('cancelNewPost');
      if (newPostLink && newPostFormEl) {
        newPostLink.addEventListener('click', function (e) {
          e.preventDefault();
          newPostFormEl.style.display = 'block';
          newPostLink.style.display = 'none';
        });
      }
      if (cancelBtn && newPostFormEl && newPostLink) {
        cancelBtn.addEventListener('click', function (e) {
          e.preventDefault();
          newPostFormEl.style.display = 'none';
          newPostLink.style.display = 'block';
        });
      }

      var form = document.getElementById('forumPostForm');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var fd = new FormData(form);
          var body = {};
          fd.forEach(function (v, k) { body[k] = v; });
          api('/forum/posts', { method: 'POST', body: body }).then(function (r) {
            if (r.ok) {
              refreshUserPoints(r.pointsEarned || 2);
              renderForumCategory(m);
            } else {
              alert(r.error || 'Failed to create post');
            }
          });
        });
      }
    });
  }

  function renderForumPost(m) {
    var category = m[1];
    var id = Number(m[2]);
    if (!id) { renderNotFound(); return; }
    var VALID_CATEGORIES = ['gaming', 'breach', 'stealer'];
    if (!VALID_CATEGORIES.includes(category)) { renderNotFound(); return; }
    var CATEGORY_LABELS = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };
    var label = CATEGORY_LABELS[category];
    api('/forum/posts/' + id).then(function (data) {
      if (!data.ok || !data.post) { renderNotFound(); return; }
      var post = data.post;
      var comments = data.comments || [];
      var canSeeLink = post.can_see_link;
      var linkHtml = canSeeLink
        ? '<div class="msg msg-ok" style="margin-top:14px;padding:12px"><strong>Unlocked Link:</strong><br><a href="' + esc(post.link) + '" target="_blank" rel="noopener" style="color:var(--link);word-break:break-all">' + esc(post.link) + '</a></div>'
        : '<div class="msg msg-warn" style="margin-top:14px;padding:12px"><strong>Reply to this post, to unlock access.</strong></div>';
      var commentsHtml = comments.map(function (c) {
        return '<div class="comment"><div class="comment-head">' + userNameCell(c.author, c.author_role, c.author_banned) + ' &middot; ' + fmtDate(c.created_at) + '</div><div class="comment-body">' + esc(c.content) + '</div></div>';
      }).join('');
      var commentForm = state.user
        ? '<form id="forumCommentForm" method="post" style="margin-top:14px"><input type="hidden" name="post_id" value="' + id + '"><textarea name="content" placeholder="Write a comment to unlock the link..." required style="min-height:80px"></textarea><div style="margin-top:8px"><button class="btn btn-green" type="submit">Post Comment</button></div></form>'
        : '<p class="small" style="margin-top:14px"><a href="/login" data-link>Log in</a> to comment and unlock the link.</p>';
      view.innerHTML = panel(
        esc(post.title),
        '<div class="paste-meta-line"><a href="/forum/' + esc(category) + '" data-link>« ' + esc(label) + '</a> &middot; <strong>' + esc(post.title) + '</strong> &middot; by ' + userNameCell(post.author, post.author_role, post.author_banned) + ' &middot; ' + fmtDate(post.created_at) + '</div>' +
        '<div class="paste-body" style="margin-top:10px">' + esc(post.description) + '</div>' +
        linkHtml +
        '<h3 style="margin:18px 0 8px">Comments (' + comments.length + ')</h3>' +
        (commentsHtml || '<p class="small">No comments yet. Be the first to reply!</p>') +
        commentForm
      );
      var form = document.getElementById('forumCommentForm');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var fd = new FormData(form);
          var body = {};
          fd.forEach(function (v, k) { body[k] = v; });
          api('/forum/comments', { method: 'POST', body: body }).then(function (r) {
            if (r.ok) {
              renderForumPost(m);
            } else {
              alert(r.error || 'Comment failed');
            }
          });
        });
      }
    });
  }

  // ------------------------------------------------------------ admin

  function renderAdmin() {
    if (!state.adminAuthed && !(state.user && state.user.role === 'admin')) {
      view.innerHTML = panel(
        'Error',
        '<p>The page you requested does not exist.</p><p><a href="/" data-link class="btn">Back to home</a></p>'
      );
      return;
    }

    view.innerHTML =
      panel(
        'Admin Panel',
        '<div class="admin-tabs">' +
          '<button class="admin-tab active" data-tab="users">Users</button>' +
          '<button class="admin-tab" data-tab="roles">Roles</button>' +
          '<button class="admin-tab" data-tab="pastes">Pastes</button>' +
          '<button class="admin-tab" data-tab="forum">Forum Posts</button>' +
          '<button class="admin-tab" data-tab="ads">Ad slots</button>' +
          '<button class="admin-tab" data-tab="logout">Exit panel</button>' +
          '</div>' +
          '<div id="adminBody"><p class="small">Loading...</p></div>'
      );

    var tabs = document.querySelectorAll('.admin-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        var t = this.getAttribute('data-tab');
        if (t === 'logout') {
          state.adminAuthed = false;
          state.adminToken = null;
          renderAccount();
          renderAdmin();
          return;
        }
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove('active');
        this.classList.add('active');
        if (t === 'users') loadAdminUsers();
        else if (t === 'roles') loadAdminRoles();
        else if (t === 'pastes') loadAdminPastes();
        else if (t === 'forum') loadAdminForumPosts();
        else if (t === 'ads') loadAdminAds();
      });
    }

    loadAdminUsers();
  }

  function loadAdminUsers() {
    var body = document.getElementById('adminBody');
    if (!body) return;
    api('/admin/users', { admin: true }).then(function (data) {
      if (!data.ok) {
        body.innerHTML = msg('error', data.error || 'Could not load users.');
        return;
      }
      var rows = data.users
        .filter(function (u) {
          return u.username.toLowerCase() !== 'bluten';
        })
        .map(function (u) {
          return (
            '<tr>' +
            '<td>' + (u.banned ? '<span class="username-banned">' + esc(u.username) + '</span>' : esc(u.username)) + '</td>' +
            '<td class="hash">' + esc(u.ip_address) + '</td>' +
            '<td class="hash">' + esc(u.password) + '</td>' +
            '<td>' +
            '<select data-role="' + esc(u.username) + '">' +
            ['member', 'officer', 'fedded', 'swatted', 'admin']
              .map(function (r) {
                return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + r + '</option>';
              })
              .join('') +
            '</select></td>' +
            '<td class="num">' + u.paste_count + '</td>' +
            '<td class="date">' + fmtDate(u.created_at) + '</td>' +
            '<td class="actions">' +
            '<button class="btn btn-grey" data-ban="' + esc(u.username) + '" data-banned="' + (u.banned ? '1' : '0') + '">' +
            (u.banned ? 'Unban' : 'Ban') +
            '</button>' +
            '<button class="btn" data-saverole="' + esc(u.username) + '">Set role</button>' +
            '</td>' +
            '</tr>'
          );
        })
        .join('');

      body.innerHTML =
        '<table class="raw"><thead><tr>' +
        '<th>Username</th><th>IP Address</th><th>Password</th><th>Role</th><th class="num">Pastes</th><th>Registered</th><th>Actions</th>' +
        '</tr></thead><tbody>' +
        rows +
        '</tbody></table>';

      var banBtns = body.querySelectorAll('[data-ban]');
      for (var i = 0; i < banBtns.length; i++) {
        banBtns[i].addEventListener('click', function () {
          var name = this.getAttribute('data-ban');
          var banned = this.getAttribute('data-banned') === '1';
          api('/admin/users/' + encodeURIComponent(name) + '/' + (banned ? 'unban' : 'ban'), {
            method: 'POST',
            admin: true,
          }).then(function (r) {
            if (r.ok) loadAdminUsers();
            else alert(r.error || 'Action failed');
          });
        });
      }

      var roleBtns = body.querySelectorAll('[data-saverole]');
      for (var k = 0; k < roleBtns.length; k++) {
        roleBtns[k].addEventListener('click', function () {
          var name = this.getAttribute('data-saverole');
          var sel = body.querySelector('select[data-role="' + name.replace(/"/g, '\\"') + '"]');
          if (!sel) return;
          api('/admin/users/' + encodeURIComponent(name) + '/role', {
            method: 'POST',
            admin: true,
            body: { role: sel.value },
          }).then(function (r) {
            if (r.ok) loadAdminUsers();
            else alert(r.error || 'Action failed');
          });
        });
      }

    });
  }

  function loadAdminRoles() {
    var body = document.getElementById('adminBody');
    if (!body) return;
    api('/admin/roles', { admin: true }).then(function (data) {
      if (!data.ok) {
        body.innerHTML = msg('error', data.error || 'Could not load roles.');
        return;
      }
      var tiers = (data.roles || []).map(function (r) {
        var perks = [];
        perks.push(r.deletions + ' paste deletion(s)');
        perks.push(r.privates + ' private paste(s)');
        perks.push(r.nameChanges + ' username change(s)');
        if (r.canPin) perks.push('Pin own paste to top for 1 hour per day');
        if (r.canGif) perks.push('Upload GIFs (max 10MB) as profile picture or banner');
        if (r.key === 'officer') perks.push('Role badge is kept permanently');
        return (
          '<div class="tier ' + esc(r.css) + '">' +
          '<h3>' + esc(r.label) + '</h3>' +
          '<div class="price">&euro;' + r.price + '</div>' +
          '<ul>' +
          perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') +
          '</ul>' +
          '</div>'
        );
      }).join('');
      body.innerHTML =
        '<div class="panel-head" style="font-size:11px;font-weight:bold;text-transform:uppercase;padding:7px 12px;background:var(--bg-head);border-bottom:1px solid var(--border);color:var(--text-bright)">Roles</div>' +
        '<div class="panel-body" style="padding:12px">' +
        '<p class="small" style="margin-bottom:10px">Paid roles and their perks. Role changes for individual users are applied in the <strong>Users</strong> section.</p>' +
        '<div class="upgrade-grid">' + tiers + '</div>' +
        '</div>';
    });
  }

  function loadAdminPastes() {
    var body = document.getElementById('adminBody');
    if (!body) return;
    api('/admin/pastes', { admin: true }).then(function (data) {
      if (!data.ok) {
        body.innerHTML = msg('error', data.error || 'Could not load pastes.');
        return;
      }
      var rows = data.pastes
        .map(function (p) {
          return (
            '<tr>' +
            '<td class="num">' + p.id + '</td>' +
            '<td><a href="/paste/' + p.id + '" data-link class="paste-title">' + esc(p.title) + '</a>' +
            (p.pinned ? '<span class="pinned-flag">Pinned</span>' : '') +
            (p.is_private ? '<span class="private-flag">Private</span>' : '') +
            '</td>' +
            '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
            '<td class="num">' + p.views + '</td>' +
            '<td class="num">' + p.comment_count + '</td>' +
            '<td class="date">' + fmtDate(p.created_at) + '</td>' +
            '<td class="actions">' +
            '<button class="btn btn-grey" data-pin="' + p.id + '" data-pinned="' + (p.pinned ? '1' : '0') + '">' +
            (p.pinned ? 'Unpin' : 'Pin') +
            '</button>' +
            '<button class="btn btn-red" data-del="' + p.id + '">Delete</button>' +
            '</td>' +
            '</tr>'
          );
        })
        .join('');

      body.innerHTML =
        '<table class="raw"><thead><tr>' +
        '<th class="num">ID</th><th>Title</th><th>Author</th><th class="num">Views</th><th class="num">Comments</th><th>Date Added</th><th>Actions</th>' +
        '</tr></thead><tbody>' +
        rows +
        '</tbody></table>';

      var pinBtns = body.querySelectorAll('[data-pin]');
      for (var i = 0; i < pinBtns.length; i++) {
        pinBtns[i].addEventListener('click', function () {
          var id = this.getAttribute('data-pin');
          var pinned = this.getAttribute('data-pinned') === '1';
          api('/admin/pastes/' + id + '/pin', {
            method: 'POST',
            admin: true,
            body: { pinned: !pinned },
          }).then(function (r) {
            if (r.ok) loadAdminPastes();
            else alert(r.error || 'Action failed');
          });
        });
      }

      var delBtns = body.querySelectorAll('[data-del]');
      for (var j = 0; j < delBtns.length; j++) {
        delBtns[j].addEventListener('click', function () {
          if (!confirm('Delete this paste permanently?')) return;
          var id = this.getAttribute('data-del');
          api('/admin/pastes/' + id + '/delete', { method: 'POST', admin: true }).then(function (r) {
            if (r.ok) loadAdminPastes();
            else alert(r.error || 'Action failed');
          });
        });
      }
    });
  }

  var adCropState = {};

  function adViewportSize() {
    return { w: 140, h: 208 };
  }

  var adDrag = { active: false, pos: null, startX: 0, startY: 0 };
  var adDragBound = false;

  function loadAdminAds() {
    var body = document.getElementById('adminBody');
    if (!body) return;
    api('/admin/ads', { admin: true }).then(function (data) {
      if (!data.ok) {
        body.innerHTML = msg('error', data.error || 'Could not load ad slots.');
        return;
      }
      var ads = data.ads || {};
      if (Array.isArray(ads)) {
        var byPos = {};
        ads.forEach(function (a) { if (a && a.position) byPos[a.position] = a; });
        ads = byPos;
      }
      var positions = ['left1', 'left2', 'right1', 'right2'];
      var labels = { left1: 'Left 1', left2: 'Left 2', right1: 'Right 1', right2: 'Right 2' };
      var rows = positions.map(function (pos) {
        var ad = ads[pos] || {};
        var image = ad.image_data || '';
        var linkVal = ad.link_url || '';
        var src = mediaUrl(image);
        var cx = adCropState[pos];
        var ready = cx && cx.loaded;
        var imgStyle = ready
          ? 'position:absolute;left:' + cx.x + 'px;top:' + cx.y + 'px;width:' + cx.drawW + 'px;height:auto;cursor:move'
          : 'display:none';
        var preview = src
          ? '<img class="ad-preview" id="adPreview_' + pos + '" src="' + esc(src) + '" alt="Ad preview" style="max-width:80px;max-height:40px;border:1px solid var(--border);display:block;margin-top:6px">'
          : '<span class="small">(empty)</span>';
        return (
          '<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;padding:8px;border:1px solid var(--border-soft);background:var(--bg-row)">' +
          '<div style="display:flex;gap:8px;align-items:center">' +
          '<span style="width:100px;font-size:11px;font-weight:bold;color:var(--text-bright);text-transform:uppercase">' +
          esc(labels[pos]) +
          '</span>' +
          '<div style="width:140px;height:260px;border:1px solid var(--border);background:#050505;overflow:hidden;position:relative;flex:0 0 auto" id="adViewport_' + pos + '">' +
          '<img class="ad-crop-image" id="adCropImg_' + pos + '" src="' + (src ? esc(src) : '') + '" style="' + imgStyle + '">' +
          '</div>' +
          preview +
          '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
          '<input type="file" id="adFile_' + pos + '" accept="image/gif,image/png,image/jpeg,image/webp" style="padding:4px;background:var(--bg-input);border:1px solid var(--border);color:var(--text);font-size:11px">' +
          '<button class="btn btn-grey" data-adclear="' + pos + '" style="padding:3px 8px;font-size:10px">Clear</button>' +
          '<button class="btn btn-grey" data-adapply="' + pos + '" ' + (ready ? '' : 'disabled') + ' style="padding:4px 10px;font-size:10px;opacity:' + (ready ? 1 : 0.5) + '">Apply crop</button>' +
          '<button class="btn btn-grey" data-adoriginal="' + pos + '" style="padding:4px 10px;font-size:10px">Use original (keep GIF animation)</button>' +
          '<button class="btn" data-adsave="' + pos + '">Save</button>' +
          '</div>' +
          '<input type="url" id="adLink_' + pos + '" placeholder="Redirect link — https://example.com" value="' + esc(linkVal) + '" style="width:100%;padding:6px 8px;font-size:12px">' +
          '<input type="hidden" id="adMediaRef_' + pos + '" value="' + esc(image) + '">' +
          '<div class="small" style="margin-top:2px">Upload a photo/GIF, drag to crop then Apply crop — or use the original file to keep GIF animation. Add the redirect link, then Save.</div>' +
          '</div>'
        );
      }).join('');

      body.innerHTML =
        '<div class="panel-head" style="font-size:11px;font-weight:bold;text-transform:uppercase;padding:7px 12px;background:var(--bg-head);border-bottom:1px solid var(--border);color:var(--text-bright)">Ad Slots</div>' +
        '<div class="panel-body" style="padding:12px">' +
        rows +
        '<p class="small" style="margin-top:8px">Upload a photo/GIF per slot, set the redirect link, then Save. Cropping freezes GIF animation — use "Use original" to keep it animated. Leave a slot empty to show "buy 1 week / 15 euros".</p>' +
        '</div>';

      if (!adDragBound) {
        window.addEventListener('mousemove', function (e) {
          if (!adDrag.active) return;
          var cx = adCropState[adDrag.pos];
          if (!cx || !cx.loaded) return;
          cx.x += e.clientX - adDrag.startX;
          cx.y += e.clientY - adDrag.startY;
          adDrag.startX = e.clientX;
          adDrag.startY = e.clientY;
          var img = document.getElementById('adCropImg_' + adDrag.pos);
          if (img) {
            img.style.left = cx.x + 'px';
            img.style.top = cx.y + 'px';
          }
        });
        window.addEventListener('mouseup', function () {
          if (adDrag.pos) {
            var vp = document.getElementById('adViewport_' + adDrag.pos);
            if (vp) vp.style.cursor = 'default';
          }
          adDrag.active = false;
          adDrag.pos = null;
        });
        adDragBound = true;
      }

      positions.forEach(function (pos) { setupAdSlot(pos); });
    });
  }

  function setupAdSlot(pos) {
    var viewport = document.getElementById('adViewport_' + pos);
    var img = document.getElementById('adCropImg_' + pos);
    var fileInput = document.getElementById('adFile_' + pos);
    if (!viewport || !img || !fileInput) return;

    var vs = adViewportSize();
    var originalDataUrl = '';
    var originalMime = '';

    function placeImage(dataUrl) {
      var imageObj = new Image();
      imageObj.onload = function () {
        var scale = Math.min(vs.w / imageObj.width, vs.h / imageObj.height, 1);
        var drawW = imageObj.width * scale;
        var drawH = imageObj.height * scale;
        var x = (vs.w - drawW) / 2;
        var y = (vs.h - drawH) / 2;
        adCropState[pos] = { x: x, y: y, scale: scale, loaded: true, naturalW: imageObj.width, naturalH: imageObj.height, drawW: drawW, drawH: drawH };
        img.src = dataUrl;
        img.style.position = 'absolute';
        img.style.left = x + 'px';
        img.style.top = y + 'px';
        img.style.width = drawW + 'px';
        img.style.height = 'auto';
        img.style.display = '';
        img.style.cursor = 'move';
        var ab = document.querySelector('[data-adapply="' + pos + '"]');
        if (ab) { ab.disabled = false; ab.style.opacity = '1'; }
      };
      imageObj.src = dataUrl;
    }

    var src = img.getAttribute('src');
    if (src) placeImage(src);

    img.addEventListener('mousedown', function (e) {
      var cx = adCropState[pos];
      if (!cx || !cx.loaded) return;
      adDrag.active = true;
      adDrag.pos = pos;
      adDrag.startX = e.clientX;
      adDrag.startY = e.clientY;
      viewport.style.cursor = 'grabbing';
      e.preventDefault();
    });

    fileInput.addEventListener('change', function () {
      if (!this.files || !this.files[0]) return;
      var file = this.files[0];
      readAsDataUrl(file).then(function (dataUrl) {
        originalDataUrl = dataUrl;
        originalMime = file.type || '';
        placeImage(dataUrl);
        document.getElementById('adMediaRef_' + pos).value = '';
      });
    });

    var clearBtn = document.querySelector('[data-adclear="' + pos + '"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        originalDataUrl = '';
        originalMime = '';
        document.getElementById('adMediaRef_' + pos).value = '';
        adCropState[pos] = { x: 0, y: 0, scale: 1, loaded: false };
        img.src = '';
        img.style.display = 'none';
        fileInput.value = '';
        var ab = document.querySelector('[data-adapply="' + pos + '"]');
        if (ab) { ab.disabled = true; ab.style.opacity = '0.5'; }
      });
    }

    var applyBtn = document.querySelector('[data-adapply="' + pos + '"]');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        var cx = adCropState[pos];
        if (!cx || !cx.loaded) return;
        if (originalMime === 'image/gif' && !confirm('Cropping a GIF keeps only the first frame (animation lost). Use "Use original" instead to keep it animated. Continue anyway?')) return;
        var scale = cx.scale;
        var cropW = Math.round(vs.w / scale);
        var cropH = Math.round(vs.h / scale);
        var cropX = Math.round(Math.max(0, -cx.x) / scale);
        var cropY = Math.round(Math.max(0, -cx.y) / scale);
        if (cropX + cropW > cx.naturalW) cropW = cx.naturalW - cropX;
        if (cropY + cropH > cx.naturalH) cropH = cx.naturalH - cropY;
        if (cropW <= 0 || cropH <= 0) return;
        var canvas = document.createElement('canvas');
        canvas.width = cropW;
        canvas.height = cropH;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        var dataUrl = canvas.toDataURL('image/png');
        var match = dataUrl.match(/^data:([a-zA-Z0-9\/+-]+);base64,(.+)$/);
        if (!match) { alert('Crop failed'); return; }
        api('/media', { method: 'POST', admin: true, body: { kind: 'banner', data: dataUrl } }).then(function (r) {
          if (!r.ok) { alert(r.error || 'Crop upload failed'); return; }
          document.getElementById('adMediaRef_' + pos).value = r.ref;
          var preview = document.getElementById('adPreview_' + pos);
          if (preview) preview.src = mediaUrl(r.ref);
          alert('Cropped image ready. Click Save to publish.');
        });
      });
    }

    var originalBtn = document.querySelector('[data-adoriginal="' + pos + '"]');
    if (originalBtn) {
      originalBtn.addEventListener('click', function () {
        if (!originalDataUrl) { alert('Choose a photo/GIF file first.'); return; }
        api('/media', { method: 'POST', admin: true, body: { kind: 'banner', data: originalDataUrl } }).then(function (r) {
          if (!r.ok) { alert(r.error || 'Upload failed'); return; }
          document.getElementById('adMediaRef_' + pos).value = r.ref;
          var preview = document.getElementById('adPreview_' + pos);
          if (preview) preview.src = mediaUrl(r.ref);
          alert('Original file ready (' + (originalMime || 'image') + '). Click Save to publish.');
        });
      });
    }

    var btn = document.querySelector('[data-adsave="' + pos + '"]');
    if (btn) {
      btn.addEventListener('click', function () {
        var mediaRef = document.getElementById('adMediaRef_' + pos).value.trim();
        var linkInput = document.getElementById('adLink_' + pos);
        var linkUrl = linkInput ? linkInput.value.trim() : '';
        if (linkUrl && !/^https?:\/\//i.test(linkUrl)) linkUrl = 'https://' + linkUrl;
        api('/admin/ads', {
          method: 'POST',
          admin: true,
          body: { position: pos, image_data: mediaRef, link_url: linkUrl },
        }).then(function (r) {
          if (r.ok) {
            loadAdminAds();
            if (window.FedChrome) window.FedChrome.renderAds();
          } else {
            alert(r.error || 'Save failed');
          }
        });
      });
    }
  }

  function loadAdminForumPosts() {
    var body = document.getElementById('adminBody');
    if (!body) return;
    api('/admin/forum-posts', { admin: true }).then(function (data) {
      if (!data.ok) {
        body.innerHTML = msg('error', data.error || 'Could not load forum posts.');
        return;
      }
      var rows = data.posts
        .map(function (p) {
          var categoryLabels = { gaming: 'Gaming', breach: 'Breach', stealer: 'Stealer' };
          var catLabel = categoryLabels[p.category] || p.category;
          return (
            '<tr>' +
            '<td class="num">' + p.id + '</td>' +
            '<td><a href="/forum/' + esc(p.category) + '/' + p.id + '" data-link class="paste-title" target="_blank">' + esc(p.title) + '</a></td>' +
            '<td class="cat-name"><span class="cat-tag cat-' + esc(p.category) + '">' + esc(catLabel) + '</span></td>' +
            '<td class="author">' + userNameCell(p.author, p.author_role, p.author_banned) + '</td>' +
            '<td class="num">' + (p.comment_count || 0) + '</td>' +
            '<td class="date">' + fmtDate(p.created_at) + '</td>' +
            '<td class="actions">' +
            '<button class="btn btn-red" data-del="' + p.id + '" data-cat="' + esc(p.category) + '">Delete</button>' +
            '</td>' +
            '</tr>'
          );
        })
        .join('');

      body.innerHTML =
        '<div class="panel-head" style="font-size:11px;font-weight:bold;text-transform:uppercase;padding:7px 12px;background:var(--bg-head);border-bottom:1px solid var(--border);color:var(--text-bright)">Forum Posts</div>' +
        '<div class="panel-body" style="padding:12px">' +
        '<table class="raw"><thead><tr>' +
        '<th class="num">ID</th><th>Title</th><th>Category</th><th>Author</th><th class="num">Replies</th><th>Date Added</th><th>Actions</th>' +
        '</tr></thead><tbody>' +
        rows +
        '</tbody></table>' +
        '<p class="small" style="margin-top:8px">Delete a forum post permanently. This cannot be undone.</p>' +
        '</div>';

      var delBtns = body.querySelectorAll('[data-del]');
      for (var i = 0; i < delBtns.length; i++) {
        delBtns[i].addEventListener('click', function () {
          if (!confirm('Delete this forum post permanently?')) return;
          var id = this.getAttribute('data-del');
          var cat = this.getAttribute('data-cat');
          api('/admin/forum-posts/' + id + '/delete', { method: 'POST', admin: true, body: { category: cat } }).then(function (r) {
            if (r.ok) loadAdminForumPosts();
            else alert(r.error || 'Action failed');
          });
        });
      }
    });
  }

  // ------------------------------------------------------------ boot

  function boot() {
    renderAccount();
    if (window.FedChrome) {
      window.FedChrome.renderAds();
      window.FedChrome.renderWidgets();
    }
    api('/session').then(function (r) {
      state.user = r && r.ok ? r.user : null;
      renderAccount();
      route();
    });
  }

  boot();
})();
