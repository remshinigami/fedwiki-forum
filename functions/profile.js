// Fedwiki Forum - /profile: sends the signed-in user to their own profile
// (where the edit form lives). Guests go home.
export async function onRequest(context) {
  const { request, env } = context;
  const user = await currentUser(env, request);
  const loc = user ? '/user/' + encodeURIComponent(user.username) : '/';
  return new Response(null, { status: 302, headers: { Location: loc } });
}

async function currentUser(env, request) {
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(/(?:^|;\s*)fw_token=([^;]+)/);
  if (!m) return null;
  const res = await env.DB.prepare('SELECT * FROM users WHERE token = ?')
    .bind(decodeURIComponent(m[1])).first();
  if (!res || res.banned) return null;
  return res;
}
