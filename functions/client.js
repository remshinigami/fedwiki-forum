// Client-side JavaScript for the Fedwiki Forum
// All API calls go through Cloudflare Pages Functions

const API_BASE = '/api';

// Check if user is logged in
let currentUser = null;
let userRole = null;
let bannedUsers = new Set();

// Initialize the app
document.addEventListener('DOMContentLoaded', function() {
  // Check for auth token in localStorage
  const token = localStorage.getItem('fedwiki_token');
  const username = localStorage.getItem('fedwiki_username');

  if (token && username) {
    currentUser = username;
    loadUserProfile(username);
    setupUIForUser(username);
  } else {
    showSection('homepage');
  }

  // Search functionality
  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', debounce(searchPastes, 300));
  }

  // Admin login
  const adminLogin = document.querySelector('form[id="adminLogin"]');
  if (adminLogin) {
    adminLogin.addEventListener('submit', handleAdminLogin);
  }
});

// Show a specific section, hide others
function showSection(sectionId) {
  // Hide all sections
  const sections = document.querySelectorAll('#forum-wrapper section');
  sections.forEach(section => section.style.display = 'none');

  // Show the requested section
  const section = document.getElementById(sectionId + '-section');
  if (section) {
    section.style.display = 'block';
  }
}

// Setup UI for logged-in user
function setupUIForUser(username) {
  // Update nav links
  const navLinks = document.querySelectorAll('.nav-links a');
  navLinks.forEach(link => {
    if (link.getAttribute('href') === '/admin' && username !== 'Bluten') {
      link.style.display = 'none';
    }
  });

  // Show user profile
  showSection('user-profile');

  // Load user's pastes
  loadUserPastes(username);
}

// Load user profile data
function loadUserProfile(username) {
  fetch(`${API_BASE}/user/${username}`)
    .then(res => res.json())
    .then(data => {
      if (data.username) {
        document.getElementById('profileUsername').textContent = data.username;
        document.getElementById('profileBio').textContent = data.bio || 'No bio set.';

        // Set profile picture if available
        const pfpImg = document.querySelector('.user-pfp');
        if (data.pfp) {
          pfpImg.src = `/api/pfp/${data.username}`;
          pfpImg.onerror = () => { pfpImg.src = '/logo.png'; };
        } else {
          pfpImg.src = '/logo.png';
        }

        // Check if user is banned
        if (data.banned) {
          document.body.classList.add('banned');
        }

        showSection('user-profile');
      }
    })
    .catch(err => console.error('Error loading profile:', err));
}

// Load user's pastes
function loadUserPastes(username) {
  fetch(`${API_BASE}/user/pastes/${username}`)
    .then(res => res.json())
    .then(data => {
      const tbody = document.getElementById('userPastes');
      if (!data || data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="color: var(--muted-text);">No pastes found.</td></tr>';
        return;
      }

      tbody.innerHTML = data.map(paste => `
        <tr>
          <td><a href="/paste/${paste.id}">${paste.title}</a></td>
          <td>${paste.views || 0}</td>
          <td>${new Date(paste.dateAdded).toLocaleDateString()}</td>
        </tr>
      `).join('');
    })
    .catch(err => console.error('Error loading user pastes:', err));
}

// Search pastes by title or content
function searchPastes() {
  const query = document.getElementById('searchInput').value.trim();
  if (!query) {
    loadPastes([]);
    return;
  }

  fetch(`${API_BASE}/search?query=${encodeURIComponent(query)}`)
    .then(res => res.json())
    .then(data => {
      loadPastes(data.pastes || []);
    })
    .catch(err => console.error('Search error:', err));
}

// Load all pastes for the forum index
function loadPastes(pastes) {
  const tbody = document.querySelector('#pasteTable tbody');
  if (!tbody) return;

  if (!pastes || pastes.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="color: var(--muted-text); text-align: center;">No pastes found.</td></tr>';
    return;
  }

  tbody.innerHTML = pastes.map(paste => `
    <tr>
      <td><a href="/paste/${paste.id}" class="paste-title">${escapeHtml(paste.title)}</a></td>
      <td>${paste.commentCount || 0}</td>
      <td>${paste.views || 0}</td>
      <td><span class="username${paste.author === currentUser && !bannedUsers.has(paste.author) ? '' : ''}">${escapeHtml(paste.author)}</span>${paste.authorRole ? `<span class="role-badge ${paste.authorRole}">${paste.authorRole}</span>` : ''}</td>
      <td>${formatDate(paste.dateAdded)}</td>
    </tr>
  `).join('');
}

// Escape HTML special characters
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Format date to readable format
function formatDate(dateString) {
  if (!dateString) return 'Unknown';
  const date = new Date(dateString);
  return date.toLocaleDateString();
}

// Debounce function
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Hide create paste form
function hideCreatePaste() {
  showSection('homepage');
}

// Admin functions
function handleAdminLogin(e) {
  e.preventDefault();
  const username = document.getElementById('adminUsername').value;
  const password = document.getElementById('adminPassword').value;

  // Hardcoded credentials: Bluten / Blutenfedwiki123
  if (username === 'Bluten' && password === 'Blutenfedwiki123') {
    localStorage.setItem('fedwiki_token', 'admin');
    localStorage.setItem('fedwiki_username', 'Bluten');
    currentUser = 'Bluten';
    showSection('homepage');
    loadAdminCapabilities();
  } else {
    alert('Invalid admin credentials');
  }
}

// Load admin capabilities
function loadAdminCapabilities() {
  // Fetch all users
  fetch(`${API_BASE}/admin/users`)
    .then(res => res.json())
    .then(data => {
      if (data.users) {
        console.log('All users:', data.users);
        // Display users in admin panel - would need admin panel HTML
      }
    })
    .catch(err => console.error('Error loading users:', err));

  // Fetch all pastes
  fetch(`${API_BASE}/admin/pastes`)
    .then(res => res.json())
    .then(data => {
      if (data.pastes) {
        loadPastes(data.pastes);
      }
    })
    .catch(err => console.error('Error loading pastes:', err));
}

// Ban a user (client-side - actual ban handled by server)
function banUser(username) {
  bannedUsers.add(username);
  // Re-render pastes with banned styling
  if (document.getElementById('pasteTable')) {
    loadPastes([]); // Will need to reload
  }
}

// Pin a paste (client-side - actual pinning handled by server)
function pinPaste(pasteId) {
  // Would need to call API to pin
  alert('Pin functionality would be handled by the server');
}

// Change user role
function changeUserRole(username, newRole) {
  fetch(`${API_BASE}/admin/role`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, role: newRole })
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        alert(`Role updated for ${username}`);
        // Refresh the page to see changes
        location.reload();
      } else {
        alert('Error updating role: ' + (data.error || 'Unknown error'));
      }
    })
    .catch(err => console.error('Error changing role:', err));
}

// Upload profile picture
function uploadPfp(file) {
  const formData = new FormData();
  formData.append('pfp', file);
  formData.append('username', currentUser);

  fetch(`${API_BASE}/user/pfp`, {
    method: 'POST',
    body: formData
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        alert('Profile picture updated');
        loadUserProfile(currentUser);
      } else {
        alert('Error: ' + (data.error || 'Unknown error'));
      }
    })
    .catch(err => console.error('Error uploading pfp:', err));
}

// Upload banner
function uploadBanner(file) {
  const formData = new FormData();
  formData.append('banner', file);
  formData.append('username', currentUser);

  fetch(`${API_BASE}/user/banner`, {
    method: 'POST',
    body: formData
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        alert('Banner updated');
        loadUserProfile(currentUser);
      } else {
        alert('Error: ' + (data.error || 'Unknown error'));
      }
    })
    .catch(err => console.error('Error uploading banner:', err));
}

// Create a new paste
function createPaste(e) {
  e.preventDefault();

  const title = document.getElementById('pasteTitle').value;
  const content = document.getElementById('pasteContent').value;
  const isPrivate = document.getElementById('privateCheck').checked;

  fetch(`${API_BASE}/paste`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, content, isPrivate, author: currentUser })
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        alert('Paste created successfully!');
        hideCreatePaste();
        loadPastes([]); // Reload pastes
      } else {
        alert('Error creating paste: ' + (data.error || 'Unknown error'));
      }
    })
    .catch(err => console.error('Error creating paste:', err));
}

// View a specific paste
function viewPaste(pasteId) {
  window.location.href = `/paste/${pasteId}`;
}

// Initialize form handlers
function initForms() {
  // Create paste form
  const pasteForm = document.getElementById('pasteForm');
  if (pasteForm) {
    pasteForm.addEventListener('submit', createPaste);
  }

  // Auth form
  const authForm = document.getElementById('authForm');
  if (authForm) {
    authForm.addEventListener('submit', function(e) {
      e.preventDefault();
      const username = document.getElementById('username').value;
      const password = document.getElementById('password').value;

      // Simple auth - would normally go to server
      // For demo, just store the username
      localStorage.setItem('fedwiki_token', 'token');
      localStorage.setItem('fedwiki_username', username);
      currentUser = username;
      showSection('homepage');
      loadUserProfile(username);
      setupUIForUser(username);
    });
  }
}

initForms();