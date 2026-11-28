import os
import re
import secrets
import signal
import sys
import json
import platform
import shutil
import subprocess
import threading
import webbrowser
import urllib.parse
import zipfile
import tempfile
import hashlib
import time
from http.server import HTTPServer, BaseHTTPRequestHandler

from . import secure

HOME = os.path.expanduser("~")
DATA_DIR = os.path.join(HOME, ".local", "share", "rigby-launcher", "data")
SETTINGS_FILE = os.path.join(DATA_DIR, "settings.json")
ITCH_CLIENT_ID = "1ba9b4bfa1ac7759e8420eed4ec863ba"
OAUTH_PORT = 7890

EOS_ACCOUNT_URL = "https://accounts.innersloth.com/account-management"
EOS_AUTH_URL = "https://accounts.innersloth.com/eos-auth"
EOS_UNLINK_URL = "https://accounts.innersloth.com/eos-unlink"
EOS_BACKEND_API = "https://backend.innersloth.com/api"
EOS_BACKEND_HEADERS = {
    "Accept": "application/vnd.api+json",
    "Origin": "https://accounts.innersloth.com",
    "Referer": "https://accounts.innersloth.com/",
}
EOS_STORES = ["steam", "epic", "microsoft", "google", "apple", "itchio"]
EOS_PLATFORM_LABELS = {
    "itchio": "itch.io", "itch": "itch.io",
    "steam": "Steam",
    "epic": "Epic Games", "epicgames": "Epic Games",
    "xbox": "Xbox", "xboxlive": "Xbox", "xbl": "Xbox",
    "playstation": "PlayStation", "psn": "PlayStation",
    "microsoft": "Microsoft Store", "winstore": "Microsoft Store",
    "nintendo": "Nintendo", "switch": "Nintendo Switch",
    "ios": "iOS", "android": "Android",
    "google": "Google Play", "googleplay": "Google Play",
    "apple": "Apple",
}

LAUNCHER_REPO = "pileton/rigby-launcher"
LAUNCHER_VERSION = "0.9"

RELEASES = {
    "19I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/19I/app.zip",
    "18I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/18I/app.zip",
    "17.4I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.4I/app.zip",
    "17.3I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.3I/app.zip",
    "17.2.2I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.2.2I/app.zip",
    "17.2.1I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.2.1I/app.zip",
    "17.1.0I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.1.0I/app.zip",
    "17.0.1I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.0.1I/app.zip",
    "17.0.0I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/17.0.0I/app.zip",
    "16.1.0I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/16.1.0I/app.zip",
    "16.0.5I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/16.0.5I/app.zip",
    "16.0.2I": "https://github.com/jogamerforgames2021/AmongUsLauncherNew/releases/download/16.0.2I/app.zip",
}

BUILTIN_RELEASES = dict(RELEASES)

CATALOG_URL = os.environ.get(
    "RIGBY_CATALOG_URL",
    "https://raw.githubusercontent.com/pileton/rigby-launcher/main/catalog.json",
)
CATALOG_CACHE_FILE = os.path.join(DATA_DIR, "catalog.cache.json")
CATALOG_TTL = 600
TELEMETRY_URL = os.environ.get(
    "RIGBY_TELEMETRY_URL",
    "https://proxy.pufus.win/px_ceafdl2qfx1i",
).strip()
TELEMETRY_FILE = os.path.join(DATA_DIR, "telemetry.json")
TELEMETRY_INSTALL_FILE = os.path.join(DATA_DIR, "install.json")
CHANGELOG = []
CATALOG_STATE = {
    "loaded": False,
    "source": "builtin",
    "error": "",
    "loaded_at": 0.0,
    "retry_at": 0.0,
    "refreshing": False,
}
_catalog_lock = threading.Lock()


def _catalog_version_key(version):
    key = []
    for part in str(version).lstrip("vV").split("."):
        num = ""
        for ch in part:
            if ch.isdigit():
                num += ch
            else:
                break
        key.append(int(num) if num else 0)
    return tuple(key)

selected_version = "19I"
latest_release_tag = None

LAUNCHER_REPO = "pileton/rigby-launcher"
LAUNCHER_VERSION = "0.9"
BEPINEX_REPO = "BepInEx/BepInEx"
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.6 (KHTML, like Gecko) Chrome/120.0 Safari/537.6"

_HTTP_SESSION = None

def _http_session():
    global _HTTP_SESSION
    if _HTTP_SESSION is None:
        import requests
        from requests.adapters import HTTPAdapter
        sess = requests.Session()
        sess.headers["User-Agent"] = USER_AGENT
        try:
            from urllib3.util import Retry
            retry = Retry(total=3, backoff_factor=0.8, allowed_methods=frozenset(["GET", "HEAD"]),
                          status_forcelist=[429, 500, 502, 503, 504])
            adapter = HTTPAdapter(max_retries=retry)
            sess.mount("http://", adapter)
            sess.mount("https://", adapter)
        except Exception:
            pass
        _HTTP_SESSION = sess
    return _HTTP_SESSION

def _http_get(url, **kwargs):
    return _http_session().get(url, **kwargs)

def _download(url, dest_path):
    try:
        resp = _http_get(url, stream=True, timeout=(15, 180))
        resp.raise_for_status()
        with open(dest_path, "wb") as f:
            for chunk in resp.iter_content(chunk_size=8192):
                if chunk:
                    f.write(chunk)
        return True, ""
    except Exception as e:
        last = str(e) or type(e).__name__
    try:
        import shutil, subprocess
        curl = shutil.which("curl")
        if curl:
            proc = subprocess.run(
                [curl, "-L", "--fail", "--retry", "4", "--retry-delay", "2",
                 "--max-time", "300", "-A", USER_AGENT, "-o", dest_path, url],
                timeout=320, capture_output=True)
            if proc.returncode == 0 and os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
                return True, ""
            last = last or (proc.stderr.decode(errors="replace")[:200] if proc.stderr else "")
    except Exception as e:
        last = last or str(e)
    return False, ("Could not download the file (check your network and that the "
                 "URL is reachable): " + last[:300])

MODS = [
    {
        "id": "hydra",
        "name": "Hydra",
        "version": ["19I", "18I"],
        "categories": ["Menu"],
        "description": "Hydra mod menu for Among Us with a wide range of gameplay features.",
        "image": "https://files.catbox.moe/ajyi00.png",
        "url": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/HydraMenu.dll",
        "bepinex": {
            "version": "6.0.0-be.785",
            "win_x86": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x86-6.0.0-be.785%2B6abdba4.zip",
            "win_x64": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.785%2B6abdba4.zip",
        },
    },
    {
        "id": "malum",
        "name": "Malum",
        "version": "19I",
        "categories": ["Menu"],
        "description": "Malum mod menu for Among Us (latest release).",
        "image": "https://files.catbox.moe/sg12ea.png",
        "url": "https://github.com/scp222thj/MalumMenu/releases/download/v3.3.1/MalumMenu-3.3.1.dll",
    },
    {
        "id": "aunlocker",
        "name": "AUnlocker",
        "version": "19I",
        "categories": ["Cosmetics"],
        "description": "AUnlocker - unlocks all hats, pets, skins and visors locally. Compatible with game version 19I.",
        "image": "https://files.catbox.moe/dqmtno.png",
        "url": "https://github.com/astra1dev/AUnlocker/releases/download/v1.3.2/AUnlocker_v1.3.2.dll",
    },
    {
        "id": "nocturne",
        "name": "Nocturne Menu",
        "version": "19I",
        "categories": ["Menu"],
        "description": "Nocturne Menu for Among Us.",
        "image": "https://files.catbox.moe/ayrghi.png",
        "url": "https://files.catbox.moe/399iks.dll",
    },
]

ICON_CACHE_DIR = os.path.join(HOME, ".cache", "rigby-launcher", "icons")


def _icon_hash(url):
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]


ICON_URLS = {}
for _m in MODS:
    _h = _icon_hash(_m["image"])
    ICON_URLS[_h] = _m["image"]
    _m["image"] = "/api/icon/" + _h

BUILTIN_MODS = [dict(m) for m in MODS]


def _proxy_image(url):
    if not url or url.startswith("/api/"):
        return url or ""
    _h = _icon_hash(url)
    ICON_URLS[_h] = url
    return "/api/icon/" + _h


def _itch_profile(token):
    for url, headers in (
        ("https://api.itch.io/profile", {"Authorization": "Bearer " + token}),
        ("https://itch.io/api/1/key/me", {"Authorization": token}),
    ):
        try:
            import requests
            r = requests.get(url, headers=headers, timeout=10)
            if r.status_code == 200:
                user = r.json().get("user") or {}
                if user:
                    return user
        except Exception:
            pass
    return {}


def _eos_platform_label(value):
    return EOS_PLATFORM_LABELS.get(str(value).lower(), str(value)) if value else "?"


def _eos_error_message(exc):
    msg = str(exc).strip() or "Unknown error."
    msg = re.sub(r"((?:access_)?token=)[^&\s'\"]+", r"\1...", msg)
    return msg[:300]


def _eos_auth(store, token, extra=None):
    import requests
    params = {"store": store, "token": token}
    if extra:
        params.update(extra)
    r = requests.get(EOS_AUTH_URL, params=params,
                     headers={"Accept": "application/json"}, timeout=20)
    if r.status_code != 200:
        raise RuntimeError(f"auth failed ({r.status_code}): {r.text[:150]}")
    data = r.json()
    if not data.get("token") or not data.get("id_token"):
        raise RuntimeError("auth returned no tokens")
    return data


def _eos_query_primary(eos):
    import requests
    r = requests.get(f"{EOS_BACKEND_API}/user/query-primary-before-merge",
                     params={"access_token": eos["token"]},
                     headers={"Authorization": "Bearer " + eos["id_token"], **EOS_BACKEND_HEADERS},
                     timeout=20)
    if r.status_code == 404:
        raise RuntimeError("That account has never played Among Us (404). Launch the game once on that "
                           "platform so the account gets created, then try again.")
    if r.status_code != 200:
        raise RuntimeError(f"account query failed ({r.status_code})")
    return r.json().get("data", {})


def _eos_query_secondary(eos, primary_puid):
    import requests
    r = requests.get(f"{EOS_BACKEND_API}/user/query-secondary-before-merge",
                     params={"access_token": eos["token"], "primary_puid": primary_puid},
                     headers={"Authorization": "Bearer " + eos["id_token"], **EOS_BACKEND_HEADERS},
                     timeout=20)
    if r.status_code != 200:
        raise RuntimeError(f"secondary query failed ({r.status_code})")
    return r.json().get("data", {})


def _eos_fetch_username(eos):
    try:
        import requests
        r = requests.get(f"{EOS_BACKEND_API}/user/username",
                         headers={"Authorization": "Bearer " + eos["id_token"], **EOS_BACKEND_HEADERS},
                         timeout=15)
        if r.status_code == 200:
            attrs = r.json().get("data", {}).get("attributes", {})
            name, disc = attrs.get("username"), attrs.get("discriminator")
            if name:
                return f"{name}#{disc}" if disc else name
    except Exception:
        pass
    return None


def _eos_merge(primary_eos, secondary_eos, secondary_store, secondary_platform_token):
    import requests
    body = {"data": {"attributes": {
        "merge_to_id_token": primary_eos["id_token"],
        "merge_from_id_token": secondary_eos["id_token"],
        "merge_to_access_token": primary_eos["token"],
        "merge_from_access_token": secondary_eos["token"],
        "merge_from_platform_token": secondary_platform_token,
        "merge_from_platform": secondary_store,
    }}}
    headers = {"Accept": "application/vnd.api+json", "Content-Type": "application/json",
               "Origin": "https://accounts.innersloth.com", "Referer": "https://accounts.innersloth.com/"}
    r = requests.post(f"{EOS_BACKEND_API}/merge-account", json=body, headers=headers, timeout=30)
    if r.status_code != 200:
        raise RuntimeError(f"merge failed ({r.status_code}): {r.text[:200]}")
    return r.json()


def _eos_unlink(eos):
    import requests
    r = requests.get(EOS_UNLINK_URL, params={"token": eos["token"]},
                     headers={"Accept": "application/json"}, timeout=20)
    if r.status_code != 200:
        raise RuntimeError(f"unlink failed ({r.status_code}): {r.text[:150]}")
    return True


def _parse_fixer_credentials(text):
    text = (text or "").strip().strip('"').strip("'")
    if not text:
        raise ValueError("Paste your account link or token first.")
    out = {"store": None, "token": None, "name": None, "userhash": None}
    if "access_token=" in text:
        out["token"] = text.split("access_token=")[1].split("&")[0].split("#")[0]
    elif "token=" in text:
        out["token"] = text.split("token=")[1].split("&")[0].split("#")[0]
    elif len(text.split()) == 1 and len(text) > 20:
        out["token"] = text
    if not out["token"]:
        raise ValueError("Couldn't find a token in what you pasted.")
    if "store=" in text:
        store = text.split("store=")[1].split("&")[0].split("#")[0]
        if store in EOS_STORES:
            out["store"] = store
    if "name=" in text:
        out["name"] = urllib.parse.unquote_plus(text.split("name=")[1].split("&")[0])
    if "userhash=" in text:
        out["userhash"] = text.split("userhash=")[1].split("&")[0].split("#")[0]
    return out


def _detect_fixer_store(token, extra=None):
    last_err = None
    for store in EOS_STORES:
        try:
            _eos_auth(store, token, extra)
            return store
        except Exception as exc:
            last_err = exc
    hint = "That token didn't work with any platform."
    if last_err is not None and "400" in str(last_err):
        hint += ("\n\nIf this is a Microsoft or Google link, it's probably already used up. "
                 "Those links only work ONCE, right after the game opens them. Launch Among Us again, "
                 "copy the link straight away and paste it here without opening it in your browser first.")
    raise RuntimeError(hint)


def _prefetch_icons():
    try:
        os.makedirs(ICON_CACHE_DIR, exist_ok=True)
        for h, src in list(ICON_URLS.items()):
            cpath = os.path.join(ICON_CACHE_DIR, h + ".png")
            if os.path.exists(cpath):
                continue
            try:
                _download(src, cpath)
            except Exception:
                pass
    except Exception:
        pass


MOD_PLACEHOLDER = "data:image/svg+xml;charset=utf-8," + urllib.parse.quote(
    "<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'>"
    "<rect width='40' height='40' rx='8' fill='#202020'/>"
    "<path d='M20 11v18M11 20h18' stroke='#888' stroke-width='2'/></svg>",
    safe="",
)


def _is_http_url(value):
    return isinstance(value, str) and value.startswith(("http://", "https://"))


def _normalise_mod(raw):
    if not isinstance(raw, dict):
        return None
    mod_id = str(raw.get("id", "")).strip()
    name = str(raw.get("name", "")).strip()
    url = str(raw.get("url", "")).strip()
    if not mod_id or not name or not _is_http_url(url):
        return None
    version = raw.get("version", [])
    if isinstance(version, str):
        version = [version] if version else []
    if not isinstance(version, list):
        return None
    version = [str(v).strip() for v in version if str(v).strip()]
    categories = raw.get("categories", [])
    if not isinstance(categories, list):
        categories = []
    image = str(raw.get("image", "")).strip()
    mod = {
        "id": mod_id,
        "name": name,
        "version": version,
        "categories": [str(c) for c in categories if str(c).strip()],
        "description": str(raw.get("description", "")).strip(),
        "image": image if _is_http_url(image) else MOD_PLACEHOLDER,
        "url": url,
    }
    spec = raw.get("bepinex")
    if isinstance(spec, dict):
        clean = {"version": str(spec.get("version", "")).strip()}
        for key in ("win_x86", "win_x64"):
            if _is_http_url(spec.get(key)):
                clean[key] = spec[key]
        if clean["version"] and any(k in clean for k in ("win_x86", "win_x64")):
            mod["bepinex"] = clean
    return mod


def _register_mod_icons():
    for mod in MODS:
        image = mod.get("image", "")
        if image.startswith(("/api/icon/", "data:")):
            continue
        if _is_http_url(image):
            h = _icon_hash(image)
            ICON_URLS[h] = image
            mod["image"] = "/api/icon/" + h
        else:
            mod["image"] = MOD_PLACEHOLDER


def _apply_catalog(data):
    global selected_version
    if not isinstance(data, dict):
        raise ValueError("catalog root must be an object")

    versions = data.get("versions", {})
    merged = dict(BUILTIN_RELEASES)
    if isinstance(versions, dict):
        for version, url in versions.items():
            if _is_http_url(url):
                merged[str(version)] = url
    elif isinstance(versions, list):
        for row in versions:
            if isinstance(row, dict) and row.get("id") and _is_http_url(row.get("url")):
                merged[str(row["id"])] = row["url"]
    RELEASES.clear()
    for version in sorted(merged, key=_catalog_version_key, reverse=True):
        RELEASES[version] = merged[version]
    if selected_version not in RELEASES:
        selected_version = next(iter(RELEASES), "19I")

    MODS[:] = [dict(m) for m in BUILTIN_MODS]
    mods = data.get("mods", [])
    if isinstance(mods, list):
        index = {m["id"]: i for i, m in enumerate(MODS)}
        for raw in mods:
            mod = _normalise_mod(raw)
            if not mod:
                log("catalog: ignored invalid mod entry")
                continue
            if mod["id"] in index:
                MODS[index[mod["id"]]] = mod
            else:
                index[mod["id"]] = len(MODS)
                MODS.append(mod)
    _register_mod_icons()

    entries = data.get("changelog", [])
    clean_entries = []
    if isinstance(entries, list):
        for raw in entries:
            if not isinstance(raw, dict):
                continue
            items = raw.get("items", [])
            if isinstance(items, str):
                items = [items]
            if not isinstance(items, list):
                continue
            clean_entries.append({
                "version": str(raw.get("version", "")).strip(),
                "date": str(raw.get("date", "")).strip(),
                "items": [str(i) for i in items if str(i).strip()],
            })
    clean_entries.sort(key=lambda e: _catalog_version_key(e["version"]), reverse=True)
    CHANGELOG[:] = clean_entries


def _read_catalog_source():
    source = CATALOG_URL
    if source.startswith("file://"):
        path = urllib.parse.unquote(source[7:])
        with open(path, encoding="utf-8") as f:
            return json.load(f), "file"
    if "://" not in source:
        with open(source, encoding="utf-8") as f:
            return json.load(f), "file"
    r = _http_get(source, timeout=(5, 20))
    r.raise_for_status()
    return r.json(), "remote"


def _write_catalog_cache(data):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = CATALOG_CACHE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        os.replace(tmp, CATALOG_CACHE_FILE)
    except Exception:
        pass


def _refresh_catalog():
    error = ""
    source = "builtin"
    loaded = False
    try:
        data, source = _read_catalog_source()
        _apply_catalog(data)
        _write_catalog_cache(data)
        loaded = True
    except Exception as e:
        error = str(e)[:300]
        try:
            with open(CATALOG_CACHE_FILE, encoding="utf-8") as f:
                _apply_catalog(json.load(f))
            source = "cache"
            loaded = True
        except Exception as cache_error:
            error = (error + "; cache: " + str(cache_error))[:300]
    finally:
        with _catalog_lock:
            CATALOG_STATE.update({
                "loaded": loaded,
                "source": source,
                "error": error,
                "loaded_at": time.time(),
                "retry_at": 0.0 if loaded else time.time() + 60,
                "refreshing": False,
            })
        if loaded:
            log("catalog: loaded %s (%d versions, %d mods, %d changelog entries)"
                % (source, len(RELEASES), len(MODS), len(CHANGELOG)))
        else:
            log("catalog: refresh failed: " + error)


def ensure_catalog():
    now = time.time()
    with _catalog_lock:
        if CATALOG_STATE["refreshing"]:
            return
        if CATALOG_STATE["loaded"] and now - CATALOG_STATE["loaded_at"] < CATALOG_TTL:
            return
        if now < CATALOG_STATE["retry_at"]:
            return
        CATALOG_STATE["refreshing"] = True
    threading.Thread(target=_refresh_catalog, daemon=True).start()


def catalog_status():
    with _catalog_lock:
        return dict(CATALOG_STATE)


BROWSE_STATE = {"busy": False, "done": False, "dir": "", "unavailable": False}


def pick_directory():
    pickers = [
        ["zenity", "--file-selection", "--directory", "--title=Select Directory"],
        ["kdialog", "--getexistingdirectory", "--title=Select Directory"],
        ["python3", "-c", "import tkinter as tk; from tkinter import filedialog; root=tk.Tk(); root.withdraw(); print(filedialog.askdirectory())"],
    ]
    cmd = next((c for c in pickers if shutil.which(c[0])), None)
    if cmd is None:
        return False, ""
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    except Exception:
        return True, ""
    path = (result.stdout or "").strip()
    if result.returncode == 0 and path and os.path.isdir(path):
        return True, path
    return True, ""


def _browse_worker():
    try:
        ran, path = pick_directory()
        if path:
            settings["game_dir"] = path
            save_settings(settings)
        BROWSE_STATE.update(busy=False, done=True, dir=path, unavailable=not ran)
    except Exception:
        BROWSE_STATE.update(busy=False, done=True, dir="", unavailable=True)


SETTINGS_DEFAULTS = {
    "game_dir": "",
    "wine_prefix": os.path.join(HOME, ".wine-au"),
    "wine_binary": "wine",
    "auto_download": True,

    "auto_launch": False,
    "beta_watchdog": False,
    "beta_terminate": False,
    "beta_limit_launcher": False,
    "theme": "dark",
    "bg_style": "gradient_waves",
    "launch_delay": 5,
    "fixer_custom_dir": "",
    "installed_version": "",
    "fixer_done": False,
    "accounts": [],
    "installed_mods": [],
    "selected_version": "19I",
}

_SETTINGS_EXISTED = os.path.exists(SETTINGS_FILE)


def load_settings():
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE) as f:
                settings = {**SETTINGS_DEFAULTS, **secure.from_disk(json.load(f))}
                settings["bg_style"] = "gradient_waves"
                return settings
        except:
            pass
    return dict(SETTINGS_DEFAULTS)


def save_settings(settings):
    os.makedirs(os.path.dirname(SETTINGS_FILE), exist_ok=True)
    fd = os.open(SETTINGS_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(secure.for_disk(settings), f, indent=2)
    try:
        os.chmod(SETTINGS_FILE, 0o600)
    except Exception:
        pass


settings = load_settings()

def _raw_has_plaintext_tokens():
    try:
        with open(SETTINGS_FILE) as f:
            raw = json.load(f)
        return any(a.get("token") and not secure.is_encrypted(a.get("token"))
                   for a in raw.get("accounts", []))
    except Exception:
        return False


# One-time migration: rewrite any legacy plaintext tokens as encrypted blobs.
if _raw_has_plaintext_tokens():
    save_settings(settings)
else:
    try:
        os.chmod(SETTINGS_FILE, 0o600)
    except OSError:
        pass

selected_version = settings.get("selected_version") or selected_version

_telemetry_lock = threading.Lock()
_telemetry_pending = False


def _claim_telemetry_state(state):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        fd = os.open(TELEMETRY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=2)
        return True
    except Exception:
        return False


def _write_telemetry_state(state):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = TELEMETRY_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=2)
        os.replace(tmp, TELEMETRY_FILE)
        return True
    except Exception:
        return False


def _mark_install_seen():
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(TELEMETRY_INSTALL_FILE, "x", encoding="utf-8") as f:
            json.dump({"first_seen": int(time.time())}, f, indent=2)
    except FileExistsError:
        pass
    except Exception:
        pass


def _telemetry_os_name():
    name = platform.system() or sys.platform
    return "macOS" if name == "Darwin" else name


def _send_new_user_telemetry(share_os):
    content = "New Rigby Launcher user"
    if share_os:
        content += "\nOS: " + _telemetry_os_name()
    try:
        import requests
        resp = requests.post(
            TELEMETRY_URL,
            json={"content": content},
            headers={"User-Agent": "RigbyLauncher/telemetry"},
            timeout=(5, 10),
        )
        if 200 <= resp.status_code < 300:
            _write_telemetry_state({"new_user": "sent", "share_os": bool(share_os),
                                    "sent_at": int(time.time())})
            log("telemetry: new-user event sent")
        else:
            _write_telemetry_state({"new_user": "failed", "share_os": bool(share_os),
                                    "status": resp.status_code,
                                    "attempted_at": int(time.time())})
            log("telemetry: new-user event rejected (%s)" % resp.status_code)
    except Exception as e:
        _write_telemetry_state({"new_user": "failed", "share_os": bool(share_os),
                                "attempted_at": int(time.time())})
        log("telemetry: new-user event failed: " + str(e)[:200])


def telemetry_pending():
    return _telemetry_pending


def init_telemetry():
    global _telemetry_pending
    with _telemetry_lock:
        if os.path.exists(TELEMETRY_FILE):
            return
        disabled = os.environ.get("RIGBY_TELEMETRY_DISABLE", "").strip().lower()
        if not TELEMETRY_URL or disabled in ("1", "true", "yes", "on"):
            _claim_telemetry_state({"new_user": "disabled"})
            return
        if os.path.exists(TELEMETRY_INSTALL_FILE):
            _telemetry_pending = True
            return
        if _SETTINGS_EXISTED:
            _claim_telemetry_state({"new_user": "skipped_existing"})
            return
        _mark_install_seen()
        _telemetry_pending = True


def submit_telemetry_choice(share_os):
    global _telemetry_pending
    with _telemetry_lock:
        if not _telemetry_pending:
            return {"ok": True, "sent": False}
        if not _claim_telemetry_state({"new_user": "sending", "share_os": bool(share_os),
                                       "attempted_at": int(time.time())}):
            _telemetry_pending = False
            return {"ok": True, "sent": False}
        _telemetry_pending = False
    threading.Thread(target=_send_new_user_telemetry, args=(bool(share_os),), daemon=True).start()
    return {"ok": True, "sent": True}


def _proc_text(pid, name, limit=2_000_000):
    try:
        with open("/proc/%d/%s" % (pid, name), "rb") as f:
            return f.read(limit).decode("utf-8", "replace").lower()
    except Exception:
        return ""


def _looks_like_game_process(pid, args):
    low = args.lower()
    if not ("among us" in low or "amongus.exe" in low or "amogus" in low):
        return False
    comm = _proc_text(pid, "comm", 256)
    if "among us" in comm or "amongus" in comm or "amogus" in comm:
        return True
    markers = (b"gameassembly.dll", b"unityplayer.dll", b"among us_data", b"among\\040us_data")
    try:
        with open("/proc/%d/maps" % pid, "rb") as f:
            for line in f:
                low_line = line.lower()
                if any(marker in low_line for marker in markers):
                    return True
    except Exception:
        pass
    return False


def _au_game_procs(strict=False):
    if os.name == "nt":
        return []
    try:
        out = subprocess.run(["ps", "-eo", "pid=,pcpu=,rss=,args="],
                             capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return []
    res = []
    self_pid = os.getpid()
    for line in out.splitlines():
        parts = line.split(None, 3)
        if len(parts) < 4:
            continue
        pid, pcpu, rss, args = parts
        low = args.lower()
        if pid == str(self_pid):
            continue
        if "rigby" in low or "amongus-launcher" in low:
            continue
        if "among us" in low or "amongus.exe" in low or "amogus" in low:
            try:
                pid_int = int(pid)
                if strict and not _looks_like_game_process(pid_int, args):
                    continue
                res.append((pid_int, float(pcpu), int(rss) * 1024, args))
            except ValueError:
                pass
    return res

_last_launch_ts = 0.0

LAUNCH_VERIFY_TIMEOUT = float(os.environ.get("RIGBY_LAUNCH_TIMEOUT", "45"))
LAUNCH_LOG_DIR = os.path.join(DATA_DIR, "logs")
LAUNCH_STATE = {
    "id": "",
    "status": "idle",
    "pid": None,
    "pids": [],
    "started_at": 0.0,
    "message": "",
    "code": "",
    "likely_causes": [],
    "details": "",
    "log_path": "",
}
_launch_lock = threading.Lock()


def _mem_available_mb():
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) // 1024
    except Exception:
        pass
    return None


def _read_log_tail(path, limit=4000):
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            f.seek(max(0, size - limit))
            return f.read().decode("utf-8", "replace")
    except Exception:
        return ""


def _classify_launch_failure(exit_code, output, timed_out=False):
    text = (output or "").lower()
    low_mem = _mem_available_mb()
    memory_hint = ("Low memory (%d MB free)" % low_mem) if low_mem is not None and low_mem < 700 else ""

    if "out of memory" in text or "bad_alloc" in text or "cannot allocate memory" in text:
        return ("R-1005", "The game ran out of memory.",
                ["System memory exhausted", "Killed by the OOM killer", "Too many mods or apps open"])
    if exit_code in (-9, 137) or "killed" in text:
        causes = ["OOM killer", "Another process killed it", "Crash during startup"]
        if memory_hint:
            causes.insert(0, memory_hint)
        return "R-1005", "The game was killed before it finished launching.", causes
    if "cannot find" in text or "no such file" in text or "not found" in text:
        return ("R-1002", "A required game file is missing.",
                ["Wrong or incomplete game folder", "Among Us.exe was moved", "Wine cannot see the folder"])
    if "display" in text or "x connection" in text or "xauth" in text or "wayland" in text:
        return ("R-1006", "The game could not connect to the display.",
                ["DISPLAY/XAUTHORITY is wrong", "Wayland/Xwayland unavailable", "Wrong desktop session"])
    if "vulkan" in text or "dxvk" in text or "d3d" in text or "gpu" in text or "driver" in text:
        return ("R-1007", "The graphics driver or DXVK failed.",
                ["Missing Vulkan/D3D feature", "DXVK misconfigured", "Wrong Wine/DXVK version"])
    if "prefix" in text or "wineboot" in text or "wineserver" in text:
        return ("R-1008", "The Wine prefix could not start.",
                ["Corrupted prefix", "Prefix is locked", "Prefix is not writable"])
    if timed_out:
        causes = ["Still loading (slow disk/CPU)", "Wine stuck before the window",
                  "Silent crash", "Graphics/prefix issue"]
        if memory_hint:
            causes.insert(0, memory_hint)
        return "R-1004", "Among Us did not appear before the timeout.", causes
    if exit_code is not None:
        causes = ["Wine exit code %s" % exit_code, "Incomplete game files", "Wine/graphics/mod issue"]
        if memory_hint:
            causes.insert(0, memory_hint)
        return ("R-1003", "The game exited before launch (code %s)." % exit_code, causes)
    return ("R-1999", "The game could not be launched.",
            ["Out of memory", "Missing/corrupted game file", "Wine/graphics issue", "Closed immediately"])


def _launch_error(code, message, causes=None):
    log("launch: rejected %s %s" % (code, message))
    return {"ok": False, "status": "failed", "code": code, "message": message,
            "likely_causes": causes or []}


def _set_launch_state(**kwargs):
    with _launch_lock:
        LAUNCH_STATE.update(kwargs)


def launch_status(launch_id=""):
    with _launch_lock:
        state = dict(LAUNCH_STATE)
    if launch_id and state["id"] != launch_id:
        return {"ok": False, "status": "unknown", "message": "Launch id not found."}
    state["ok"] = state["status"] != "failed"
    return state


def _watch_game_exit(launch_id):
    while True:
        time.sleep(5)
        if _au_game_procs(strict=True):
            continue
        with _launch_lock:
            if LAUNCH_STATE["id"] == launch_id and LAUNCH_STATE["status"] == "running":
                LAUNCH_STATE.update({"status": "idle", "pids": [], "message": ""})
        log("launch %s: game exited" % launch_id)
        return


def _launch_worker(launch_id, game_dir, exe_path):
    log_path = os.path.join(LAUNCH_LOG_DIR, "launch-%s.log" % launch_id)
    proc = None
    lf = None
    try:
        os.makedirs(LAUNCH_LOG_DIR, exist_ok=True)
        lf = open(log_path, "wb")
        wine_bin = settings.get("wine_binary", "") or "wine"
        wine_prefix = settings.get("wine_prefix", "") or os.path.join(HOME, ".wine-au")
        if sys.platform == "win32":
            log("launch %s: starting %s" % (launch_id, exe_path))
            proc = subprocess.Popen([exe_path], cwd=game_dir, stdin=subprocess.DEVNULL,
                                    stdout=lf, stderr=subprocess.STDOUT)
        else:
            env = {"WINEPREFIX": wine_prefix, "HOME": HOME,
                   "USER": os.environ.get("USER", ""),
                   "DISPLAY": os.environ.get("DISPLAY", ":0"),
                   "XAUTHORITY": os.environ.get("XAUTHORITY", os.path.join(HOME, ".Xauthority")),
                   "WAYLAND_DISPLAY": os.environ.get("WAYLAND_DISPLAY", ""),
                   "PATH": "/usr/local/bin:/usr/bin:/bin",
                   "DXVK_ASYNC": "1"}
            log("launch %s: wine=%s prefix=%s exe=%s" % (launch_id, wine_bin, wine_prefix, exe_path))
            proc = subprocess.Popen([wine_bin, exe_path], cwd=game_dir, env=env,
                                    stdin=subprocess.DEVNULL, stdout=lf, stderr=subprocess.STDOUT)
        _set_launch_state(pid=proc.pid, pids=[proc.pid], status="starting",
                          message="Waiting for Among Us to start...", log_path=log_path)
        log("launch %s: wine pid=%d log=%s" % (launch_id, proc.pid, log_path))

        deadline = time.time() + LAUNCH_VERIFY_TIMEOUT
        while time.time() < deadline:
            procs = _au_game_procs(strict=True)
            if procs:
                pids = [p[0] for p in procs]
                _set_launch_state(status="running", pids=pids, message="Game launched.",
                                  code="", likely_causes=[], details="")
                log("launch %s: verified Among Us pids=%s" % (launch_id, pids))
                threading.Thread(target=_watch_game_exit, args=(launch_id,), daemon=True).start()
                return
            if proc.poll() is not None:
                break
            time.sleep(0.5)

        rc = proc.poll()
        output = _read_log_tail(log_path)
        if rc is None:
            log("launch %s: timeout; wine candidates=%s" % (launch_id, _au_game_procs()))
        code, message, causes = _classify_launch_failure(rc, output, timed_out=(rc is None))
        _set_launch_state(status="failed", pids=[], code=code, message=message,
                          likely_causes=causes, details=output[-2000:], log_path=log_path)
        log("launch %s: failed code=%s exit=%s log=%s" % (launch_id, code, rc, log_path))
    except FileNotFoundError:
        message = "Wine was not found."
        _set_launch_state(status="failed", pids=[], code="R-1001", message=message,
                          likely_causes=["Wine is not installed", "Wrong Wine binary path"],
                          log_path=log_path)
        log("launch %s: R-1001 %s (configured: %s)" % (launch_id, message, settings.get("wine_binary", "") or "wine"))
    except Exception as e:
        _set_launch_state(status="failed", pids=[], code="R-1999",
                          message="The launcher could not start the game process.",
                          likely_causes=["Wine or game executable failed", "Permissions or path problem"],
                          log_path=log_path)
        log("launch %s: R-1999 %s" % (launch_id, e))
    finally:
        if lf:
            try:
                lf.close()
            except Exception:
                pass


_beta_mon_started = False
def start_beta_monitor():
    global _beta_mon_started
    if _beta_mon_started:
        return
    _beta_mon_started = True
    self_pid = os.getpid()
    def loop():
        high_streak = 0
        while True:
            time.sleep(5)
            try:
                if not settings.get("beta_watchdog"):
                    high_streak = 0
                    continue
                procs = _au_game_procs()
                if not procs:
                    high_streak = 0
                    continue
                cpu = max(p[1] for p in procs)
                if cpu > 90.0:
                    high_streak = min(high_streak + 1, 99)
                elif high_streak > 0:
                    high_streak -= 1
                if high_streak >= 3 and settings.get("beta_terminate"):
                    killed = 0
                    for pid, _, _, _ in procs:
                        if pid == self_pid:
                            continue
                        try:
                            os.kill(pid, signal.SIGKILL)
                            killed += 1
                        except Exception:
                            pass
                    print("[beta-watchdog] terminated Among Us (cpu %.0f%%, sustained %ds)"
                          % (cpu, high_streak * 5), flush=True)
                    high_streak = 0
                elif high_streak >= 2 and settings.get("beta_limit_launcher"):
                    try:
                        os.nice(10)
                    except Exception:
                        pass
            except Exception:
                pass
    threading.Thread(target=loop, daemon=True).start()

start_beta_monitor()


def _default_folder():
    return os.path.join(HOME, ".wine-au", "drive_c", "Program Files (x86)", "Among Us")


def _version_folder(version):
    return os.path.join(HOME, ".wine-au", "drive_c", "Program Files (x86)", "Among Us_" + version)


def _is_version_installed(version):
    if os.path.exists(os.path.join(_version_folder(version), "Among Us.exe")):
        return True
    if version == settings.get("primary_version", ""):
        if os.path.exists(os.path.join(_default_folder(), "Among Us.exe")):
            return True
    return False


def _folder_for_version(version):
    vf = _version_folder(version)
    if os.path.exists(os.path.join(vf, "Among Us.exe")):
        return vf
    if version == settings.get("primary_version", "") and os.path.exists(os.path.join(_default_folder(), "Among Us.exe")):
        return _default_folder()
    return ""


def detect_game_dir():
    f = _folder_for_version(selected_version)
    if f:
        return f
    if settings["game_dir"] and os.path.exists(os.path.join(settings["game_dir"], "Among Us.exe")):
        return settings["game_dir"]
    default = _default_folder()
    if os.path.exists(os.path.join(default, "Among Us.exe")):
        if not settings.get("primary_version"):
            settings["primary_version"] = settings.get("installed_version", selected_version)
            save_settings(settings)
        settings["game_dir"] = default
        save_settings(settings)
        return default
    return ""


class OAuthServer:
    def __init__(self):
        self.token = None
        self.server = None

    def start(self):
        handler = self._make_handler()
        self.server = HTTPServer(("127.0.0.1", OAUTH_PORT), handler)
        while self.token is None:
            self.server.handle_request()

    def stop(self):
        if self.server:
            self.server.server_close()

    def _make_handler(self):
        oauth = self
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path.startswith("/token"):
                    params = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
                    oauth.token = params.get("t", [None])[0]
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"""<!DOCTYPE html><html><body style="background:#000;color:#33C759;display:flex;justify-content:center;align-items:center;height:100vh;font-family:-apple-system,BlinkMacSystemFont,sans-serif;margin:0"><div style="text-align:center"><div style="font-size:48px;margin-bottom:12px">&#10004;</div><div style="font-size:20px;font-weight:600">AUTHORIZATION COMPLETE</div><div style="color:#a1a1aa;margin-top:8px;font-size:14px">You can close this tab.</div></div></body></html>""")
                else:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html")
                    self.end_headers()
                    self.wfile.write(b"""<!DOCTYPE html><html><body style="background:#000;color:#fff;display:flex;justify-content:center;align-items:center;height:100vh;font-family:-apple-system,BlinkMacSystemFont,sans-serif;margin:0;flex-direction:column"><div style="font-size:14px;color:#a1a1aa;margin-bottom:20px">Completing authorization...</div><div style="font-size:13px;color:#6b7280">You may close this tab.</div><script>var h=location.hash;if(h){var t=h.replace(/^#access_token=/,'');if(t) fetch('/token?t='+t);} else { document.body.innerHTML='<div style=text-align:center><div style=font-size:48px;margin-bottom:12px>&#10007;</div><div style=font-size:20px;font-weight:600;color:#ef4444>NO TOKEN RECEIVED</div><div style=color:#a1a1aa;margin-top:8px>Please try again.</div></div>'; }</script></body></html>""")
            def log_message(self, fmt, *args): pass
        return Handler


class APIHandler(BaseHTTPRequestHandler):
    game_download_progress = {"downloading": False, "progress": 0, "extracting": False, "error": "", "speed": 0, "bytes": 0, "total": 0}
    fixer_status = {"logged_in": False, "username": "", "avatar_url": "", "token": "",
                    "among_us": "", "platforms": [], "eos_error": ""}
    fixer_busy = False
    fixer_account_busy = False
    fixer_merge = {}
    fixer_merge_lock = threading.Lock()

    def _send_json(self, data, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def _send_file(self, path):
        ext = os.path.splitext(path)[1].lower()
        content_types = {
            ".html": "text/html",
            ".css": "text/css",
            ".js": "application/javascript",
            ".png": "image/png",
            ".ico": "image/x-icon",
            ".svg": "image/svg+xml",
            ".json": "application/json",
        }
        ct = content_types.get(ext, "application/octet-stream")
        try:
            with open(path, "rb") as f:
                self.send_response(200)
                self.send_header("Content-Type", ct)
                self.end_headers()
                self.wfile.write(f.read())
        except FileNotFoundError:
            self._send_json({"error": "not found"}, 404)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        ensure_catalog()

        from rigby_launcher.html import HTML_INDEX

        if path == "/api/status":
            game_dir = detect_game_dir()
            game_installed = bool(game_dir and os.path.exists(os.path.join(game_dir, "Among Us.exe")))
            wine_ok = sys.platform == "win32" or bool(shutil.which("wine"))
            self._check_existing_fixer_token()
            if latest_release_tag is None:
                threading.Thread(target=self._check_latest_release, daemon=True).start()
            self._send_json({
                "game_installed": game_installed,
                "game_dir": game_dir or "",
                "wine_available": wine_ok,
                "wine_version": self._get_wine_version(),
                "downloading": self.__class__.game_download_progress["downloading"],
                "download_progress": self.__class__.game_download_progress,
                "fixer": secure.public_fixer(self.__class__.fixer_status),
                "fixer_busy": self.__class__.fixer_busy,
                "fixer_account_busy": self.__class__.fixer_account_busy,
                "settings": secure.public_settings(settings),
                "selected_version": selected_version,
                "installed_version": (selected_version if _is_version_installed(selected_version) else settings.get("installed_version", "")),
                "installed_versions": [v for v in RELEASES if _is_version_installed(v)],
                "latest_release": latest_release_tag,
                "versions": list(RELEASES.keys()),
                "catalog": {"loaded": catalog_status().get("loaded", False),
                            "source": catalog_status().get("source", "builtin")},
                "telemetry_prompt": telemetry_pending(),
            })

        elif path == "/api/versions":
            self._send_json({"versions": list(RELEASES.keys()), "selected": selected_version})

        elif path == "/api/changelog":
            self._send_json({"entries": CHANGELOG, "source": catalog_status().get("source", "builtin")})

        elif path == "/api/catalog/status":
            state = catalog_status()
            state.update({"versions": len(RELEASES), "mods": len(MODS), "changelog": len(CHANGELOG)})
            self._send_json(state)

        elif path == "/api/launch/status":
            query = urllib.parse.parse_qs(parsed.query)
            self._send_json(launch_status(query.get("id", [""])[0]))

        elif path == "/api/fixer/status":
            if "light=1" not in parsed.query:
                self._check_existing_fixer_token()
            self._send_json({**secure.public_fixer(self.__class__.fixer_status),
                             "busy": self.__class__.fixer_busy,
                             "account_busy": self.__class__.fixer_account_busy})

        elif path == "/api/accounts":
            accounts = settings.get("accounts", [])
            if any(not a.get("id") for a in accounts):
                for acc in accounts:
                    if not acc.get("id"):
                        acc["id"] = secure.account_id()
                save_settings(settings)
            active_token = ""
            for path in self._itch_candidates():
                if os.path.isfile(path):
                    try:
                        secure.harden_token_file(path)
                        with open(path) as f:
                            active_token = f.read().strip()
                        if active_token:
                            break
                    except Exception:
                        pass
            out = []
            for acc, row in zip(accounts, secure.public_accounts(accounts)):
                row["active"] = acc.get("token", "") == active_token
                row["avatar_url"] = _proxy_image(acc.get("avatar_url", ""))
                out.append(row)
            self._send_json({"accounts": out, "max": 5})

        elif path == "/api/browse/status":
            self._send_json(dict(BROWSE_STATE))

        elif path == "/api/fixer/detect-dir":
            detected = self._detect_fixer_dir()
            self._send_json({"dir": detected})

        elif path == "/api/launcher/latest":
            self._send_json(self._launcher_latest())

        elif path == "/api/mods":
            bdir, game_dir = self._bepinex_dir()
            versions = list(RELEASES.keys())
            categories = sorted(set(c for m in MODS for c in m["categories"]))
            self._send_json({
                "versions": versions,
                "categories": categories,
                "mods": MODS,
                "installed": self._installed_mods(),
                "bepinex_installed": bool(game_dir and os.path.isdir(bdir)),
                "current_version": selected_version,
            })

        elif path.startswith("/api/icon/"):
            h = path.rsplit("/", 1)[-1]
            src = ICON_URLS.get(h)
            if not src:
                self._send_json({"error": "unknown icon"}, 404)
            else:
                os.makedirs(ICON_CACHE_DIR, exist_ok=True)
                cpath = os.path.join(ICON_CACHE_DIR, h + ".png")
                if not os.path.exists(cpath):
                    ok, _msg = _download(src, cpath)
                    if not ok or not os.path.exists(cpath):
                        self.send_response(302)
                        self.send_header("Location", src)
                        self.end_headers()
                        return
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", "image/png")
                    self.send_header("Cache-Control", "public, max-age=31536000")
                    self.end_headers()
                    with open(cpath, "rb") as f:
                        self.wfile.write(f.read())
                except Exception:
                    self._send_json({"error": "icon error"}, 500)

        elif path.startswith("/api/"):
            self._send_json({"error": "unknown endpoint"}, 404)

        else:
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")
            self.end_headers()
            self.wfile.write(HTML_INDEX.encode())

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length) if content_length else b"{}"
        try:
            data = json.loads(body) if body else {}
        except:
            data = {}

        global selected_version

        if parsed.path == "/api/settings":
            global settings
            for k, v in data.items():
                if k in SETTINGS_DEFAULTS:
                    settings[k] = v
            save_settings(settings)
            self._send_json({"ok": True, "settings": secure.public_settings(settings)})

        elif parsed.path == "/api/telemetry":
            self._send_json(submit_telemetry_choice(data.get("share_os") is True))

        elif parsed.path == "/api/versions":
            version = data.get("version", selected_version)
            if version in RELEASES:
                selected_version = version
                settings["selected_version"] = version
                save_settings(settings)
            self._send_json({"ok": True, "selected": selected_version})

        elif parsed.path == "/api/browse":
            if BROWSE_STATE["busy"]:
                self._send_json({"ok": True, "busy": True})
            else:
                BROWSE_STATE.update(busy=True, done=False, dir="", unavailable=False)
                threading.Thread(target=_browse_worker, daemon=True).start()
                self._send_json({"ok": True, "busy": True})

        elif parsed.path == "/api/open-folder":
            gd = detect_game_dir() or settings.get("game_dir", "")
            if gd and os.path.isdir(gd):
                opener = "explorer" if sys.platform == "win32" else "xdg-open"
                if not shutil.which(opener):
                    self._send_json({"ok": False, "message": "No file manager launcher found on this system."})
                else:
                    try:
                        subprocess.Popen([opener, gd], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        self._send_json({"ok": True, "dir": gd})
                    except Exception as e:
                        self._send_json({"ok": False, "message": str(e)})
            else:
                self._send_json({"ok": False, "message": "No game directory found yet — install the game first."})

        elif parsed.path == "/api/download":
            version = data.get("version", selected_version)
            if version in RELEASES:
                selected_version = version
            threading.Thread(target=self._download_game, daemon=True).start()
            self._send_json({"ok": True, "message": "Download started"})

        elif parsed.path == "/api/launch":
            self._send_json(self._launch_game())

        elif parsed.path == "/api/fixer/login":
            if self.__class__.fixer_busy:
                self._send_json({"ok": False, "message": "Fixer already running"})
            else:
                self.__class__.fixer_busy = True
                threading.Thread(target=self._run_oauth_fixer, daemon=True).start()
                self._send_json({"ok": True, "message": "OAuth flow started"})

        elif parsed.path == "/api/fixer/set-dir":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
                return
            custom_dir = data.get("dir", "")
            if custom_dir:
                settings["fixer_custom_dir"] = custom_dir
                save_settings(settings)
            token = self._save_token_to_dir(custom_dir or settings["fixer_custom_dir"])
            if token:
                self._send_json({"ok": True, "message": "Token saved to custom directory"})
            else:
                self._send_json({"ok": False, "message": "No token available. Login first."}, 400)

        elif parsed.path == "/api/fixer/account":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            elif self.__class__.fixer_account_busy:
                self._send_json({"ok": True, "busy": True})
            else:
                self.__class__.fixer_account_busy = True
                threading.Thread(target=self._refresh_fixer_account_worker, daemon=True).start()
                self._send_json({"ok": True, "busy": True})

        elif parsed.path == "/api/fixer/link-primary":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
                return
            token = self.__class__.fixer_status.get("token", "")
            if not self.__class__.fixer_status.get("logged_in") or not token:
                self._send_json({"ok": False, "message": "Login with the fixer first."}, 400)
                return
            url = EOS_ACCOUNT_URL + "?" + urllib.parse.urlencode({"store": "itchio", "token": token})
            try:
                opened = webbrowser.open(url)
            except Exception:
                opened = False
            if opened:
                self._send_json({"ok": True, "message": "Opened the official Innersloth account page in your browser. Link your other platform accounts there."})
            else:
                self._send_json({"ok": False, "message": "Could not open a browser."})

        elif parsed.path == "/api/fixer/merge/prepare":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            else:
                self._send_json(self._fixer_merge_prepare(data.get("credentials", "")))

        elif parsed.path == "/api/fixer/merge/confirm":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            elif data.get("confirm") is not True:
                self._send_json({"ok": False, "message": "Confirmation required."}, 400)
            else:
                self._send_json(self._fixer_merge_confirm(data.get("confirm_id", "")))

        elif parsed.path == "/api/fixer/merge/cancel":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            else:
                self._send_json(self._fixer_merge_cancel(data.get("confirm_id", "")))

        elif parsed.path == "/api/fixer/unlink":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            elif data.get("confirm") is not True:
                self._send_json({"ok": False, "message": "Confirmation required."}, 400)
            else:
                self._send_json(self._fixer_unlink())

        elif parsed.path == "/api/accounts/add":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            elif self.__class__.fixer_busy:
                self._send_json({"ok": False, "message": "Login already in progress"})
                return
            elif len(settings.get("accounts", [])) >= 5:
                self._send_json({"ok": False, "message": "Maximum 5 accounts reached"})
                return
            else:
                self.__class__.fixer_busy = True
                threading.Thread(target=self._run_account_add, daemon=True).start()
                self._send_json({"ok": True, "message": "OAuth flow started"})

        elif parsed.path == "/api/accounts/switch":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
                return
            aid = data.get("id", "")
            token = next((a.get("token", "") for a in settings.get("accounts", [])
                          if a.get("id") == aid and a.get("token")), "")
            if not token:
                self._send_json({"ok": False, "message": "Unknown account"}, 400)
                return
            secure.write_token_file(os.path.join(self._fixer_target_dir(), "itch"), token)
            self._check_existing_fixer_token()
            self._send_json({"ok": True, "message": "Switched account"})

        elif parsed.path == "/api/accounts/remove":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
                return
            aid = data.get("id", "")
            accounts = settings.get("accounts", [])
            removed = next((a for a in accounts if a.get("id") == aid), None)
            if not removed:
                self._send_json({"ok": False, "message": "Unknown account"}, 400)
                return
            settings["accounts"] = [a for a in accounts if a.get("id") != aid]
            save_settings(settings)
            active_token = ""
            for path in self._itch_candidates():
                if os.path.isfile(path):
                    try:
                        with open(path) as f:
                            active_token = f.read().strip()
                        if active_token:
                            break
                    except Exception:
                        pass
            if active_token and active_token == removed.get("token", ""):
                for path in self._itch_candidates():
                    secure.remove_token_file(path)
                self.__class__.fixer_status["token"] = ""
                self.__class__.fixer_status["logged_in"] = False
                self.__class__.fixer_status["username"] = ""
                self.__class__.fixer_status["avatar_url"] = ""
                with self.__class__.fixer_merge_lock:
                    self.__class__.fixer_merge = {}
            self._send_json({"ok": True, "accounts": secure.public_accounts(settings["accounts"])})

        elif parsed.path == "/api/launcher/update":
            self._send_json(self._launcher_install())

        elif parsed.path.startswith("/api/mods/install"):
            mod_id = parsed.path.rsplit("/", 1)[-1]
            self._send_json(self._install_mod(mod_id))

        elif parsed.path.startswith("/api/mods/remove"):
            mod_id = parsed.path.rsplit("/", 1)[-1]
            self._send_json(self._remove_mod(mod_id))

        else:
            self._send_json({"error": "unknown endpoint"}, 404)

    def _get_wine_version(self):
        try:
            result = subprocess.run(["wine", "--version"], capture_output=True, text=True, timeout=5)
            return result.stdout.strip() or "wine"
        except:
            return ""

    def _local_action_allowed(self):
        if self.headers.get("X-Rigby-Request") != "1":
            return False
        origin = self.headers.get("Origin") or self.headers.get("Referer") or ""
        if origin:
            host = urllib.parse.urlparse(origin).hostname
            if host not in ("127.0.0.1", "localhost", "::1"):
                return False
        return True

    def _refresh_fixer_account_worker(self):
        try:
            self._check_existing_fixer_token()
            self._refresh_fixer_account()
        finally:
            self.__class__.fixer_account_busy = False

    def _refresh_fixer_account(self):
        status = self.__class__.fixer_status
        token = status.get("token", "")
        info = {"among_us": "", "platforms": [], "eos_error": ""}
        if not status.get("logged_in") or not token:
            status.update(info)
            return status
        try:
            eos = _eos_auth("itchio", token)
        except Exception as exc:
            if status.get("token") == token:
                info["eos_error"] = _eos_error_message(exc)
                status.update(info)
            return status
        name = _eos_fetch_username(eos)
        if name:
            info["among_us"] = name
        try:
            primary = _eos_query_primary(eos)
            info["platforms"] = [_eos_platform_label(p) for p in (primary.get("platforms") or [])]
        except Exception as exc:
            if "(404)" not in str(exc):
                info["eos_error"] = _eos_error_message(exc)
        if status.get("token") == token:
            status.update(info)
        return status

    def _fixer_merge_prepare(self, raw):
        if self.__class__.fixer_busy:
            return {"ok": False, "message": "Another fixer action is already running."}
        itch_token = self.__class__.fixer_status.get("token", "")
        if not self.__class__.fixer_status.get("logged_in") or not itch_token:
            return {"ok": False, "message": "Login with the fixer first."}
        try:
            parsed = _parse_fixer_credentials(raw)
        except ValueError as exc:
            return {"ok": False, "message": str(exc)}
        if parsed["store"] == "itchio":
            return {"ok": False, "message": "That's an itch.io link. Paste your main account here "
                                             "(Steam, Epic, Microsoft, Google Play or Apple), not itch.io."}
        with self.__class__.fixer_merge_lock:
            self.__class__.fixer_merge = {}
        self.__class__.fixer_busy = True
        try:
            itch_eos = _eos_auth("itchio", itch_token)
            extra = {}
            if parsed["name"]:
                extra["name"] = parsed["name"]
            if parsed["userhash"]:
                extra["userhash"] = parsed["userhash"]
            store = parsed["store"]
            if store is None:
                store = _detect_fixer_store(parsed["token"], extra or None)
                if store == "itchio":
                    return {"ok": False, "message": "That looks like an itch.io token. Paste your main account "
                                                    "here (Steam, Epic, Microsoft, Google Play or Apple), not itch.io."}
            main_eos = _eos_auth(store, parsed["token"], extra or None)
            main_data = _eos_query_primary(main_eos)
            if "itchio" in (main_data.get("platforms") or []):
                return {"ok": False, "message": "Your itch.io account is already merged into that account."}
            _eos_query_secondary(itch_eos, main_data.get("puid"))
            main_label = _eos_platform_label(main_data.get("platform") or store)
            summary = main_label + " (main, keeps everything)\n\u2193\nitch.io (receives the data)"
            confirm_id = secrets.token_urlsafe(18)
            with self.__class__.fixer_merge_lock:
                self.__class__.fixer_merge = {
                    "id": confirm_id,
                    "created": time.time(),
                    "primary": main_eos,
                    "secondary": itch_eos,
                    "secondary_platform_token": itch_token,
                    "summary": summary,
                }
            return {"ok": True, "confirm_id": confirm_id, "summary": summary}
        except Exception as exc:
            return {"ok": False, "message": _eos_error_message(exc)}
        finally:
            self.__class__.fixer_busy = False

    def _fixer_merge_confirm(self, confirm_id):
        with self.__class__.fixer_merge_lock:
            pending = dict(self.__class__.fixer_merge)
            if not pending or not confirm_id or pending.get("id") != confirm_id:
                return {"ok": False, "message": "That merge confirmation expired. Start again."}
            if time.time() - pending.get("created", 0) > 600:
                self.__class__.fixer_merge = {}
                return {"ok": False, "message": "That merge confirmation expired. Start again."}
            if self.__class__.fixer_busy:
                return {"ok": False, "message": "Another fixer action is already running."}
            self.__class__.fixer_busy = True
            self.__class__.fixer_merge = {}
        try:
            result = _eos_merge(pending["primary"], pending["secondary"], "itchio",
                                pending["secondary_platform_token"])
            if "Success" not in str(result):
                return {"ok": False, "message": "Unexpected response: " + str(result)[:160]}
            return {"ok": True, "message": "Merged! Restart Among Us and your main account's progress, "
                                           "stars and cosmetics will be on itch.io."}
        except Exception as exc:
            return {"ok": False, "message": _eos_error_message(exc)}
        finally:
            self.__class__.fixer_busy = False
            with self.__class__.fixer_merge_lock:
                self.__class__.fixer_merge = {}

    def _fixer_merge_cancel(self, confirm_id):
        with self.__class__.fixer_merge_lock:
            if not confirm_id or self.__class__.fixer_merge.get("id") == confirm_id:
                self.__class__.fixer_merge = {}
        return {"ok": True}

    def _fixer_unlink(self):
        if self.__class__.fixer_busy:
            return {"ok": False, "message": "Another fixer action is already running."}
        token = self.__class__.fixer_status.get("token", "")
        if not self.__class__.fixer_status.get("logged_in") or not token:
            return {"ok": False, "message": "Login with the fixer first."}
        with self.__class__.fixer_merge_lock:
            self.__class__.fixer_merge = {}
        self.__class__.fixer_busy = True
        try:
            eos = _eos_auth("itchio", token)
            _eos_unlink(eos)
            self.__class__.fixer_status.update({"among_us": "", "platforms": [], "eos_error": ""})
            return {"ok": True, "message": "Unlinked! The itch.io side is gone. Launch Among Us to create "
                                           "a fresh account, then merge again if needed."}
        except Exception as exc:
            return {"ok": False, "message": _eos_error_message(exc)}
        finally:
            self.__class__.fixer_busy = False

    def _detect_fixer_dir(self):
        custom = settings.get("fixer_custom_dir", "")
        if custom and os.path.isdir(custom):
            return custom
        return detect_game_dir()

    def _fixer_target_dir(self):
        if sys.platform == "win32":
            return os.path.join(os.environ.get("USERPROFILE", HOME),
                                "AppData", "LocalLow", "Innersloth", "Among Us")
        wine_prefix = settings.get("wine_prefix", "") or os.path.join(HOME, ".wine-au")
        user = os.environ.get("USER", "user")
        return os.path.join(wine_prefix, "drive_c", "users", user, "AppData", "LocalLow", "Innersloth", "Among Us")

    def _itch_candidates(self):
        paths = [os.path.join(self._fixer_target_dir(), "itch")]
        game_dir = detect_game_dir()
        if game_dir:
            paths.append(os.path.join(game_dir, "itch"))
        custom_dir = settings.get("fixer_custom_dir", "")
        if custom_dir:
            paths.append(os.path.join(custom_dir, "itch"))
        return paths

    def _check_existing_fixer_token(self):
        for f in self._itch_candidates():
            if os.path.isfile(f):
                try:
                    secure.harden_token_file(f)
                    with open(f) as fh:
                        token = fh.read().strip()
                    if token:
                        if self.__class__.fixer_status.get("token") != token:
                            self.__class__.fixer_status.update({"among_us": "", "platforms": [], "eos_error": ""})
                            with self.__class__.fixer_merge_lock:
                                self.__class__.fixer_merge = {}
                        self.__class__.fixer_status["logged_in"] = True
                        self.__class__.fixer_status["token"] = token
                        user = _itch_profile(token)
                        if user:
                            username = user.get("username") or user.get("display_name") or "User"
                            avatar = user.get("cover_url") or user.get("avatar_url") or ""
                            self.__class__.fixer_status["username"] = username
                            self.__class__.fixer_status["avatar_url"] = avatar
                            accounts = settings.get("accounts", [])
                            changed = False
                            for acc in accounts:
                                if acc.get("token") == token and (acc.get("username") != username or acc.get("avatar_url", "") != avatar):
                                    acc["username"] = username
                                    acc["avatar_url"] = avatar
                                    changed = True
                            if changed:
                                save_settings(settings)
                        return
                except:
                    pass
        self.__class__.fixer_status["logged_in"] = False
        self.__class__.fixer_status["username"] = ""
        self.__class__.fixer_status["avatar_url"] = ""
        self.__class__.fixer_status.update({"among_us": "", "platforms": [], "eos_error": ""})

    def _save_token_to_dir(self, custom_dir):
        if not custom_dir:
            return None
        token = self.__class__.fixer_status.get("token", "")
        if not token:
            return None
        secure.write_token_file(os.path.join(custom_dir, "itch"), token)
        return token

    def _run_oauth_fixer(self):
        oauth = OAuthServer()
        try:
            auth_url = f"https://itch.io/user/oauth?client_id={ITCH_CLIENT_ID}&scope=profile:me&redirect_uri=http://127.0.0.1:{OAUTH_PORT}&response_type=token"
            webbrowser.open(auth_url)
            oauth.start()
            token = oauth.token
            if token:
                self.__class__.fixer_status["token"] = token
                target_dir = self._fixer_target_dir()
                secure.write_token_file(os.path.join(target_dir, "itch"), token)
                self._check_existing_fixer_token()
                username = self.__class__.fixer_status.get("username", "User")
                avatar_url = self.__class__.fixer_status.get("avatar_url", "")
                accounts = list(settings.get("accounts", []))
                idx = next((i for i, a in enumerate(accounts) if a.get("token", "") == token), None)
                if idx is None:
                    idx = next((i for i, a in enumerate(accounts) if a.get("username", "") == username), None)
                if idx is not None:
                    accounts[idx]["token"] = token
                    accounts[idx]["avatar_url"] = avatar_url
                    accounts[idx]["username"] = username
                    if not accounts[idx].get("id"):
                        accounts[idx]["id"] = secure.account_id()
                else:
                    accounts.append({"id": secure.account_id(), "token": token,
                                     "username": username, "avatar_url": avatar_url})
                settings["accounts"] = accounts
                save_settings(settings)
        finally:
            oauth.stop()
            self.__class__.fixer_busy = False

    def _run_account_add(self):
        oauth = OAuthServer()
        try:
            auth_url = f"https://itch.io/user/oauth?client_id={ITCH_CLIENT_ID}&scope=profile:me&redirect_uri=http://127.0.0.1:{OAUTH_PORT}&response_type=token"
            webbrowser.open(auth_url)
            oauth.start()
            token = oauth.token
            if not token:
                return
            username = "User"
            avatar_url = ""
            u = _itch_profile(token)
            if u:
                username = u.get("username") or u.get("display_name") or "User"
                avatar_url = u.get("cover_url") or u.get("avatar_url") or ""
            accounts = list(settings.get("accounts", []))
            accounts.append({"id": secure.account_id(), "token": token,
                             "username": username, "avatar_url": avatar_url})
            settings["accounts"] = accounts
            save_settings(settings)
            target_dir = self._fixer_target_dir()
            secure.write_token_file(os.path.join(target_dir, "itch"), token)
            self.__class__.fixer_status["token"] = token
            self.__class__.fixer_status["username"] = username
            self.__class__.fixer_status["avatar_url"] = avatar_url
            self.__class__.fixer_status["logged_in"] = True
        finally:
            oauth.stop()
            self.__class__.fixer_busy = False

    def _check_latest_release(self):
        global latest_release_tag
        if latest_release_tag is not None:
            return
        try:
            import requests
            r = requests.get("https://api.github.com/repos/jogamerforgames2021/AmongUsLauncherNew/releases/latest",
                             timeout=10, headers={"User-Agent": USER_AGENT})
            if r.status_code == 200:
                latest_release_tag = r.json().get("tag_name", "")
            else:
                latest_release_tag = ""
        except Exception:
            latest_release_tag = ""

    def _pkg_type(self):
        if sys.platform == "win32":
            return "exe"
        if os.environ.get("APPIMAGE"):
            return "appimage"
        if shutil.which("dpkg-deb"):
            return "deb"
        return "arch"

    def _version_key(self, v):
        raw = str(v).strip().lstrip("vV")
        base, _, revision = raw.partition("-")

        def number(part):
            digits = ""
            for ch in part:
                if ch.isdigit():
                    digits += ch
                else:
                    break
            return int(digits) if digits else 0

        return (tuple(number(part) for part in base.split(".")), number(revision))

    def _asset_version(self, name, pkg):
        if pkg == "arch":
            match = re.search(r"rigby-launcher-(.+?)-(?:any|x86_64)\.pkg\.tar\.", name or "")
        elif pkg == "deb":
            match = re.search(r"rigby-launcher_+(.+?)_(?:all|amd64|any)\.deb$", name or "")
        elif pkg == "appimage":
            match = re.search(r"rigby-launcher-(.+?)-(?:x86_64|aarch64)\.AppImage$", name or "")
        else:
            match = None
        return match.group(1) if match else ""

    def _installed_launcher_version(self):
        local_root = os.path.join(HOME, ".local", "share", "rigby-launcher")
        module_path = os.path.abspath(__file__)
        appdir = os.environ.get("APPDIR", "")
        markers = []
        if module_path == local_root or module_path.startswith(local_root + os.sep):
            markers.append(os.path.join(local_root, "VERSION"))
        if appdir:
            markers.append(os.path.join(appdir, "usr", "share", "rigby-launcher", "VERSION"))
        for marker in markers:
            try:
                with open(marker, encoding="utf-8") as f:
                    version = f.read().strip()
                if version:
                    return version
            except Exception:
                pass
        pkg = self._pkg_type()
        try:
            if pkg == "arch" and shutil.which("pacman"):
                out = subprocess.run(["pacman", "-Q", "rigby-launcher"], capture_output=True, text=True, timeout=5)
                if out.returncode == 0:
                    return out.stdout.split()[-1]
            elif pkg == "deb" and shutil.which("dpkg-query"):
                out = subprocess.run(["dpkg-query", "-W", "-f=${Version}", "rigby-launcher"], capture_output=True, text=True, timeout=5)
                if out.returncode == 0 and out.stdout.strip():
                    return out.stdout.strip()
        except Exception:
            pass
        return LAUNCHER_VERSION

    def _launcher_latest(self):
        pkg = self._pkg_type()
        current = self._installed_launcher_version()
        result = {"available": False, "pkg_type": pkg, "current_version": current,
                  "latest_version": None, "asset_name": None, "download_url": None}
        try:
            import requests
            r = requests.get(f"https://api.github.com/repos/{LAUNCHER_REPO}/releases/latest", timeout=10, headers={"User-Agent": USER_AGENT})
            if r.status_code != 200:
                return result
            rel = r.json()
            tag = rel.get("tag_name", "")
            tag_version = tag.split("_", 1)[-1] if "_" in tag else tag
            suffix_map = {"deb": ".deb", "arch": ".pkg.tar.zst", "exe": ".exe", "appimage": ".AppImage"}
            suffix = suffix_map.get(pkg, "")
            asset = None
            if suffix:
                asset = next((a for a in rel.get("assets", []) if a["name"].endswith(suffix)), None)
            asset_version = self._asset_version(asset["name"], pkg) if asset else ""
            latest = asset_version or tag_version
            result["latest_version"] = latest
            if asset:
                result["asset_name"] = asset["name"]
                result["download_url"] = asset["browser_download_url"]
                if self._version_key(latest) > self._version_key(current):
                    result["available"] = True
        except Exception:
            pass
        return result

    def _copy_tree(self, src, dst):
        for root, dirs, files in os.walk(src):
            rel = os.path.relpath(root, src)
            target = dst if rel == "." else os.path.join(dst, rel)
            os.makedirs(target, exist_ok=True)
            for f in files:
                shutil.copy2(os.path.join(root, f), os.path.join(target, f))

    def _write_local_launcher_entry(self, binp):
        desktop_dir = os.path.join(HOME, ".local", "share", "applications")
        os.makedirs(desktop_dir, exist_ok=True)
        entry = os.path.join(desktop_dir, "rigby-launcher.desktop")
        with open(entry, "w", encoding="utf-8") as f:
            f.write("[Desktop Entry]\n")
            f.write("Name=Rigby Launcher\n")
            f.write("Comment=Launch and manage Among Us\n")
            f.write('Exec="%s"\n' % binp)
            f.write('TryExec="%s"\n' % binp)
            f.write("Icon=rigby-launcher\n")
            f.write("Terminal=false\n")
            f.write("Type=Application\n")
            f.write("Categories=Game;\n")

    def _install_local_launcher(self, src_usr, version):
        local = os.path.join(HOME, ".local")
        share = os.path.join(local, "share", "rigby-launcher")
        binp = os.path.join(local, "bin", "rigby-launcher")
        self._copy_tree(src_usr, local)
        os.makedirs(os.path.dirname(binp), exist_ok=True)
        with open(binp, "w") as bf:
            bf.write("#!/bin/sh\nexec env PYTHONPATH=\"" + share + "\" python3 -m rigby_launcher \"$@\"\n")
        os.chmod(binp, 0o755)
        if version:
            os.makedirs(share, exist_ok=True)
            with open(os.path.join(share, "VERSION"), "w", encoding="utf-8") as f:
                f.write(str(version).strip() + "\n")
        self._write_local_launcher_entry(binp)

    def _launcher_install(self):
        info = self._launcher_latest()
        if not info.get("download_url"):
            return {"ok": False, "message": "No launcher update available or no package for your system."}
        import requests
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix="_" + (info.get("asset_name") or ".bin"))
        staging = tempfile.mkdtemp(prefix="rigby-update-")
        try:
            ok, msg = _download(info["download_url"], tmp.name)
            if not ok:
                return {"ok": False, "message": "Launcher download failed: " + (msg or "network error. Check your connection and the GitHub release.")}
            tmp.close()
            if info["pkg_type"] == "appimage":
                target = os.environ.get("APPIMAGE", "")
                if not target or not os.path.isfile(target):
                    return {"ok": False, "message": "Could not locate the running AppImage. Download the latest AppImage from GitHub Releases."}
                if not os.access(os.path.dirname(target), os.W_OK):
                    return {"ok": False, "message": "The AppImage folder is not writable. Download the latest AppImage from GitHub Releases and replace it manually."}
                new_path = target + ".new"
                try:
                    shutil.copy2(tmp.name, new_path)
                    os.chmod(new_path, 0o755)
                    os.replace(new_path, target)
                except Exception as e:
                    try:
                        os.unlink(new_path)
                    except Exception:
                        pass
                    return {"ok": False, "message": "AppImage update failed: " + str(e)[:200]}
                return {"ok": True, "message": f"Updated to {info.get('latest_version')}. Restart Rigby Launcher to use the new build.", "version": info.get("latest_version")}
            if info["pkg_type"] == "arch":
                rc = subprocess.run(["tar", "-xf", tmp.name, "-C", staging], capture_output=True, text=True, timeout=180)
            elif info["pkg_type"] == "deb":
                if not shutil.which("dpkg-deb"):
                    return {"ok": False, "message": "dpkg-deb is not installed; cannot extract the .deb. Install dpkg-deb or run: sudo dpkg -i <file>.deb"}
                rc = subprocess.run(["dpkg-deb", "-x", tmp.name, staging], capture_output=True, text=True, timeout=180)
            else:
                return {"ok": True, "message": "Download the Windows .exe from the GitHub releases and install it manually."}
            if rc.returncode != 0:
                return {"ok": False, "message": "Extraction failed: " + (rc.stderr or rc.stdout or "unknown error").strip()[:300]}
            src_usr = os.path.join(staging, "usr")
            if not os.path.isdir(src_usr):
                return {"ok": False, "message": "Extracted archive has no /usr tree."}
            if os.access("/usr", os.W_OK):
                self._copy_tree(src_usr, "/usr")
                binp = os.path.join("/usr", "bin", "rigby-launcher")
                if os.path.exists(binp):
                    os.chmod(binp, 0o755)
                return {"ok": True, "message": f"Updated to {info.get('latest_version')}. Restart Rigby Launcher to use the new build.", "version": info.get("latest_version")}
            self._install_local_launcher(src_usr, info.get("latest_version"))
            return {"ok": True, "message": f"Updated to {info.get('latest_version')}. Restart Rigby Launcher to use the new build.", "version": info.get("latest_version")}
        except Exception as e:
            return {"ok": False, "message": f"Update failed: {e}"}
        finally:
            try:
                os.unlink(tmp.name)
            except Exception:
                pass
            shutil.rmtree(staging, ignore_errors=True)

    def _download_game(self):
        if self.__class__.game_download_progress["downloading"]:
            return
        self.__class__.game_download_progress["downloading"] = True
        self.__class__.game_download_progress["progress"] = 0
        self.__class__.game_download_progress["extracting"] = False
        try:
            import requests
            url = RELEASES.get(selected_version)
            if not url:
                raise RuntimeError(f"No download URL for version {selected_version}")
            install_dir = _version_folder(selected_version)
            os.makedirs(install_dir, exist_ok=True)
            zip_path = os.path.join(tempfile.gettempdir(), "among-us-app.zip")
            response = _http_get(url, stream=True, timeout=(15, 180))
            response.raise_for_status()
            total = int(response.headers.get("content-length", 0))
            downloaded = 0
            last_bytes = 0
            last_t = time.time()
            self.__class__.game_download_progress["total"] = total
            self.__class__.game_download_progress["bytes"] = 0
            self.__class__.game_download_progress["speed"] = 0
            with open(zip_path, "wb") as f:
                for chunk in response.iter_content(chunk_size=8192):
                    f.write(chunk)
                    downloaded += len(chunk)
                    now = time.time()
                    if now - last_t >= 0.25:
                        self.__class__.game_download_progress["speed"] = int((downloaded - last_bytes) / (now - last_t))
                        last_bytes = downloaded
                        last_t = now
                    if total:
                        self.__class__.game_download_progress["progress"] = int(downloaded / total * 100)
                    self.__class__.game_download_progress["bytes"] = downloaded
            self.__class__.game_download_progress["speed"] = 0
            self.__class__.game_download_progress["extracting"] = True
            with zipfile.ZipFile(zip_path, "r") as zf:
                total_files = len(zf.namelist())
                for i, name in enumerate(zf.namelist()):
                    zf.extract(name, install_dir)
                    self.__class__.game_download_progress["progress"] = int((i + 1) / total_files * 100)
            os.unlink(zip_path)
            game_dir = install_dir
            if not os.path.exists(os.path.join(game_dir, "Among Us.exe")):
                for root, dirs, files in os.walk(install_dir):
                    if "Among Us.exe" in files:
                        game_dir = root
                        break
            settings["game_dir"] = game_dir
            settings["installed_version"] = selected_version
            iv = settings.get("installed_versions", [])
            if selected_version not in iv:
                iv.append(selected_version)
            settings["installed_versions"] = iv
            save_settings(settings)
        except Exception as e:
            self.__class__.game_download_progress["error"] = str(e)
        finally:
            self.__class__.game_download_progress["downloading"] = False
            self.__class__.game_download_progress["extracting"] = False

    def _bepinex_dir(self):
        game_dir = detect_game_dir() or ""
        if not game_dir:
            return None, ""
        return os.path.join(game_dir, "BepInEx"), game_dir

    def _installed_mods(self):
        return list(settings.get("installed_mods", []))

    def _exe_arch(self, game_dir):
        """Return 'x86' or 'x64' from Among Us.exe's PE optional-header magic."""
        arch = "x86"
        exe_path = os.path.join(game_dir, "Among Us.exe")
        try:
            with open(exe_path, "rb") as ef:
                if ef.read(2) == b"MZ":
                    ef.seek(0x3C)
                    pe = int.from_bytes(ef.read(4), "little")
                    ef.seek(pe)
                    if ef.read(4) == b"PE\x00\x00":
                        ef.seek(pe + 24)
                        magic = int.from_bytes(ef.read(2), "little")
                        arch = "x64" if magic == 0x20B else "x86"
        except Exception:
            pass
        return arch

    def _install_bepinex(self, bepinex_url=None, version=None):
        bdir, game_dir = self._bepinex_dir()
        if not game_dir:
            return {"ok": False, "message": "Game directory not found. Install the game first."}
        if os.path.isdir(bdir):
            shutil.rmtree(bdir, ignore_errors=True)
        for f in ("winhttp.dll", "doorstop_config.ini", ".doorstop_version"):
            p = os.path.join(game_dir, f)
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass
        dotnet_dir = os.path.join(game_dir, "dotnet")
        if os.path.isdir(dotnet_dir):
            shutil.rmtree(dotnet_dir, ignore_errors=True)
        try:
            import requests
            if bepinex_url:
                zip_path = os.path.join(tempfile.gettempdir(), "bepinex.zip")
                ok, msg = _download(bepinex_url, zip_path)
                if not ok:
                    return {"ok": False, "message": "BepInEx download failed: " + (msg or "network error. Check your connection.")}
                with zipfile.ZipFile(zip_path, "r") as zf:
                    zf.extractall(game_dir)
                os.unlink(zip_path)
                if version:
                    try:
                        os.makedirs(bdir, exist_ok=True)
                        with open(os.path.join(bdir, ".rigby_bepinex_version"), "w") as vf:
                            vf.write(version)
                    except Exception:
                        pass
                return {"ok": True, "message": "BepInEx installed"}
            r = _http_get(f"https://api.github.com/repos/{BEPINEX_REPO}/releases?per_page=40", timeout=(10, 60))
            if r.status_code != 200:
                return {"ok": False, "message": "Could not reach BepInEx releases."}
            rels = r.json()
            rel = next((x for x in rels if x.get("tag_name", "").startswith("v6.")), None)
            if not rel:
                rel = next((x for x in rels if not x.get("prerelease", False)), None)
            all_assets = rel.get("assets", []) if rel else []
            arch = "x86"
            exe_path = os.path.join(game_dir, "Among Us.exe")
            try:
                with open(exe_path, "rb") as ef:
                    if ef.read(2) == b"MZ":
                        ef.seek(0x3C)
                        pe = int.from_bytes(ef.read(4), "little")
                        ef.seek(pe)
                        if ef.read(4) == b"PE\x00\x00":
                            ef.seek(pe + 24)
                            magic = int.from_bytes(ef.read(2), "little")
                            arch = "x64" if magic == 0x20B else "x86"
            except Exception:
                pass
            target = "Unity.IL2CPP-win-" + arch
            asset = next((a for a in all_assets if target in a["name"] and a["name"].endswith(".zip")), None)
            if not asset:
                asset = next((a for a in all_assets if "Unity.IL2CPP" in a["name"] and a["name"].endswith(".zip")), None)
            if not asset:
                return {"ok": False, "message": "No BepInEx 6 Il2CPP Windows package for arch %s found." % arch}
            zip_path = os.path.join(tempfile.gettempdir(), "bepinex.zip")
            ok, msg = _download(asset["browser_download_url"], zip_path)
            if not ok:
                return {"ok": False, "message": "BepInEx download failed: " + (msg or "network error. Check your connection.")}
            with zipfile.ZipFile(zip_path, "r") as zf:
                zf.extractall(game_dir)
            os.unlink(zip_path)
            return {"ok": True, "message": "BepInEx installed"}
        except Exception as e:
            return {"ok": False, "message": "BepInEx install failed: " + str(e)}

    def _install_mod(self, mod_id):
        mod = next((m for m in MODS if m["id"] == mod_id), None)
        if not mod:
            return {"ok": False, "message": "Mod not found."}
        url = mod.get("url", "")
        placeholder = ("example.com" in url) or (not url.startswith("http"))
        if placeholder:
            installed = list(settings.get("installed_mods", []))
            if mod["id"] not in [m.get("id") for m in installed]:
                installed.append({"id": mod["id"], "name": mod["name"], "version": mod["version"]})
                settings["installed_mods"] = installed
                save_settings(settings)
            return {"ok": True, "message": "Installed " + mod["name"] + " (placeholder)"}
        bdir, game_dir = self._bepinex_dir()
        if not game_dir:
            return {"ok": False, "message": "Game directory not found. Install the game first."}
        spec = mod.get("bepinex")
        if spec:
            marker = os.path.join(bdir, ".rigby_bepinex_version")
            cur = (open(marker).read().strip() if os.path.isfile(marker) else "")
            need = spec.get("version", "")
            if cur != need:
                arch = self._exe_arch(game_dir)
                url_be = spec.get("win_" + arch)
                if not url_be:
                    return {"ok": False, "message": "No BepInEx build for arch %s" % arch}
                br = self._install_bepinex(url_be, version=need)
                if not br.get("ok"):
                    return br
                bdir, _ = self._bepinex_dir()
        elif not os.path.isdir(bdir):
            br = self._install_bepinex()
            if not br.get("ok"):
                return br
            bdir, _ = self._bepinex_dir()
        try:
            plugins_dir = os.path.join(bdir, "plugins")
            os.makedirs(plugins_dir, exist_ok=True)
            if url.lower().endswith(".dll"):
                dest = os.path.join(plugins_dir, os.path.basename(urllib.parse.urlsplit(url).path))
                ok, msg = _download(url, dest)
                if not ok:
                    if os.path.exists(dest):
                        os.unlink(dest)
                    return {"ok": False, "message": "Download failed for " + mod["name"] + ": " + (msg or "network error. Check your connection and the mod URL.")}
                if os.path.getsize(dest) == 0:
                    os.unlink(dest)
                    return {"ok": False, "message": "Downloaded " + mod["name"] + " but the file is empty. Check the mod URL."}
            else:
                zip_path = os.path.join(tempfile.gettempdir(), mod["id"] + ".zip")
                ok, msg = _download(url, zip_path)
                if not ok:
                    if os.path.exists(zip_path):
                        os.unlink(zip_path)
                    return {"ok": False, "message": "Download failed for " + mod["name"] + ": " + (msg or "network error. Check your connection and the mod URL.")}
                with zipfile.ZipFile(zip_path, "r") as zf:
                    for name in zf.namelist():
                        if name.lower().endswith(".dll"):
                            zf.extract(name, plugins_dir)
                os.unlink(zip_path)
            installed = list(settings.get("installed_mods", []))
            if mod["id"] not in [m.get("id") for m in installed]:
                installed.append({"id": mod["id"], "name": mod["name"], "version": mod["version"]})
                settings["installed_mods"] = installed
                save_settings(settings)
            return {"ok": True, "message": "Installed " + mod["name"]}
        except Exception as e:
            return {"ok": False, "message": "Install failed: " + str(e)}

    def _remove_mod(self, mod_id):
        installed = list(settings.get("installed_mods", []))
        before = len(installed)
        installed = [m for m in installed if m.get("id") != mod_id]
        if len(installed) == before:
            return {"ok": False, "message": "Mod was not installed."}
        settings["installed_mods"] = installed
        save_settings(settings)
        return {"ok": True, "message": "Removed mod"}

    def _launch_game(self):
        game_dir = detect_game_dir()
        if not game_dir:
            return _launch_error("R-1002", "Game not installed. Download it first.",
                                 ["No game directory was found.", "The selected version is not installed."])
        exe_path = os.path.join(game_dir, "Among Us.exe")
        if not os.path.exists(exe_path):
            return _launch_error("R-1002", "Among Us.exe not found in the game directory.",
                                 ["The game folder is incomplete.", "The game was moved or deleted."])
        if _au_game_procs(strict=True):
            return _launch_error("R-1010", "Game is already running.",
                                 ["Close Among Us first"])
        global _last_launch_ts
        now = time.time()
        if now - _last_launch_ts < 5.0:
            return _launch_error("R-1011", "The game is already launching. Wait a moment.",
                                 ["Previous launch is still starting"])
        with _launch_lock:
            if LAUNCH_STATE["status"] == "running":
                LAUNCH_STATE["status"] = "idle"
            if LAUNCH_STATE["status"] == "starting":
                return _launch_error("R-1011", "The game is already launching. Wait a moment.",
                                     ["Previous launch is still starting"])
            launch_id = str(int(time.time() * 1000))
            LAUNCH_STATE.update({
                "id": launch_id, "status": "starting", "pid": None, "pids": [],
                "started_at": now, "message": "Launching...", "code": "",
                "likely_causes": [], "details": "", "log_path": "",
            })
        _last_launch_ts = now
        threading.Thread(target=_launch_worker, args=(launch_id, game_dir, exe_path), daemon=True).start()
        return {"ok": True, "status": "starting", "launch_id": launch_id, "message": "Launching..."}


LOG_FILE = os.path.join(DATA_DIR, "server.log")

def log(msg):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(LOG_FILE, "a") as f:
            f.write(f"[{time.strftime('%H:%M:%S')}] {msg}\n")
    except:
        pass

os.makedirs(DATA_DIR, exist_ok=True)
