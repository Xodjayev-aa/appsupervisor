"""Symmetric encryption for Vault secrets at rest (stdlib only, no new dependencies).

The key is derived from APP_ACCESS_TOKEN (HMAC-SHA256), so ciphertext in Supabase
is useless without the Vercel env var. Construction: random nonce, XOR with an
HMAC-SHA256 counter keystream, plus an encrypt-then-MAC tag over nonce+ciphertext.
Stored format: enc$v1$<nonce_b64>$<ct_b64>$<tag_hex>

Backward compatibility: values without the enc$v1$ prefix are legacy plaintext and
decrypt_value() returns them unchanged. If APP_ACCESS_TOKEN is unset, encryption is
a no-op passthrough (dev only — production always sets it; auth would 503 without it).
"""
import base64
import hashlib
import hmac
import os

PREFIX = "enc$v1$"


def _key() -> bytes:
    raw = os.environ.get("APP_ACCESS_TOKEN", "")
    if not raw:
        return b""
    return hmac.new(raw.encode(), b"appsupervisor-vault-enc-key", hashlib.sha256).digest()


def is_encrypted(value: str | None) -> bool:
    return bool(value) and value.startswith(PREFIX)


def _keystream(key: bytes, nonce: bytes, length: int) -> bytes:
    out = b""
    i = 0
    while len(out) < length:
        out += hmac.new(key, b"stream:" + nonce + i.to_bytes(4, "big"), hashlib.sha256).digest()
        i += 1
    return out[:length]


def encrypt_value(plaintext: str) -> str:
    key = _key()
    if not key or not plaintext or is_encrypted(plaintext):
        return plaintext
    data = plaintext.encode()
    nonce = os.urandom(16)
    ct = bytes(b ^ k for b, k in zip(data, _keystream(key, nonce, len(data))))
    tag = hmac.new(key, b"tag:" + nonce + ct, hashlib.sha256).hexdigest()
    return PREFIX + base64.urlsafe_b64encode(nonce).decode() + "$" + base64.urlsafe_b64encode(ct).decode() + "$" + tag


def decrypt_value(value: str) -> str:
    """Decrypt an enc$v1$ value; legacy plaintext passes through. Raises ValueError on tag mismatch."""
    if not is_encrypted(value):
        return value
    key = _key()
    if not key:
        raise ValueError("APP_ACCESS_TOKEN not set; cannot decrypt vault secret")
    try:
        _, _, nonce_b64, ct_b64, tag = value.split("$", 4)
        nonce = base64.urlsafe_b64decode(nonce_b64 + "=" * (-len(nonce_b64) % 4))
        ct = base64.urlsafe_b64decode(ct_b64 + "=" * (-len(ct_b64) % 4))
    except Exception as e:
        raise ValueError("malformed encrypted vault secret") from e
    expected = hmac.new(key, b"tag:" + nonce + ct, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, tag):
        raise ValueError("vault secret failed integrity check (wrong APP_ACCESS_TOKEN?)")
    data = bytes(b ^ k for b, k in zip(ct, _keystream(key, nonce, len(ct))))
    return data.decode()
