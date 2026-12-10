/* ============================================================
   Fedwiki Forum - ChaCha20-Poly1305 encryption (RFC 7539)
   Pure JS implementation. Used for client-side encryption of
   paste content before it is sent to the API. The server never
   sees the encryption key, so it cannot read encrypted pastes.
   ============================================================ */

/* ------- helpers ------- */

function rotl(x, n) { return (x << n | x >>> (32 - n)) >>> 0; }

function load32(b, i) {
  return (b[i] |
    b[i + 1] << 8 |
    b[i + 2] << 16 |
    b[i + 3] << 24) >>> 0;
}

function store32(out, i, v) {
  out[i] = v & 0xff;
  out[i + 1] = (v >>> 8) & 0xff;
  out[i + 2] = (v >>> 16) & 0xff;
  out[i + 3] = (v >>> 24) & 0xff;
}

function uint8ToUint32(data) {
  const out = new Uint32Array(data.length / 4);
  for (let i = 0; i < data.length; i += 4) {
    out[i / 4] = load32(data, i);
  }
  return out;
}

function strToBytes(str) {
  const b = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i);
  return b;
}

/* ------- ChaCha20 block ------- */

function quarterRound(y, a, b, c, d) {
  y[a] = (y[a] + y[b]) >>> 0; y[d] = rotl(y[d] ^ y[a], 16);
  y[c] = (y[c] + y[d]) >>> 0; y[b] = rotl(y[b] ^ y[c], 12);
  y[a] = (y[a] + y[b]) >>> 0; y[d] = rotl(y[d] ^ y[a], 8);
  y[c] = (y[c] + y[d]) >>> 0; y[b] = rotl(y[b] ^ y[c], 7);
  return y;
}

function chacha20Block(key32, counter, nonce32) {
  const y = new Uint32Array(16);
  y[0] = 0x61707865; y[1] = 0x3320646e; y[2] = 0x79622d32; y[3] = 0x6b206574;
  y.set(key32, 4);
  y[12] = counter;
  y[13] = nonce32[0]; y[14] = nonce32[1]; y[15] = nonce32[2];

  const z = new Uint32Array(y);

  for (let r = 0; r < 10; r++) {
    quarterRound(y, 0, 4, 8, 12);
    quarterRound(y, 1, 5, 9, 13);
    quarterRound(y, 2, 6, 10, 14);
    quarterRound(y, 3, 7, 11, 15);
    quarterRound(y, 0, 5, 10, 15);
    quarterRound(y, 1, 6, 11, 12);
    quarterRound(y, 2, 7, 8, 13);
    quarterRound(y, 3, 4, 9, 14);
  }

  const out = new Uint8Array(64);
  for (let i = 0; i < 16; i++) {
    const v = (y[i] + z[i]) >>> 0;
    store32(out, i * 4, v);
  }
  return out;
}

/* ------- Poly1305 ------- */

function poly1305Key(key32) {
  // Poly1305 one-time key = first ChaCha20 block (counter=0, nonce=0)
  const block = chacha20Block(key32, 0, new Uint32Array(3));
  const r = new Uint32Array(5);
  r[0] = load32(block, 0) & 0x0ffffffc;
  r[1] = (load32(block, 4) & 0x0ffffffc) | ((load32(block, 0) >>> 24) << 2);
  r[2] = (load32(block, 8) & 0x0ffffffc) | ((load32(block, 4) >>> 24) << 2);
  r[3] = (load32(block, 12) & 0x0ffffffc) | ((load32(block, 8) >>> 24) << 2);
  r[4] = (load32(block, 12) >>> 24) & 0x03ffffff;
  const s = new Uint8Array(16);
  s.set(block.slice(16, 32));
  return { r, s };
}

function poly1305Mac(msg, key) {
  const p = BigInt('0x3ffffffffffff'); // 2^130 - 5

  // r as a single big integer: r0 + r1*2^26 + r2*2^52 + r3*2^78 + r4*2^104
  const r =
    BigInt(key.r[0]) +
    BigInt(key.r[1]) * BigInt(1 << 26) +
    BigInt(key.r[2]) * BigInt(1 << 52) +
    BigInt(key.r[3]) * BigInt(1 << 78) +
    BigInt(key.r[4]) * BigInt(1 << 104);

  // s as a single big integer: little-endian 128-bit
  const s =
    BigInt(key.s[0]) +
    BigInt(key.s[1]) * BigInt(1 << 8) +
    BigInt(key.s[2]) * BigInt(1 << 16) +
    BigInt(key.s[3]) * BigInt(1 << 24) +
    BigInt(key.s[4]) * BigInt(1 << 32) +
    BigInt(key.s[5]) * BigInt(1 << 40) +
    BigInt(key.s[6]) * BigInt(1 << 48) +
    BigInt(key.s[7]) * BigInt(1 << 56) +
    BigInt(key.s[8]) * BigInt(1 << 64) +
    BigInt(key.s[9]) * BigInt(1 << 72) +
    BigInt(key.s[10]) * BigInt(1 << 80) +
    BigInt(key.s[11]) * BigInt(1 << 88) +
    BigInt(key.s[12]) * BigInt(1 << 96) +
    BigInt(key.s[13]) * BigInt(1 << 104) +
    BigInt(key.s[14]) * BigInt(1 << 112) +
    BigInt(key.s[15]) * BigInt(1 << 120);

  let acc = BigInt(0);
  let i = 0;
  while (i < msg.length) {
    const blockLen = Math.min(16, msg.length - i);
    // Interpret 16 bytes as little-endian integer (block[0] = least significant)
    let n = BigInt(0);
    for (let j = blockLen - 1; j >= 0; j--) {
      n = (n << BigInt(8)) + BigInt(msg[i + j]);
    }
    // Add the 0x01 padding bit at position blockLen*8 (if block is incomplete)
    if (blockLen < 16) {
      n = n + (BigInt(1) << BigInt(blockLen * 8));
    }
    acc = (acc + n) % p;
    acc = (acc * r) % p;
    i += blockLen;
  }

  const tag = (acc + s) % p;
  const out = new Uint8Array(16);
  for (let j = 0; j < 16; j++) {
    out[j] = Number(tag % BigInt(256));
    tag = tag / BigInt(256);
  }
  return out;
}

/* ------- ChaCha20-Poly1305 AEAD ------- */

function chacha20Poly1305Encrypt(keyBytes, nonceBytes, plaintext, aad) {
  const key32 = uint8ToUint32(keyBytes);
  const nonce32 = uint8ToUint32(nonceBytes.slice(0, 12));
  const polyKey = poly1305Key(key32);

  const aadLen = aad ? aad.length : 0;
  const padAad = (16 - (aadLen % 16)) % 16;
  const padCt = (16 - (plaintext.length % 16)) % 16;

  const aadBuf = new Uint8Array(aadLen + padAad);
  if (aad) aadBuf.set(aad);

  const lenBuf = new Uint8Array(16);
  store32(lenBuf, 0, aadLen);
  store32(lenBuf, 8, plaintext.length);

  const macInput = new Uint8Array(aadBuf.length + plaintext.length + padCt + 16);
  macInput.set(aadBuf);
  macInput.set(plaintext, aadBuf.length);
  macInput.set(lenBuf, aadBuf.length + plaintext.length + padCt);

  const mac = poly1305Mac(macInput, polyKey);

  const ciphertext = new Uint8Array(plaintext.length);
  let offset = 0;
  let counter = 1;
  while (offset < plaintext.length) {
    const block = chacha20Block(key32, counter, nonce32);
    const chunkLen = Math.min(64, plaintext.length - offset);
    for (let j = 0; j < chunkLen; j++) {
      ciphertext[offset + j] = plaintext[offset + j] ^ block[j];
    }
    offset += chunkLen;
    counter++;
  }

  const stream0 = chacha20Block(key32, 0, nonce32);
  const tag = new Uint8Array(16);
  for (let j = 0; j < 16; j++) tag[j] = mac[j] ^ stream0[j];

  return { ciphertext, tag, nonce: new Uint8Array(nonceBytes) };
}

function chacha20Poly1305Decrypt(keyBytes, nonceBytes, ciphertext, tag, aad) {
  const key32 = uint8ToUint32(keyBytes);
  const nonce32 = uint8ToUint32(nonceBytes.slice(0, 12));
  const polyKey = poly1305Key(key32);

  const aadLen = aad ? aad.length : 0;
  const padAad = (16 - (aadLen % 16)) % 16;
  const padCt = (16 - (ciphertext.length % 16)) % 16;

  const aadBuf = new Uint8Array(aadLen + padAad);
  if (aad) aadBuf.set(aad);

  const lenBuf = new Uint8Array(16);
  store32(lenBuf, 0, aadLen);
  store32(lenBuf, 8, ciphertext.length);

  const macInput = new Uint8Array(aadBuf.length + ciphertext.length + padCt + 16);
  macInput.set(aadBuf);
  macInput.set(ciphertext, aadBuf.length);
  macInput.set(lenBuf, aadBuf.length + ciphertext.length + padCt);

  const computedMac = poly1305Mac(macInput, polyKey);
  const stream0 = chacha20Block(key32, 0, nonce32);
  const expectedTag = new Uint8Array(16);
  for (let j = 0; j < 16; j++) expectedTag[j] = computedMac[j] ^ stream0[j];

  let diff = 0;
  for (let j = 0; j < 16; j++) diff |= tag[j] ^ expectedTag[j];
  if (diff !== 0) return null;

  const plaintext = new Uint8Array(ciphertext.length);
  let offset = 0;
  let counter = 1;
  while (offset < ciphertext.length) {
    const block = chacha20Block(key32, counter, nonce32);
    const chunkLen = Math.min(64, ciphertext.length - offset);
    for (let j = 0; j < chunkLen; j++) {
      plaintext[offset + j] = ciphertext[offset + j] ^ block[j];
    }
    offset += chunkLen;
    counter++;
  }
  return plaintext;
}

/* ------- key derivation (password -> 32-byte key via PBKDF2-SHA256) ------- */

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']
  );
  const derived = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false, ['encrypt', 'decrypt']
  );
  const raw = await crypto.subtle.exportKey('raw', derived);
  return new Uint8Array(raw);
}

/* ------- public API ------- */

const FedCrypto = {
  // Encrypt a UTF-8 string with a 32-byte key and 12-byte nonce.
  // Returns base64 of: nonce(12) + ciphertext + tag(16)
  encryptString(keyBytes, nonceBytes, text) {
    const pt = strToBytes(text);
    const res = chacha20Poly1305Encrypt(keyBytes, nonceBytes, pt, new Uint8Array(0));
    const combined = new Uint8Array(12 + res.ciphertext.length + 16);
    combined.set(res.nonce);
    combined.set(res.ciphertext, 12);
    combined.set(res.tag, 12 + res.ciphertext.length);
    let b64 = '';
    for (let i = 0; i < combined.length; i++) b64 += String.fromCharCode(combined[i]);
    return btoa(b64);
  },

  // Decrypt a base64 string produced by encryptString.
  // Returns null if authentication fails.
  decryptString(keyBytes, dataB64) {
    const raw = atob(dataB64);
    const combined = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) combined[i] = raw.charCodeAt(i);
    if (combined.length < 12 + 16) return null;
    const nonce = combined.slice(0, 12);
    const tag = combined.slice(combined.length - 16);
    const ciphertext = combined.slice(12, combined.length - 16);
    const res = chacha20Poly1305Decrypt(keyBytes, nonce, ciphertext, tag, new Uint8Array(0));
    if (!res) return null;
    return new TextDecoder().decode(res);
  },

  deriveKey,
};

if (typeof window !== 'undefined') window.FedCrypto = FedCrypto;
