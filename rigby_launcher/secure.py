"""At-rest protection for launcher secrets.

The itch.io token is encrypted with authenticated encryption before it is
written to settings.json. The key lives in a separate 0600 file (and is
mirrored to the OS keyring when one is available), never next to the data it
protects. Base64 here is only used to store binary ciphertext in JSON; it is
not the encryption itself.

Among Us reads the token from a plaintext ``itch`` file in its AppData folder,
so that one copy must stay readable by the game. The launcher writes it with
0600 permissions. Everything the launcher itself persists is encrypted.
"""

import base64
import copy
import hashlib
import hmac
import os
import secrets

DATA_DIR = os.path.join(os.path.expanduser("~"), ".local", "share", "rigby-launcher", "data")
KEY_FILE = os.path.join(DATA_DIR, ".token.key")
KEYRING_SERVICE = "rigby-launcher"
KEYRING_USER = "token-key-v1"
PREFIX = "enc:v1:"
AAD = b"rigby-launcher/account-token/v1"

_key_cache = None


def _b64e(raw):
    return base64.urlsafe_b64encode(raw).decode("ascii")


def _b64d(text):
    return base64.urlsafe_b64decode(text.encode("ascii"))


def _keyring_get():
    try:
        import keyring
        value = keyring.get_password(KEYRING_SERVICE, KEYRING_USER)
        if value:
            key = _b64d(value)
            if len(key) == 32:
                return key
    except Exception:
        pass
    return None


def _keyring_set(key):
    try:
        import keyring
        keyring.set_password(KEYRING_SERVICE, KEYRING_USER, _b64e(key))
    except Exception:
        pass


def _read_key_file():
    try:
        with open(KEY_FILE) as f:
            key = _b64d(f.read().strip())
        if len(key) == 32:
            return key
    except Exception:
        pass
    return None


def _write_key_file(key):
    try:
        os.makedirs(os.path.dirname(KEY_FILE), exist_ok=True)
        fd = os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            os.write(fd, _b64e(key).encode("ascii"))
        finally:
            os.close(fd)
        try:
            os.chmod(KEY_FILE, 0o600)
        except Exception:
            pass
    except Exception:
        pass


def get_key():
    """Return the master key, creating it on first run."""
    global _key_cache
    if _key_cache:
        return _key_cache
    key = _read_key_file()
    if not key:
        key = _keyring_get()
        if key:
            _write_key_file(key)
    if not key:
        key = secrets.token_bytes(32)
        _write_key_file(key)
        _keyring_set(key)
    _key_cache = key
    return key


def candidate_keys():
    keys = [get_key()]
    extra = _keyring_get()
    if extra and extra not in keys:
        keys.append(extra)
    return keys


def _aes_available():
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        return AESGCM
    except Exception:
        return None


def _fallback_crypt(key, nonce, data, aad, decrypting=False):
    """Encrypt-then-MAC CTR using only the stdlib (no extra dependency).

    Used when ``cryptography`` is unavailable, e.g. inside a minimal AppImage.
    Still authenticated encryption; not base64.
    """
    enc_key = hashlib.sha256(b"rigby-stream-v1" + key).digest()
    mac_key = hashlib.sha256(b"rigby-mac-v1" + key).digest()
    prefix = aad + nonce
    if not decrypting:
        stream = b""
        counter = 0
        while len(stream) < len(data):
            stream += hmac.new(enc_key, prefix + counter.to_bytes(4, "big"), hashlib.sha256).digest()
            counter += 1
        out = bytes(a ^ b for a, b in zip(data, stream))
        tag = hmac.new(mac_key, prefix + out, hashlib.sha256).digest()[:16]
        return out + tag
    out, tag = data[:-16], data[-16:]
    expected = hmac.new(mac_key, prefix + out, hashlib.sha256).digest()[:16]
    if not hmac.compare_digest(tag, expected):
        raise ValueError("bad tag")
    stream = b""
    counter = 0
    while len(stream) < len(out):
        stream += hmac.new(enc_key, prefix + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        counter += 1
    return bytes(a ^ b for a, b in zip(out, stream))


def is_encrypted(value):
    return isinstance(value, str) and value.startswith(PREFIX)


def encrypt(value):
    """Encrypt a secret for storage. Returns a marked, authenticated blob."""
    if not value or is_encrypted(value):
        return value
    raw = value.encode("utf-8") if isinstance(value, str) else bytes(value)
    key = get_key()
    AESGCM = _aes_available()
    if AESGCM:
        nonce = secrets.token_bytes(12)
        blob = AESGCM(key).encrypt(nonce, raw, AAD)
        scheme = "a"
    else:
        nonce = secrets.token_bytes(16)
        blob = _fallback_crypt(key, nonce, raw, AAD)
        scheme = "h"
    return PREFIX + scheme + ":" + _b64e(nonce + blob)


def decrypt(value):
    """Decrypt a stored secret. Legacy plaintext values pass through."""
    if not is_encrypted(value):
        return value or ""
    try:
        scheme, blob = value[len(PREFIX):].split(":", 1)
        raw = _b64d(blob)
    except Exception:
        return ""
    AESGCM = _aes_available()
    for key in candidate_keys():
        try:
            if scheme == "a" and AESGCM:
                nonce, data = raw[:12], raw[12:]
                plain = AESGCM(key).decrypt(nonce, data, AAD)
            elif scheme == "h":
                nonce, data = raw[:16], raw[16:]
                plain = _fallback_crypt(key, nonce, data, AAD, decrypting=True)
            else:
                continue
            return plain.decode("utf-8")
        except Exception:
            continue
    return ""


def account_id():
    return secrets.token_hex(12)


def _protect_epic(data, encrypt_it):
    epic = data.get("epic")
    if not isinstance(epic, dict):
        return
    token = epic.get("token", "")
    if not token:
        return
    if encrypt_it and not is_encrypted(token):
        epic["token"] = encrypt(token)
    elif not encrypt_it and is_encrypted(token):
        epic["token"] = decrypt(token)


def for_disk(settings):
    """Copy of settings safe to write: tokens encrypted, every account has an id."""
    data = copy.deepcopy(settings)
    for acc in data.get("accounts", []):
        token = acc.get("token", "")
        if token and not is_encrypted(token):
            acc["token"] = encrypt(token)
        if not acc.get("id"):
            acc["id"] = account_id()
    _protect_epic(data, True)
    return data


def from_disk(data):
    """Copy of loaded settings with tokens decrypted into memory."""
    result = copy.deepcopy(data)
    for acc in result.get("accounts", []):
        token = acc.get("token", "")
        if token:
            acc["token"] = decrypt(token)
        if not acc.get("id"):
            acc["id"] = account_id()
    _protect_epic(result, False)
    return result


def public_settings(settings):
    """Copy of settings for the local API: no secrets exposed to the page."""
    data = copy.deepcopy(settings)
    for acc in data.get("accounts", []):
        acc["token"] = ""
    _protect_epic(data, False)
    if isinstance(data.get("epic"), dict):
        data["epic"]["token"] = ""
    return data


def public_fixer(status):
    data = dict(status)
    data.pop("token", None)
    return data


def public_accounts(accounts):
    out = []
    for acc in accounts:
        row = dict(acc)
        row.pop("token", None)
        out.append(row)
    return out


def write_token_file(path, token):
    """Among Us needs a plaintext itch file; keep it 0600."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, token.encode("utf-8"))
    finally:
        os.close(fd)
    try:
        os.chmod(path, 0o600)
    except Exception:
        pass


def harden_token_file(path):
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def remove_token_file(path):
    try:
        os.remove(path)
    except OSError:
        pass
