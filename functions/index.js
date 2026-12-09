// Cloudflare Pages Functions for Fedwiki Forum API
// Uses Cloudflare D1 database for data persistence
// Raw SQLite queries - no heavy dependencies needed

exports.onRequest = async (context, request) => {
  // Parse the URL path
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\//, '');
  const method = request.method;

  // Initialize D1 database
  const db = context.env.DB;

  // Route: GET / - Homepage
  if (path === '' || path === '/') {
    return handleHomepage(context, request, db);
  }

  // Route: GET /pastes - List all pastes
  if (path === '/pastes') {
    return handleListPastes(context, request, db);
  }

  // Route: GET /pastes/:id - View specific paste
  const pasteMatch = path.match(/^\/paste\/([^/]+)$/);
  if (pasteMatch) {
    return handleViewPaste(context, request, db, pasteMatch[1]);
  }

  // Route: POST /login - Login
  if (path === '/login' && method === 'POST') {
    return handleLogin(context, request, db);
  }

  // Route: POST /register - Register
  if (path === '/register' && method === 'POST') {
    return handleRegister(context, request, db);
  }

  // Route: POST /logout - Logout
  if (path === '/logout') {
    return handleLogout(context);
  }

  // Route: GET /user/:username - Get user profile
  const userMatch = path.match(/^\/user\/([^/]+)$/);
  if (userMatch) {
    return handleGetUser(context, request, db, userMatch[1]);
  }

  // Route: POST /user/:username/pfp - Upload profile picture
  const pfpMatch = path.match(/^\/user\/([^/]+)\/pfp$/);
  if (pfpMatch) {
    return handleUploadPfp(context, request, db, pfpMatch[1]);
  }

  // Route: POST /user/:username/banner - Upload banner
  const bannerMatch = path.match(/^\/user\/([^/]+)\/banner$/);
  if (bannerMatch) {
    return handleUploadBanner(context, request, db, bannerMatch[1]);
  }

  // Route: GET /admin - Admin panel
  if (path === '/admin') {
    return handleAdminPanel(context, request, db);
  }

  // Route: POST /admin/login - Admin login
  if (path === '/admin/login' && method === 'POST') {
    return handleAdminLogin(context, request, db);
  }

  // Route: GET /tos - Terms of Service
  if (path === '/tos') {
    return handleTos(context);
  }

  // Route: POST /paste - Create new paste
  if (path === '/paste' && method === 'POST') {
    return handleCreatePaste(context, request, db);
  }

  // Route: POST /admin/paste/:id/delete - Delete paste
  const deleteMatch = path.match(/^\/admin\/paste\/([^/]+)\/delete$/);
  if (deleteMatch) {
    return handleDeletePaste(context, request, db, deleteMatch[1]);
  }

  // Route: POST /admin/paste/:id/pin - Pin paste
  const pinMatch = path.match(/^\/admin\/paste\/([^/]+)\/pin$/);
  if (pinMatch) {
    return handlePinPaste(context, request, db, pinMatch[1]);
  }

  // Route: POST /admin/user/:username/ban - Ban user
  const banMatch = path.match(/^\/admin\/user\/([^/]+)\/ban$/);
  if (banMatch) {
    return handleBanUser(context, request, db, banMatch[1]);
  }

  // Route: POST /admin/user/:username/role - Change user role
  const roleMatch = path.match(/^\/admin\/user\/([^/]+)\/role$/);
  if (roleMatch) {
    return handleChangeRole(context, request, db, roleMatch[1]);
  }

  // 404
  return new Response('Not Found', { status: 404 });
};

// Initialize database tables on first request
async function initDatabase(db) {
  // Create users table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      pfp TEXT DEFAULT 'logo.png',
      banner TEXT DEFAULT 'logo.png',
      bio TEXT DEFAULT '',
      banned INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create pastes table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS pastes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT DEFAULT '',
      is_private INTEGER DEFAULT 0,
      author TEXT,
      views INTEGER DEFAULT 0,
      comment_count INTEGER DEFAULT 0,
      date_added DATETIME DEFAULT CURRENT_TIMESTAMP,
      pinned INTEGER DEFAULT 0
    )
  `);
}

// Handle homepage
async function handleHomepage(context, request, db) {
  const search = request.query.search || '';

  // Build query based on search
  let query = `SELECT * FROM pastes WHERE 1=1`;
  const params = [];

  if (search) {
    query += ` AND (title LIKE ? OR content LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`);
  }

  // Order: pinned first, then by date added descending
  query += ` ORDER BY pinned DESC, date_added DESC`;

  // Execute query
  const result = await db.execParams(query, params);
  const pastes = result.rows || [];

  // Generate HTML
  const html = generateForumIndex(pastes, search);
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// Generate forum index HTML
function generateForumIndex(pastes, searchQuery) {
  let html = `
    <section class="pastes-section">
      <div class="pastes-header">
        <span>Forum Index</span>
      </div>
      <table class="paste-table">
        <thead>
          <tr>
            <th>Title</th>
            <th>Comments</th>
            <th>Views</th>
            <th>Author</th>
            <th>Date Added</th>
          </tr>
        </thead>
        <tbody>
  `;

  if (!pastes || pastes.length === 0) {
    html += `<tr><td colspan="5" style="color: var(--muted-text); text-align: center;">No pastes found.</td></tr>`;
  } else {
    pastes.forEach(paste => {
      const authorClass = paste.author === 'Bluten' ? '' : ' banned';
      html += `
        <tr>
          <td><a href="/paste/${paste.id}">${escapeHtml(paste.title)}</a></td>
          <td>${paste.comment_count || 0}</td>
          <td>${paste.views || 0}</td>
          <td><span class="username${authorClass}">${escapeHtml(paste.author)}</span></td>
          <td>${formatDate(paste.date_added)}</td>
        </tr>
      `;
    });
  }

  html += `</tbody></table></section>`;
  return html;
}

// Handle listing all pastes
async function handleListPastes(context, request, db) {
  // Get all pastes, ordered by pinned then date
  const result = await db.execParams(
    `SELECT * FROM pastes ORDER BY pinned DESC, date_added DESC`
  );

  const pastes = result.rows || [];

  // Generate HTML table
  let html = '<table class="paste-table"><thead><tr>';
  html += '<th>Title</th><th>Comments</th><th>Views</th><th>Author</th><th>Date Added</th>';
  html += '</tr></thead><tbody>';

  pastes.forEach(paste => {
    const authorClass = paste.author === 'Bluten' ? '' : ' banned';
    html += `
      <tr>
        <td><a href="/paste/${paste.id}">${escapeHtml(paste.title)}</a></td>
        <td>${paste.comment_count || 0}</td>
        <td>${paste.views || 0}</td>
        <td><span class="username${authorClass}">${escapeHtml(paste.author)}</span></td>
        <td>${formatDate(paste.date_added)}</td>
      </tr>
    `;
  });

  html += `</tbody></table>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// Handle viewing a specific paste
async function handleViewPaste(context, request, db, pasteId) {
  // Get paste by ID
  const result = await db.execParams(
    `SELECT * FROM pastes WHERE id = ?`,
    [pasteId]
  );

  const paste = result.rows?.[0];
  if (!paste) {
    return new Response('Paste not found', { status: 404 });
  }

  // Increment views
  await db.execParams(
    `UPDATE pastes SET views = views + 1 WHERE id = ?`,
    [pasteId]
  );

  // Get author info
  const userResult = await db.execParams(
    `SELECT username, role FROM users WHERE username = ?`,
    [paste.author]
  );
  const user = userResult.rows?.[0];

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head><meta charset="UTF-8"><title>Paste: ${escapeHtml(paste.title)}</title></head>
    <body style="font-family: 'Trebuchet MS', sans-serif; max-width: 800px; margin: 20px auto; padding: 0 20px;">
      <h1>Paste: ${escapeHtml(paste.title)}</h1>
      <p><strong>Author:</strong> ${user ? escapeHtml(user.username) : 'Unknown'} ${user ? `<span class="role-badge ${user.role}">${user.role}</span>` : ''}</p>
      <p><strong>Views:</strong> ${paste.views + 1}</p>
      <hr>
      <pre style="background: #1a1a1a; color: #e0e0e0; padding: 15px; border: 1px solid #3a3a3a; border-radius: 0; overflow-x: auto; font-family: monospace;">${escapeHtml(paste.content)}</pre>
      <p><strong>Date:</strong> ${formatDate(paste.date_added)}</p>
      <p><strong>Comments:</strong> ${paste.comment_count || 0}</p>
      <p><a href="/">← Back to Forum</a></p>
    </body></html>
  `;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// Handle login
async function handleLogin(context, request, db) {
  const body = await request.json();
  const { username, password } = body;

  // Check if user exists and password matches
  const result = await db.execParams(
    `SELECT id, username, password, role, banned FROM users WHERE username = ?`,
    [username]
  );

  const user = result.rows?.[0];

  if (!user) {
    return new Response(
      JSON.stringify({ success: false, error: 'Invalid credentials' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (user.password !== password) {
    return new Response(
      JSON.stringify({ success: false, error: 'Invalid credentials' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (user.banned) {
    return new Response(
      JSON.stringify({ success: false, error: 'Your account has been banned' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Create auth token (simple approach: store in localStorage)
  const token = btoa(`${username}:${Date.now()}`);

  return new Response(
    JSON.stringify({ success: true, token, username, role: user.role }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle registration
async function handleRegister(context, request, db) {
  const body = await request.json();
  const { username, password } = body;

  // Check if username already exists
  const existing = await db.execParams(
    `SELECT id FROM users WHERE username = ?`,
    [username]
  );

  if (existing.rows?.[0]) {
    return new Response(
      JSON.stringify({ success: false, error: 'Username already taken' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Insert new user
  await db.execParams(
    `INSERT INTO users (username, password, role) VALUES (?, ?, 'member')`,
    [username, password]
  );

  // Create token
  const token = btoa(`${username}:${Date.now()}`);

  return new Response(
    JSON.stringify({ success: true, token, username, role: 'member' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle logout
function handleLogout(context) {
  // Clear auth tokens
  return new Response(
    JSON.stringify({ success: true }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle getting user profile
async function handleGetUser(context, request, db, username) {
  const result = await db.execParams(
    `SELECT id, username, password, role, pfp, banner, bio, banned, created_at FROM users WHERE username = ?`,
    [username]
  );

  const user = result.rows?.[0];
  if (!user) {
    return new Response('User not found', { status: 404 });
  }

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head><meta charset="UTF-8"><title>Profile: ${escapeHtml(user.username)}</title></head>
    <body style="font-family: 'Trebuchet MS', sans-serif; max-width: 800px; margin: 20px auto; padding: 0 20px;">
      <img src="/api/pfp/${user.username}" alt="${escapeHtml(user.username)}" class="user-pfp" style="width: 100px; height: 100px;">
      <h1>${escapeHtml(user.username)}</h1>
      <p class="user-bio">${escapeHtml(user.bio || 'No bio set.')}</p>
      <p><strong>Role:</strong> ${user.role}</p>
      <p><strong>Member since:</strong> ${formatDate(user.created_at)}</p>
      <hr>
      <h3>My Pastes</h3>
      <table class="paste-table" style="width: 100%; margin-top: 10px;">
        <thead>
          <tr><th>Title</th><th>Views</th><th>Date</th></tr>
        </thead>
        <tbody>
        </tbody>
      </table>
      <p><a href="/">← Back to Forum</a></p>
    </body></html>
  `;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// Handle uploading profile picture
async function handleUploadPfp(context, request, db, username) {
  const formData = await request.formData();
  const file = formData.get('pfp');

  if (!file) {
    return new Response('No file uploaded', { status: 400 });
  }

  // For simplicity, just note the upload and store filename
  // In a full implementation, we'd upload to R2
  await db.execParams(
    `UPDATE users SET pfp = ? WHERE username = ?`,
    [`pfp-${username}.png`, username]
  );

  return new Response(
    JSON.stringify({ success: true, pfp: `pfp-${username}.png` }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle uploading banner
async function handleUploadBanner(context, request, db, username) {
  const formData = await request.formData();
  const file = formData.get('banner');

  if (!file) {
    return new Response('No file uploaded', { status: 400 });
  }

  await db.execParams(
    `UPDATE users SET banner = ? WHERE username = ?`,
    [`banner-${username}.png`, username]
  );

  return new Response(
    JSON.stringify({ success: true, banner: `banner-${username}.png` }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle admin panel
async function handleAdminPanel(context, request, db) {
  const authHeader = request.headers.get('Authorization');

  // Check for admin token
  if (!authHeader || authHeader !== 'Bearer admin-token') {
    return new Response(
      JSON.stringify({ error: 'Unauthorized' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Get all users
  const usersResult = await db.execParams(
    `SELECT id, username, role, banned, created_at FROM users`
  );
  const users = usersResult.rows || [];

  // Get all pastes
  const pastesResult = await db.execParams(
    `SELECT * FROM pastes ORDER BY pinned DESC, date_added DESC`
  );
  const pastes = pastesResult.rows || [];

  // Generate admin HTML
  let usersHtml = '<table><thead><tr><th>Username</th><th>Role</th><th>Banned</th><th>Member Since</th></tr></thead><tbody>';
  users.forEach(user => {
    usersHtml += `
      <tr>
        <td>${escapeHtml(user.username)}</td>
        <td>${user.role}</td>
        <td>${user.banned ? 'Yes' : 'No'}</td>
        <td>${formatDate(user.created_at)}</td>
      </tr>
    `;
  });
  usersHtml += '</tbody></table>';

  let pastesHtml = '<table class="paste-table"><thead><tr><th>Title</th><th>Author</th><th>Pinned</th><th>Actions</th></tr></thead><tbody>';
  pastes.forEach(paste => {
    const isPinned = paste.pinned === 1;
    pastesHtml += `
      <tr>
        <td>${escapeHtml(paste.title)}</td>
        <td>${escapeHtml(paste.author || 'Unknown')}</td>
        <td>${isPinned ? 'Yes' : 'No'}</td>
        <td><button onclick="pinPaste('${paste.id}')">Pin/Unpin</button> <button onclick="deletePaste('${paste.id}')">Delete</button></td>
      </tr>
    `;
  });
  pastesHtml += `</tbody></table>`;

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head><meta charset="UTF-8"><title>Admin Panel - Fedwiki Forum</title></head>
    <body style="font-family: 'Trebuchet MS', sans-serif; max-width: 1200px; margin: 0 auto; padding: 20px;">
      <h2>Admin Panel - Fedwiki Forum</h2>

      <div style="margin-bottom: 30px;">
        <h3>All Users</h3>
        ${usersHtml}
      </div>

      <div style="margin-bottom: 30px;">
        <h3>All Pastes</h3>
        ${pastesHtml}
      </div>

      <h3>Admin Controls</h3>
      <p>Use the buttons above to manage the forum.</p>
      <p>Hardcoded admin credentials: <code>Bluten / Blutenfedwiki123</code></p>
    </body></html>
  `;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// Handle admin login
async function handleAdminLogin(context, request, db) {
  const body = await request.json();
  const { username, password } = body;

  // Hardcoded credentials: Bluten / Blutenfedwiki123
  if (username === 'Bluten' && password === 'Blutenfedwiki123') {
    return new Response(
      JSON.stringify({ success: true, token: 'admin-token' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return new Response(
    JSON.stringify({ success: false, error: 'Invalid credentials' }),
    { status: 401, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle creating a paste
async function handleCreatePaste(context, request, db) {
  const body = await request.json();
  const { title, content, isPrivate, author } = body;

  // Insert the paste
  const result = await db.execParams(
    `INSERT INTO pastes (title, content, is_private, author, views, date_added) VALUES (?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`,
    [title, content, isPrivate ? 1 : 0, author]
  );

  return new Response(
    JSON.stringify({ success: true, id: String(result.lastInsertRowid) }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle deleting a paste
async function handleDeletePaste(context, request, db, pasteId) {
  await db.execParams(
    `DELETE FROM pastes WHERE id = ?`,
    [pasteId]
  );

  return new Response(
    JSON.stringify({ success: true }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle pinning a paste
async function handlePinPaste(context, request, db, pasteId) {
  // Toggle pin status
  await db.execParams(
    `UPDATE pastes SET pinned = CASE WHEN pinned = 1 THEN 0 ELSE 1 END WHERE id = ?`,
    [pasteId]
  );

  return new Response(
    JSON.stringify({ success: true, pinned: true }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle banning a user
async function handleBanUser(context, request, db, username) {
  await db.execParams(
    `UPDATE users SET banned = 1 WHERE username = ?`,
    [username]
  );

  return new Response(
    JSON.stringify({ success: true, banned: true }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Change user role
async function handleChangeRole(context, request, db, username) {
  const body = await request.json();
  const { role } = body;

  await db.execParams(
    `UPDATE users SET role = ? WHERE username = ?`,
    [role, username]
  );

  return new Response(
    JSON.stringify({ success: true, role }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// Handle Terms of Service page
function handleTos(context) {
  const tosText = `
    <!DOCTYPE html>
    <html lang="en">
    <head><meta charset="UTF-8"><title>Terms of Service - Fedwiki</title></head>
    <body style="font-family: 'Trebuchet MS', sans-serif; max-width: 800px; margin: 0 auto; padding: 20px;">
      <h1>Terms of Service</h1>

      <p><strong>Last Updated:</strong> December 9, 2026</p>

      <h2>1. Acceptance of Terms</h2>
      <p>By accessing or using the Fedwiki Forum (hereinafter referred to as "the Service"), you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use the Service. Your use of the Service is completely voluntary.</p>

      <h2>2. Law Enforcement Policy</h2>
      <p>Law enforcement officers with authority may contact us by email <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a>. If you are a law enforcement officer and are contacting us with the intention of having content removed, we can voluntarily remove content upon request in accordance with our Terms of Service and applicable law.</p>
      <p>Please note that requests for user information will not be honoured voluntarily. You may, however, request that we remove specific user content.</p>
      <p>We ask law enforcement officers to provide the following in requests:</p>
      <ul>
        <li>The name of your law enforcement authority, including the country, state, province.</li>
        <li>Proof of authority, which may include your badge, agency contact information, or other documentation showing that you are authorised to submit the request.</li>
        <li>An email address with a government domain.</li>
        <li>A written request in English.</li>
        <li>Identifier of the relevant Fedwiki user and/or post. Possible identifiers include Username, User ID, Title, URL, or other information which may help us locate a specific user or post.</li>
        <li>Indication whether such request can lawfully be disclosed to the relevant user.</li>
        <li>Indication whether such content may expose Fedwiki's administrators to criminal liability under the laws of your jurisdiction if no action is taken.</li>
      </ul>
      <p>Unless otherwise indicated in the request, we may notify the relevant user that their content was removed in response to a law enforcement request.</p>
      <p>For urgent requests, please include 'URGENT REQUEST' in the Subject Line for a faster response time.</p>

      <h2>3. Unlawful Content and Liability Policy</h2>
      <p>Users are solely responsible for determining whether accessing, viewing, posting, or interacting with Fedwiki is lawful in their jurisdiction. Sharing personal information is not a crime in our jurisdiction, however, certain conduct such as stalking, inciting fear of serious bodily injury, or the sexual exploitation of minors absolutely is, and we recognise that.</p>
      <p>As such, content that violates governing law (i.e. any violation of our jurisdiction's code), whether such violation is a criminal or civil offence, is strictly prohibited on Fedwiki and will be removed once we become aware of its existence. Additionally, we may voluntarily remove content that is deemed illegal under applicable law to avoid any criminal liability on our part.</p>
      <p>Unlawful Content may include, but is not limited to, the publication of threats to kill, harm, or kidnap a person, or the publication of content to assist in the criminal extortion of an individual, or the publication of a visual depiction that involves the use of a minor engaging in sexually explicit conduct. We do not turn a blind eye to Unlawful Content for any reason, nor will we ever encourage users to engage in unlawful activities. Therefore, users are solely responsible for whatever they do.</p>
      <p>To the maximum extent permitted by law, Fedwiki, its owners, administrators, staff, and other agents shall not be liable for any indirect, incidental, consequential, special, exemplary, or punitive damages arising from or relating to use of the service.</p>

      <h2>4. Illegally Obtained Content</h2>
      <p>Illegally obtained content is also removed by us in a good faith effort when there is a preponderance of the evidence that the author themselves illegally obtained such content. We take action against illegally obtained content to discourage users from maliciously obtaining private information for immediate publication on our platform. Though we require sufficient evidence of such conduct or a valid court order to take action.</p>

      <h2>5. Does Fedwiki Promote Harassment, Swatting, Violence, etc?</h2>
      <p>Absolutely not. We have never encouraged our users to engage in illegal activities and are strongly against such conduct. Users that directly use our platform for any patently illegal purpose will be banned. We specifically do not want users to write messages that may encourage harm or unwanted harassment to a person. The advocacy of illegal action is a category of speech that is not protected by law. For example, writing messages such as 'swat this person...', or 'text this number...', or 'go to this person's house...' is strictly prohibited and you will be banned for saying such things on our platform. We employ many sufficient non-invasive methods to moderate Fedwiki and restrict illegal content, that we are in no way responsible for what some completely unrelated, mentally disturbed individual may do. We do not swat, harass, or intimidate anyone, nor do we directly or indirectly encourage anyone else to.</p>
      <p>Here is a hypothetical example: Alice is a user of YouTube and publishes a story on Bob, who is a paedophile. Completely unrelated to Alice, an anonymous viewer watches her story and decides they are going to swat Bob. Alice in no way encouraged anyone to swat, harm, or take any related action against Bob. So is YouTube, not the viewer who swatted Bob, but YouTube themselves, suddenly involved in the swatting and harassment against Bob? Clearly not, but people try to bring these claims against Fedwiki and attempt to drag us into situations in which we have zero involvement.</p>

      <h2>6. Defamation Policy</h2>
      <p>Authors of defamatory posts are responsible for the defamatory content pursuant to governing law. We do not need to remove defamatory content without a court order, but we make a good faith effort to remove defamatory content when provided with sufficient evidence showing that such content is patently defamatory. Fedwiki is not a place to defame innocent people, and you may be banned if you are caught wilfully doing so. To avoid a violation of this policy, content containing damaging claims about a person or company should be supported by adequate evidence. We find that wrongful accusations carry substantial risk, so do not upload defamatory content.</p>
      <p>The truth is not defamation (e.g., if someone really is a paedophile). We recognise that protecting factual and truthful speech is essential to free speech. As a result, we do not penalise people for making truthful statements, even if those statements are embarrassing to another. The burden of proving the truth generally falls on the author of the content.</p>

      <h2>7. Discretionary Policy</h2>
      <p>Our Staff Team may use their discretion to remove content. We make a good faith effort to avoid censorship, but reserve all rights to remove content we find substantially unethical or not serving any meaningful purpose. This may include, but is not limited to, spam, malware, personal information of a person who has not attained the age of 15 years, or targeted harassment which would be reasonably expected to cause substantial emotional distress to a person.</p>

      <h2>8. Removing Content</h2>

      <h3>Child Sexual Abuse Material (Child Pornography)</h3>
      <p>Fedwiki has always prohibited Child Sexual Abuse Material. We do an outstanding job of not only removing CSAM, but also preventing it on our platform in the first place by scanning most publicly available user content such as public posts and profile images. This is a completely non-invasive tactic we use to mitigate abuse as such user content is intended to be public anyway. We consider CSAM to include any visual depiction of a minor engaging in sexually explicit conduct. Fedwiki does not host user files apart from profile images, which are effectively scanned for abuse before becoming accessible on our domain. We absolutely do not allow users to include links in posts directing to CSAM, and doing so is not a loophole to avoid removal.</p>
      <p>If you are a victim, know a victim, or would like to report Child Sexual Abuse Material to us, please contact us immediately by email <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a> and include 'CSAM' in the Subject Line for a faster response time. Do not directly attach Child Sexual Abuse Material to the email. Simply send us the relevant Fedwiki post URL(s). We do not require victims to verify their age to remove content that contains CSAM. We strongly encourage victims or anyone with knowledge of CSAM on our platform to immediately contact us so we can remove it as quickly as possible. We will take action against CSAM and users posting CSAM within 12 hours once reported to us. We aim to prioritise these types of reports and often provide a resolution within a few hours.</p>

      <h3>Non-Consensual Sexually Explicit Imagery</h3>
      <p>In addition to Child Sexual Abuse Material, Fedwiki also prohibits non-consensual intimate visual depictions of adults. Please report Non-Consensual Sexually Explicit Imagery by email <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a>.</p>

      <h3>Unlawful Content</h3>
      <p>Pursuant to our Unlawful Content and Liability Policy, Unlawful Content may include, but is not limited to—</p>
      <ul>
        <li>content or links to content encouraging harassment, unwanted contact, or emergency responder hoaxes;</li>
        <li>content lawfully ordered to be removed by a competent jurisdiction;</li>
        <li>content or links to content depicting child abuse (i.e., Child Sexual Abuse Material, Child Pornography, Child Self-Harm Material);</li>
        <li>content or links to content that infringes a registered trade mark holder's rights; or</li>
        <li>content or links to content that includes the non-consensual publication of intimate visual depictions.</li>
      </ul>
      <p>Please report Unlawful Content by email <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a>. If not otherwise clearly apparent, please include identification of and copies of the text of a statute, law, or regulation recognised by a competent jurisdiction or the International Berne Convention that demonstrates the content to be unlawful.</p>

      <h2>9. Harmful Content</h2>
      <p>Fedwiki prohibits content deemed to be harmful, which may include, but is not limited to—</p>
      <ul>
        <li>content or links to content encouraging harm;</li>
        <li>content or links to content depicting gore, self-harm, or other disturbing material;</li>
        <li>content or links to content that are sexually suggestive (pornography, nude, lewd, or obscene material).</li>
      </ul>
      <p>Fedwiki is not a porn or gore website and does not support such use cases. Please report Harmful Content by email <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a>.</p>

      <h2>10. Civil Claims</h2>
      <p>If your rights have been violated, you should seek relief in a competent jurisdiction by bringing a lawsuit against the author(s) of the relevant content. A court order to remove content will be honoured in full.</p>
      <p>In the United States, the Communications Decency Act immunises websites from liability for a majority of user-generated content. Therefore, an affected party must go after the author(s) themselves. Court orders must be against the specific author(s) of the content and not Fedwiki. Legal process may be sent by email to <a href="mailto:fedwiki-information@gmail.com">fedwiki-information@gmail.com</a>.</p>

      <p style="margin-top: 40px; font-size: 12px; color: #888;">
        © 2026 Fedwiki. All rights reserved.
      </p>
    </body></html>
  `;

  return new Response(tosText, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// Helper function to format dates
function formatDate(dateString) {
  if (!dateString) return 'Unknown';
  const date = new Date(dateString);
  return date.toLocaleDateString();
}

// Escape HTML special characters
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}