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
    var labels = { officer: '[Officer]', fedded: '[Fedded]', swatted: '[Swatted]', admin: '[Admin]' };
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

  // Breadcrumb navigation
  function renderBreadcrumb(path) {
    var parts = path.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    var html = '<div class="breadcrumb">';
    html += '<a href="/" data-link style="color:var(--link)">[ Index ]</a>';
    if (parts.length >= 1) {
      var crumbs = {
        forum: { label: 'Forum', url: '/forum' },
        pastes: { label: 'Pastes', url: '/pastes' },
        users: { label: 'Users', url: '/users' },
        upgrade: { label: 'Upgrade', url: '/upgrade' },
        admin: { label: 'Admin', url: '/admin' },
        tos: { label: 'Terms', url: '/tos' },
        paste: { label: 'Paste', url: '/pastes' },
        user: { label: 'User', url: '/users' },
        gaming: { label: 'Gaming', url: '/forum/gaming' },
        breach: { label: 'Breach', url: '/forum/breach' },
        stealer: { label: 'Stealer', url: '/forum/stealer' },
        new: { label: 'New Post', url: null }
      };
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i];
        if (part === 'forum' && parts[i+1] && ['gaming','breach','stealer'].includes(parts[i+1])) continue; // skip double forum
        if (crumbs[part]) {
          html += ' &gt; ';
          if (crumbs[part].url) {
            html += '<a href="' + crumbs[part].url + '" data-link style="color:var(--link)">[ ' + esc(crumbs[part].label) + ' ]</a>';
          } else {
            html += '<span style="color:var(--text-bright)">[ ' + esc(crumbs[part].label) + ' ]</span>';
          }
        } else if (/^\d+$/.test(part)) {
          // numeric ID - skip in breadcrumb, parent already shows
        } else if (part) {
          html += ' &gt; <span style="color:var(--text-bright)">[ ' + esc(part.charAt(0).toUpperCase() + part.slice(1)) + ' ]</span>';
        }
      }
      html += '</div>';
      return html;
    }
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

  // ------------------------------------------------------------ ad slots

  function slotId(position) {
    return 'ad' + position.charAt(0).toUpperCase() + position.slice(1);
  }

  function renderAds() {
    api('/ads').then(function (data) {
      var ads = data && data.ok && data.ads ? data.ads : {};
      ['left1', 'left2', 'right1', 'right2'].forEach(function (pos) {
        var slot = document.getElementById(slotId(pos));
        if (!slot) return;
        var ad = ads[pos] || null;
        if (ad && ad.image) {
          slot.className = 'ad-slot';
          var wrap = ad.link ? '<a href="' + esc(ad.link) + '" target="_blank" rel="noopener nofollow" style="display:block;width:100%">' : '';
          var close = ad.link ? '</a>' : '';
          slot.innerHTML =
            wrap +
            '<img src="' + esc(ad.image) + '" alt="Advertisement" style="display:block;width:100%;height:auto;border:0">' +
            close;
        } else {
          slot.className = 'ad-slot empty';
          slot.innerHTML =
            '<strong>Buy 1 week</strong><br><span style="font-size:10px">15 euros</span>';
        }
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
    { re: /^\/login$/, handler: renderLogin },
    { re: /^\/register$/, handler: renderRegister },
    { re: /^\/upgrade$/, handler: renderUpgrade },
    { re: /^\/tos$/, handler: renderTos },
    { re: /^\/admin$/, handler: renderAdmin },
    { re: /^\/forum$/, handler: renderForumIndex },
    { re: /^\/forum\/([a-z]+)$/, handler: renderForumCategory },
    { re: /^\/forum\/([a-z]+)\/(\d+)$/, handler: renderForumPost },
  ];

  function navigate(path, replace) {
    if (replace) history.replaceState({}, '', path);
    else history.pushState({}, '', path);
    route();
  }

  function route() {
    var path = location.pathname;
    setActiveNav(path);
    // Render breadcrumb for non-home pages
    if (path !== '/') {
      var bc = document.getElementById('breadcrumbContainer');
      if (bc) bc.innerHTML = renderBreadcrumb(path);
    }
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
    var links = document.querySelectorAll('.navlink[data-nav]');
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
    if (!navAccount) return;
    var profileLink = document.getElementById('navProfile');
    if (state.user) {
      var rb = (state.user.role && state.user.role !== 'member')
        ? ' <span class="role-tag role-' + esc(state.user.role) + '">[' + esc({officer:'Officer',fedded:'Fedded',swatted:'Swatted',admin:'Admin'}[state.user.role] || state.user.role) + ']</span>'
        : '';
      navAccount.innerHTML =
        'Logged in as <span class="username"><a href="/user/' +
        encodeURIComponent(state.user.username) +
        '" data-link>' +
        esc(state.user.username) +
        '</a></span>' + rb + ' <span class="navsep">|</span> <a href="#" id="logoutLink">Logout</a>';
      var lo = document.getElementById('logoutLink');
      if (lo) {
        lo.addEventListener('click', function (e) {
          e.preventDefault();
          api('/session', { method: 'DELETE' }).then(function () {
            setToken(null);
            state.user = null;
            renderAccount();
            navigate('/');
          });
        });
      }
      if (profileLink) {
        profileLink.href = '/user/' + encodeURIComponent(state.user.username);
        profileLink.style.display = '';
      }
    } else {
      navAccount.innerHTML =
        '<a href="/login" data-link>Login</a> <span class="navsep">|</span> <a href="/register" data-link>Register</a>';
      if (profileLink) profileLink.style.display = 'none';
    }

    var adminLink = document.querySelector('.admin-link');
    if (adminLink) adminLink.style.display = (state.adminAuthed || (state.user && state.user.role === 'admin')) ? 'inline' : 'none';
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
      api('/pastes?q=' + encodeURIComponent(q) + '&page=' + page),
      api('/stats')
    ]).then(function (results) {
      var data = results[0];
      var stats = results[1].ok ? results[1] : { users: 0, pastes: 0, forum_posts: 0 };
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
        '</div>';

      var breadcrumbHtml = renderBreadcrumb('/');
      view.innerHTML =
        statsHtml +
        breadcrumbHtml +
        panel(
          'Welcome',
          '<p style="font-size:13px;color:var(--text-dim);margin-bottom:10px">' +
            'Fedwiki Forum is a community message board. Pastes, comments and user profiles are stored in the forum database.' +
            '</p>' +
            '<div class="searchbar">' +
            '<input type="search" id="homeSearch" placeholder="Search pastes by title or content" value="' + esc(q) + '">' +
            '<button class="btn" id="homeSearchBtn">Search</button>' +
            '<a href="/upload" data-link class="btn btn-grey">Add Paste</a>' +
            '</div>'
        ) +
        panel(
          q ? 'Search Results' : 'Latest Pastes',
          '<table class="raw"><thead><tr>' +
            '<th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Author</th><th>Date Added</th>' +
            '</tr></thead><tbody>' +
            rows +
            '</tbody></table>' +
            renderPagination(pag, 'home')
        );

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
        renderBreadcrumb('/pastes') +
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
        renderBreadcrumb('/paste/' + id) +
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
        renderBreadcrumb('/upload') +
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
      renderBreadcrumb('/upload') +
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
        renderBreadcrumb('/users') +
        panel(
          'Registered Users',
          '<table class="raw"><thead><tr><th>Username</th><th>Role</th><th>Bio</th><th>Registered</th></tr></thead>' +
            '<tbody>' +
            rows +
            '</tbody></table>'
      );
    });
  }

  function renderProfile(m) {
    var name = decodeURIComponent(m[1]);
    api('/users/' + encodeURIComponent(name)).then(function (data) {
      if (!data.ok) {
        view.innerHTML = panel('User', msg('error', data.error || 'User not found.'));
        return;
      }
      view.innerHTML = renderBreadcrumb('/user/' + name);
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

      var nameChangeBox = '';
      if (isSelf && state.user.limits && state.user.limits.nameChanges > 0) {
        nameChangeBox = panel(
          'Change username',
          '<div id="nameMsg"></div>' +
            '<div class="form-row"><label for="newName">New username</label>' +
            '<input type="text" id="newName" maxlength="32"></div>' +
            '<div class="btn-row"><button class="btn" id="nameBtn">Change username</button>' +
            '<span class="small">' +
            (state.user.stats ? state.user.stats.nameChanges : 0) +
            ' of ' +
            state.user.limits.nameChanges +
            ' used</span></div>'
        );
      }

      view.innerHTML =
        panel(
          'Profile: ' + u.username,
          '<img class="profile-banner" src="' + esc(profileImg(u.banner)) + '" alt="Profile banner">' +
            '<div class="profile-head">' +
            '<img class="profile-pfp" src="' + esc(profileImg(u.pfp)) + '" alt="Profile picture">' +
            '<div style="flex:1">' +
            '<div class="profile-name">' + esc(u.username) + roleBadge(u.role) + (u.banned ? ' <span class="username-banned">[BANNED]</span>' : '') + '</div>' +
            '<div class="profile-sub">Registered ' + fmtDate(u.created_at) + '</div>' +
            '<div class="profile-bio">' + esc(u.bio || 'No bio provided.') + '</div>' +
            '<div class="stat-row">' +
            '<div class="stat"><span class="stat-num">' + data.stats.pastes + '</span><span class="stat-lab">Pastes</span></div>' +
            '<div class="stat"><span class="stat-num">' + data.stats.comments + '</span><span class="stat-lab">Comments</span></div>' +
            '<div class="stat"><span class="stat-num">' + (state.user && isSelf ? state.user.stats.privates : 0) + '</span><span class="stat-lab">Private</span></div>' +
            '</div>' +
            '</div></div>'
        ) +
        panel(
          'Published Pastes',
          '<table class="raw"><thead><tr><th class="num">Views</th><th class="num">Comments</th><th>Title</th><th>Date Added</th></tr></thead>' +
            '<tbody>' +
            pasteRows +
            '</tbody></table>'
        ) +
        panel(
          'Comments',
          '<table class="raw"><thead><tr><th>Paste</th><th>Comment</th><th>Date</th></tr></thead>' +
            '<tbody>' +
            commentRows +
            '</tbody></table>'
        ) +
        editBox +
        nameChangeBox;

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
                    bio: document.getElementById('bioInput').value,
                    pfp: pfpRef ? pfpRef : u.pfp,
                    banner: bannerRef ? bannerRef : u.banner,
                  },
                });
              })
              .then(function (r) {
                if (r.ok) {
                  state.user = r.user;
                  box.innerHTML = msg('ok', 'Profile saved.');
                  renderAccount();
                  renderProfile(m);
                } else {
                  box.innerHTML = msg('error', r.error || 'Save failed.');
                }
              });
          });
        }

        var nb = document.getElementById('nameBtn');
        if (nb) {
          nb.addEventListener('click', function () {
            api('/users/' + encodeURIComponent(u.username) + '/name', {
              method: 'POST',
              body: { username: document.getElementById('newName').value },
            }).then(function (r) {
              var box = document.getElementById('nameMsg');
              if (r.ok) {
                box.innerHTML = msg('ok', 'Username changed to ' + r.user.username + '.');
                setToken(token());
                state.user = r.user;
                renderAccount();
                setTimeout(function () {
                  navigate('/user/' + encodeURIComponent(r.user.username));
                }, 600);
              } else {
                box.innerHTML = msg('error', r.error || 'Change failed.');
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
      renderBreadcrumb('/login') +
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
      renderBreadcrumb('/register') +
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

  function renderUpgrade() {
    api('/upgrade').then(function (data) {
      var tiers = '';
      if (data.ok) {
        tiers = data.roles
          .map(function (r) {
            var perks = [];
            perks.push(r.deletions + ' paste deletion(s)');
            perks.push(r.privates + ' private paste(s)');
            perks.push(r.nameChanges + ' username change(s)');
            if (r.canPin) perks.push('Pin own paste to top for 1 hour per day');
            if (r.canGif) perks.push('Upload GIFs (max 10MB) as profile picture or banner');
            if (r.key === 'officer') perks.push('Role badge is kept permanently');
            var roleTag = '<span class="role-tag role-' + esc(r.key) + '">[' + esc(r.label) + ']</span>';
            return (
              '<div class="tier ' + esc(r.css) + '">' +
              '<h3>' + roleTag + ' ' + esc(r.label) + '</h3>' +
              '<div class="price">&euro;' + r.price + '</div>' +
              '<ul>' +
              perks
                .map(function (p) {
                  return '<li>' + esc(p) + '</li>';
                })
                .join('') +
              '</ul>' +
              '<p class="small">Role changes are applied by an administrator.</p>' +
              '</div>'
            );
          })
          .join('');
      }

      view.innerHTML =
        renderBreadcrumb('/upgrade') +
        panel(
          'Account Upgrades',
          '<p style="font-size:13px;color:var(--text-dim);margin-bottom:12px">Paid roles unlock extra capabilities on the board. ' +
            'Per acquistare un ruolo contattare <strong>@govpanel</strong> su Telegram.</p>' +
            '<div class="upgrade-grid">' +
            tiers +
            '</div>'
        );
    });
  }

  // ------------------------------------------------------------ terms of service

  function renderTos() {
    view.innerHTML = panel(
      'Terms of Service',
      renderBreadcrumb('/tos') +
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
      view.innerHTML =
        renderBreadcrumb('/forum') +
        panel(
          'Forum',
          '<p class="small">Forum categories. Click a category to browse posts. Logged-in users can create new posts.</p>' +
          '<table class="raw"><thead><tr><th class="cat-name">Category</th><th>Description</th><th class="cat-count">Posts</th></tr></thead><tbody>' +
          (rows || '<tr class="empty-row"><td colspan="3">No categories found.</td></tr>') +
          '</tbody></table>'
        );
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
          '<div class="form-row"><label>Title</label><input type="text" name="title" required maxlength="200" placeholder="Your post title (emojis allowed)"></div>' +
          '<div class="form-row"><label>Description</label><textarea name="description" required minlength="10" placeholder="Describe what you are sharing..."></textarea></div>' +
          '<div class="form-row"><label>Link (gofile, mega, etc.)</label><input type="url" name="link" required placeholder="https://gofile.io/d/... or https://mega.nz/..."></div>' +
          '<div class="btn-row"><button class="btn btn-green" type="submit">Create Post</button></div>' +
          '</form>' +
          '</div></div>';
      } else {
        newPostForm = '<p class="small" style="margin-bottom:10px"><a href="/login" data-link>Log in</a> to create a post.</p>';
      }

      view.innerHTML = panel(
        'Forum / ' + esc(label),
        renderBreadcrumb('/forum/' + category) + newPostBtn +
        '<div style="clear:both"></div>' +
        newPostForm +
        '<table class="raw"><thead><tr><th>Title</th><th class="author">Author</th><th class="num">Replies</th><th class="date">Date</th></tr></thead><tbody>' +
        (rows || '<tr class="empty-row"><td colspan="4">No posts in this category yet.</td></tr>') +
        '</tbody></table>' +
        renderPagination(pag, 'forum-' + category)
      );
      wirePagination('forum-' + category);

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
        renderBreadcrumb('/forum/' + category + '/' + id) +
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
      renderBreadcrumb('/admin') +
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
      var positions = ['left1', 'left2', 'right1', 'right2'];
      var labels = { left1: 'Left 1', left2: 'Left 2', right1: 'Right 1', right2: 'Right 2' };
      var rows = positions.map(function (pos) {
        var ad = ads[pos] || {};
        var image = ad.image_data || '';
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
          '<div style="width:140px;height:260px;border:1px solid var(--border);background:#080808;overflow:hidden;position:relative;flex:0 0 auto" id="adViewport_' + pos + '">' +
          '<img class="ad-crop-image" id="adCropImg_' + pos + '" src="' + (src ? esc(src) : '') + '" style="' + imgStyle + '">' +
          '</div>' +
          preview +
          '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
          '<input type="file" id="adFile_' + pos + '" accept="image/gif,image/png,image/jpeg,image/webp" style="padding:4px;background:var(--bg-input);border:1px solid var(--border);color:var(--text);font-size:11px">' +
          '<button class="btn btn-grey" data-adclear="' + pos + '" style="padding:3px 8px;font-size:10px">Clear</button>' +
          '<button class="btn btn-grey" data-adapply="' + pos + '" ' + (ready ? '' : 'disabled') + ' style="padding:4px 10px;font-size:10px;opacity:' + (ready ? 1 : 0.5) + '">Apply crop</button>' +
          '<button class="btn" data-adsave="' + pos + '">Save</button>' +
          '</div>' +
          '<input type="hidden" id="adMediaRef_' + pos + '" value="' + esc(image) + '">' +
          '<div class="small" style="margin-top:2px">Drag the image inside the box to crop, then Apply crop.</div>' +
          '</div>'
        );
      }).join('');

      body.innerHTML =
        '<div class="panel-head" style="font-size:11px;font-weight:bold;text-transform:uppercase;padding:7px 12px;background:var(--bg-head);border-bottom:1px solid var(--border);color:var(--text-bright)">Ad Slots</div>' +
        '<div class="panel-body" style="padding:12px">' +
        rows +
        '<p class="small" style="margin-top:8px">Upload an image/GIF per slot, drag to crop inside the frame, then Apply crop and Save. Leave empty to show "buy 1 week / 15 euros".</p>' +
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
      readAsDataUrl(this.files[0]).then(function (dataUrl) {
        placeImage(dataUrl);
        document.getElementById('adMediaRef_' + pos).value = '';
      });
    });

    var clearBtn = document.querySelector('[data-adclear="' + pos + '"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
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

    var btn = document.querySelector('[data-adsave="' + pos + '"]');
    if (btn) {
      btn.addEventListener('click', function () {
        var mediaRef = document.getElementById('adMediaRef_' + pos).value.trim();
        api('/admin/ads', {
          method: 'POST',
          admin: true,
          body: { position: pos, image_data: mediaRef, link_url: '' },
        }).then(function (r) {
          if (r.ok) {
            loadAdminAds();
            renderAds();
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
            '<td class="cat-name"><span class="role-tag role-' + p.category + '">[' + esc(catLabel) + ']</span></td>' +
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

  // ------------------------------------------------------------ global live chat

  var chatState = {
    enabled: false,
    lastId: 0,
    blockStart: 0,
    polling: null,
    user: null,
  };

  function toggleChat() {
    var chat = document.getElementById('global-chat');
    if (!chat) return;
    if (chatState.enabled) {
      chat.style.display = 'none';
      chatState.enabled = false;
      if (chatState.polling) {
        clearInterval(chatState.polling);
        chatState.polling = null;
      }
    } else {
      chat.style.display = 'flex';
      chatState.enabled = true;
      chatState.user = state.user;
      chatState.lastId = 0;
      var body = document.getElementById('chatBody');
      if (body) body.innerHTML = '';
      var empty = document.getElementById('chatEmpty');
      if (empty) empty.style.display = 'block';
      loadChatMessages();
      startChatPolling();
    }
  }

  function startChatPolling() {
    if (chatState.polling) return;
    chatState.polling = setInterval(loadChatMessages, 3000);
  }

  function stopChatPolling() {
    if (chatState.polling) {
      clearInterval(chatState.polling);
      chatState.polling = null;
    }
  }

  function loadChatMessages() {
    api('/chat/messages').then(function (data) {
      if (!data || !data.ok) return;
      var messages = data.messages || [];
      var body = document.getElementById('chatBody');
      var empty = document.getElementById('chatEmpty');
      if (!body) return;

      // When the 2-hour block changes, clear the chat (auto-wipe).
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
          chatState.lastId = Math.max.apply(null, newMsgs.map(function (m) { return m.id; }));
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

  function renderChatMessage(m) {
    var roleClass = 'msg-' + (m.role || 'member');
    var userLabel = esc(m.username || 'Anonymous');
    var roleBadgeHtml = '';
    if (m.role && m.role !== 'member') {
      var labels = { officer: 'Officer', fedded: 'Fedded', swatted: 'Swatted', admin: 'Admin' };
      roleBadgeHtml = ' <span style="font-size:9px;opacity:.7;margin-left:6px">[' + esc(labels[m.role] || m.role) + ']</span>';
    }
    var time = fmtDate(m.timestamp);
    return (
      '<div class="chat-msg ' + roleClass + '">' +
      '<div class="msg-user">' + esc(userLabel) + roleBadgeHtml + '</div>' +
      '<div class="msg-text">' + esc(m.message) + '</div>' +
      '<div class="msg-time">' + esc(time) + '</div>' +
      '</div>'
    );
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
        if (r.ok && r.message) {
          var body = document.getElementById('chatBody');
          var empty = document.getElementById('chatEmpty');
          if (empty) empty.style.display = 'none';
          if (body) {
            body.insertAdjacentHTML('beforeend', renderChatMessage(r.message));
            body.scrollTop = body.scrollHeight;
            chatState.lastId = Math.max(chatState.lastId, r.message.id);
          }
        } else {
          alert(r && r.error ? r.error : 'Send failed');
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

  // Add a small chat toggle button to the top nav area
  function addChatToggle() {
    var nav = document.querySelector('.top-nav');
    if (!nav) return;
    var existing = document.getElementById('chatToggleBtn');
    if (existing) return;
    var btn = document.createElement('a');
    btn.id = 'chatToggleBtn';
    btn.href = '#';
    btn.className = 'navlink';
    btn.style.marginLeft = '8px';
    btn.textContent = 'Chat';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      toggleChat();
    });
    nav.appendChild(btn);
  }

  // ------------------------------------------------------------ boot

  function boot() {
    renderAccount();
    renderAds();
    addChatToggle();
    initChatSend();
    api('/session').then(function (r) {
      state.user = r && r.ok ? r.user : null;
      renderAccount();
      route();
    });
  }

  boot();
})();
