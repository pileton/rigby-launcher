import os
import re
import base64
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

EPIC_CLIENT_ID = os.environ.get("RIGBY_EPIC_CLIENT_ID", "34a02cf8f4414e29b15921876da36f9a")
EPIC_CLIENT_SECRET = os.environ.get("RIGBY_EPIC_CLIENT_SECRET", "daafbccc737745039dffe53d94fc76cf")
EPIC_DEVICE_AUTH_URL = "https://api.epicgames.dev/epic/oauth/v1/deviceAuthorization"
EPIC_TOKEN_URL = "https://api.epicgames.dev/epic/oauth/v1/token"
EPIC_USERINFO_URL = "https://api.epicgames.dev/epic/oauth/v2/userInfo"
EPIC_ACTIVATE_URL = "https://www.epicgames.com/activate"
EPIC_PROFILE_GRAPHQL_URL = "https://store.epicgames.com/graphql"
EPIC_PROFILE_QUERY = (
    "query playerProfile($epicAccountId: String!) { PlayerProfile { playerProfile(epicAccountId: $epicAccountId) { "
    "avatar { small medium large } } } }"
)
EPIC_AVATAR_TTL = 6 * 3600
EPIC_AVATAR_RETRY_TTL = 300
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
LAUNCHER_VERSION = "1.1"

RELEASES = {
    "19.1s": "https://github.com/RBLXShadowScripts/AULStorageUnit/releases/download/19.1s/app.zip",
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
SUPPORTED_GAME_VERSION = "19.1s"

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

selected_version = SUPPORTED_GAME_VERSION
latest_release_tag = None

LAUNCHER_REPO = "pileton/rigby-launcher"
LAUNCHER_VERSION = "1.1"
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
            for chunk in resp.iter_content(chunk_size=65536):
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
        "version": ["19.1s"],
        "categories": ["Menu"],
        "description": "Malum mod menu for Among Us (19.1s).",
        "image": "https://files.catbox.moe/sg12ea.png",
        "url": "https://github.com/scp222thj/MalumMenu/releases/download/v3.4.0/MalumMenu-3.4.0.dll",
        "bepinex": {
            "version": "6.0.0-be.785",
            "win_x86": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x86-6.0.0-be.785%2B6abdba4.zip",
            "win_x64": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.785%2B6abdba4.zip",
        },
    },
    {
        "id": "aunlocker",
        "name": "AUnlocker",
        "version": "19I",
        "categories": ["Cosmetics"],
        "description": "AUnlocker - unlocks all hats, pets, skins and visors locally. Compatible with game version 19I.",
        "image": "https://files.catbox.moe/dqmtno.png",
        "url": "https://github.com/astra1dev/AUnlocker/releases/download/v1.3.2/AUnlocker_v1.3.2.dll",
        "bepinex": {
            "version": "6.0.0-be.785",
            "win_x86": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x86-6.0.0-be.785%2B6abdba4.zip",
            "win_x64": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.785%2B6abdba4.zip",
        },
    },
    {
        "id": "nocturne",
        "name": "Nocturne Menu",
        "version": "19I",
        "categories": ["Menu"],
        "description": "Nocturne Menu for Among Us.",
        "image": "https://files.catbox.moe/ayrghi.png",
        "url": "https://files.catbox.moe/399iks.dll",
        "bepinex": {
            "version": "6.0.0-be.785",
            "win_x86": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x86-6.0.0-be.785%2B6abdba4.zip",
            "win_x64": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.785%2B6abdba4.zip",
        },
    },
    {
        "id": "nocturne-19.1s",
        "name": "Nocturne Menu",
        "version": "19.1s",
        "categories": ["Menu"],
        "description": "Nocturne Menu for Among Us (19.1s).",
        "image": "https://files.catbox.moe/ayrghi.png",
        "url": "https://files.catbox.moe/7tm85y.dll",
        "bepinex": {
            "version": "6.0.0-be.785",
            "win_x86": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x86-6.0.0-be.785%2B6abdba4.zip",
            "win_x64": "https://github.com/MrDiamond64/Hydra/releases/download/v2.2.0/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.785%2B6abdba4.zip",
        },
    },
]

ICON_CACHE_DIR = os.path.join(HOME, ".cache", "rigby-launcher", "icons")


def _icon_hash(url):
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]


_WINE_VERSION_CACHE = {}
_ITCH_PROFILE_CACHE = {"token": "", "user": {}, "at": 0.0}
_LAUNCHER_CACHE_LOCK = threading.Lock()
_LAUNCHER_INSTALLED_CACHE = {"pkg": "", "at": 0.0, "version": ""}
_LAUNCHER_RELEASE_CACHE = {"at": 0.0, "release": None}
LAUNCHER_CACHE_TTL = 300.0


def _clear_launcher_cache():
    with _LAUNCHER_CACHE_LOCK:
        _LAUNCHER_INSTALLED_CACHE.update(pkg="", at=0.0, version="")
        _LAUNCHER_RELEASE_CACHE.update(at=0.0, release=None)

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


EPIC_LOGIN = {
    "device_code": "",
    "user_code": "",
    "interval": 5,
    "expires_at": 0.0,
    "verification_uri": EPIC_ACTIVATE_URL,
}
_epic_login_lock = threading.Lock()
_epic_avatar_lock = threading.Lock()
_EPIC_AVATAR_STATE = {"checked": 0.0, "busy": False}


def _fetch_epic_avatar_url(account_id):
    """Read the real Epic profile picture URL for an Epic account id."""
    if not account_id:
        return ""
    payload = {"query": EPIC_PROFILE_QUERY, "variables": {"epicAccountId": account_id}}
    headers = {
        "User-Agent": ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
                       "Chrome/131.0.0.0 Safari/537.36"),
        "Accept": "application/json", "Content-Type": "application/json",
        "Accept-Language": "en-US,en;q=0.9",
        "Origin": "https://store.epicgames.com", "Referer": "https://store.epicgames.com/",
        "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "sec-ch-ua-mobile": "?0", "sec-ch-ua-platform": '"Linux"',
        "sec-fetch-dest": "empty", "sec-fetch-mode": "cors", "sec-fetch-site": "same-origin",
    }
    data = None
    try:
        import requests
        r = requests.post(EPIC_PROFILE_GRAPHQL_URL, headers=headers, json=payload, timeout=(8, 20))
        if r.status_code == 200:
            data = r.json()
    except Exception as exc:
        log("epic: avatar lookup failed: %s" % exc)
        return ""
    profile = (((data or {}).get("data") or {}).get("PlayerProfile") or {}).get("playerProfile") or {}
    avatar = profile.get("avatar") or {}
    for key in ("medium", "large", "small"):
        url = avatar.get(key) or ""
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            return url
    return ""


def _epic_avatar_needs_refresh(force=False):
    epic = settings.get("epic") or {}
    if not epic.get("account_id"):
        return False
    if force:
        return True
    age = time.time() - _EPIC_AVATAR_STATE["checked"]
    if epic.get("avatar_url"):
        return age > EPIC_AVATAR_TTL
    return age > EPIC_AVATAR_RETRY_TTL


def _refresh_epic_avatar(force=False):
    epic = settings.get("epic") or {}
    account_id = epic.get("account_id", "")
    if not account_id or not _epic_avatar_needs_refresh(force):
        return epic.get("avatar_url", "")
    with _epic_avatar_lock:
        if _EPIC_AVATAR_STATE["busy"]:
            return epic.get("avatar_url", "")
        _EPIC_AVATAR_STATE["busy"] = True
    try:
        url = _fetch_epic_avatar_url(account_id)
        if url:
            cur = settings.get("epic") or {}
            if cur.get("account_id") == account_id:
                cur["avatar_url"] = url
                settings["epic"] = cur
                save_settings(settings)
                log("epic: profile picture updated")
        return url or epic.get("avatar_url", "")
    except Exception as exc:
        log("epic: avatar update failed: %s" % exc)
        return epic.get("avatar_url", "")
    finally:
        _EPIC_AVATAR_STATE["checked"] = time.time()
        with _epic_avatar_lock:
            _EPIC_AVATAR_STATE["busy"] = False


def _trigger_epic_avatar_refresh(block=False, force=False):
    if not _epic_avatar_needs_refresh(force):
        return
    if block:
        _refresh_epic_avatar(force)
    else:
        threading.Thread(target=_refresh_epic_avatar, args=(force,), daemon=True).start()


def _epic_auth_headers():
    raw = (EPIC_CLIENT_ID + ":" + EPIC_CLIENT_SECRET).encode("utf-8")
    return {"Authorization": "Basic " + base64.b64encode(raw).decode("ascii"),
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json"}


def _epic_login_start():
    import requests
    try:
        r = requests.post(EPIC_DEVICE_AUTH_URL, headers=_epic_auth_headers(),
                          data={"client_id": EPIC_CLIENT_ID, "scope": "basic_profile"},
                          timeout=(10, 25))
        if r.status_code != 200:
            raise RuntimeError("Epic sign-in failed (%d): %s" % (r.status_code, r.text[:150]))
        data = r.json()
        device_code = data.get("device_code", "")
        user_code = data.get("user_code", "")
        if not device_code or not user_code:
            raise RuntimeError("Epic did not return a device code.")
        uri = (data.get("verification_uri_complete")
               or data.get("verification_uri") or EPIC_ACTIVATE_URL)
        interval = max(3, min(10, int(data.get("interval", 5))))
        with _epic_login_lock:
            EPIC_LOGIN.update({
                "device_code": device_code,
                "user_code": user_code,
                "interval": interval,
                "expires_at": time.time() + int(data.get("expires_in", 600)),
                "verification_uri": uri,
            })
        log("epic: device code issued (user code %s)" % user_code)
        opened = _epic_open_browser(uri)
        copied = _epic_copy_code(user_code)
        return {"ok": True, "user_code": user_code, "verification_uri": uri,
                "browser_opened": opened, "code_copied": copied, "interval": interval}
    except Exception as exc:
        return {"ok": False, "message": _eos_error_message(exc)}


def _epic_copy_code(code):
    """Put the device code on the desktop clipboard from the launcher process."""
    if not code:
        return False

    def do_copy():
        try:
            clip = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
            clip.set_text(code, -1)
            clip.store()
            log("epic: device code copied to clipboard")
        except Exception as e:
            log("epic: clipboard copy failed: %s" % e)
        return False

    try:
        import gi
        gi.require_version("Gtk", "3.0")
        gi.require_version("Gdk", "3.0")
        from gi.repository import Gtk, Gdk, GLib
        GLib.idle_add(do_copy)
        return True
    except Exception as e:
        log("epic: clipboard copy failed: %s" % e)
        return False


def _epic_open_browser(uri=None):
    if not uri:
        with _epic_login_lock:
            uri = EPIC_LOGIN.get("verification_uri", "")
    if not uri:
        return False
    try:
        return bool(webbrowser.open(uri))
    except Exception as e:
        log("epic: could not open browser: %s" % e)
        return False


def _epic_login_poll():
    import requests
    with _epic_login_lock:
        device_code = EPIC_LOGIN.get("device_code", "")
        expires_at = EPIC_LOGIN.get("expires_at", 0.0)
    if not device_code:
        return {"ok": False, "message": "No Epic sign-in is in progress."}
    if time.time() > expires_at:
        with _epic_login_lock:
            EPIC_LOGIN["device_code"] = ""
            EPIC_LOGIN["user_code"] = ""
        return {"ok": False, "message": "That Epic sign-in code expired. Start again."}
    try:
        r = requests.post(EPIC_TOKEN_URL, headers=_epic_auth_headers(),
                          data={"grant_type": "device_code", "device_code": device_code,
                                "client_id": EPIC_CLIENT_ID},
                          timeout=(10, 25))
        if r.status_code == 200:
            token = (r.json() or {}).get("access_token", "")
            if not token:
                raise RuntimeError("Epic returned an empty access token.")
            name = account_id = avatar_url = ""
            try:
                ui = requests.get(EPIC_USERINFO_URL,
                                  headers={"Authorization": "Bearer " + token}, timeout=10)
                if ui.status_code == 200:
                    info = ui.json() or {}
                    name = info.get("displayName") or info.get("preferred_username") or ""
                    account_id = info.get("sub") or info.get("account_id") or ""
                    picture = info.get("picture") or info.get("avatar_url") or info.get("avatar") or ""
                    if isinstance(picture, str) and picture.startswith(("http://", "https://")):
                        avatar_url = picture
            except Exception:
                pass
            with _epic_login_lock:
                EPIC_LOGIN["device_code"] = ""
                EPIC_LOGIN["user_code"] = ""
            settings["epic"] = {"token": token, "name": name, "account_id": account_id,
                                "avatar_url": avatar_url}
            save_settings(settings)
            if account_id:
                try:
                    _refresh_epic_avatar(force=True)
                except Exception:
                    pass
            log("epic: signed in as %s" % (name or account_id or "unknown"))
            return {"ok": True, "name": name, "account_id": account_id}
        payload = {}
        try:
            payload = r.json() or {}
        except Exception:
            pass
        err = str(payload.get("error", "") or "")
        if not err:
            err = str(payload.get("errorCode", "") or "").rsplit(".", 1)[-1]
        if not err and "pending" in str(payload.get("errorMessage", "")).lower():
            err = "authorization_pending"
        if err in ("authorization_pending", "slow_down"):
            return {"ok": False, "pending": True}
        msg = {
            "expired_token": "That Epic sign-in code expired. Start again.",
            "access_denied": "Epic sign-in was cancelled.",
            "invalid_grant": "That Epic sign-in code expired or was already used. Start again.",
            "invalid_client": "Epic rejected the launcher's sign-in client. Set "
                              "RIGBY_EPIC_CLIENT_ID / RIGBY_EPIC_CLIENT_SECRET to your own Epic client.",
        }.get(err, "Epic sign-in failed (%d): %s" % (r.status_code, r.text[:150]))
        log("epic: poll failed (%s): %s" % (err or r.status_code, r.text[:200]))
        with _epic_login_lock:
            EPIC_LOGIN["device_code"] = ""
            EPIC_LOGIN["user_code"] = ""
        return {"ok": False, "message": msg}
    except Exception as exc:
        log("epic: poll error: %s" % exc)
        return {"ok": False, "message": _eos_error_message(exc)}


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
        fallback = SUPPORTED_GAME_VERSION if SUPPORTED_GAME_VERSION in RELEASES else next(iter(RELEASES), SUPPORTED_GAME_VERSION)
        changed = fallback != selected_version
        selected_version = fallback
        if "settings" in globals() and settings.get("selected_version") != fallback:
            settings["selected_version"] = fallback
            changed = True
        if changed:
            _note_repair(["unknown selected version reset to " + fallback])
            if "settings" in globals():
                save_settings(settings)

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
    "auto_download": False,
    "auto_update": True,
    "auto_launch": False,
    "beta_watchdog": False,
    "beta_terminate": False,
    "beta_limit_launcher": False,
    "theme": "dark",
    "bg_style": "gradient_waves",
    "launch_delay": 5,
    "fixer_custom_dir": "",
    "installed_version": "",
    "installed_versions": [],
    "primary_version": "",
    "fixer_done": False,
    "accounts": [],
    "epic": {},
    "installed_mods": [],
    "selected_version": SUPPORTED_GAME_VERSION,
}

_SETTINGS_EXISTED = os.path.exists(SETTINGS_FILE)
_SETTINGS_LOCK = threading.RLock()
SETTINGS_REPAIRS = []
_VERSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$")


def _note_repair(repairs):
    if not repairs:
        return
    stamp = time.strftime("%H:%M:%S")
    seen = set()
    for msg in repairs:
        if not msg or msg in seen:
            continue
        seen.add(msg)
        SETTINGS_REPAIRS.append(stamp + " " + str(msg))
        try:
            log("self-repair: " + str(msg))
        except Exception:
            pass
    del SETTINGS_REPAIRS[:-20]


def _clean_text(value, default=""):
    if not isinstance(value, str):
        return default
    value = value.strip().replace("\x00", "")
    return value


def _prepare_raw_settings(raw):
    repairs = []
    if not isinstance(raw, dict):
        return None, ["settings file was not a JSON object; defaults restored"]
    data = dict(raw)
    accounts = data.get("accounts")
    if accounts is not None:
        if not isinstance(accounts, list):
            data["accounts"] = []
            repairs.append("accounts list was invalid; cleared")
        else:
            clean = []
            for acc in accounts:
                if not isinstance(acc, dict):
                    repairs.append("invalid account entry removed")
                    continue
                row = dict(acc)
                for key in ("id", "token", "username", "avatar_url"):
                    if key in row and not isinstance(row[key], str):
                        row[key] = ""
                        repairs.append("account " + key + " had an invalid type; cleared")
                clean.append(row)
            data["accounts"] = clean
    if "epic" in data and not isinstance(data.get("epic"), dict):
        data["epic"] = {}
        repairs.append("Epic account data was invalid; cleared")
    return data, repairs


def _sanitize_settings(raw):
    repairs = []
    if not isinstance(raw, dict):
        raw = {}
        repairs.append("settings data was invalid; defaults restored")
    out = {}
    game_dir = _clean_text(raw.get("game_dir"), "")
    if game_dir:
        expanded = os.path.expanduser(game_dir)
        if not os.path.isdir(expanded) or not os.path.isfile(os.path.join(expanded, "Among Us.exe")):
            game_dir = ""
            repairs.append("game folder was missing or invalid; cleared")
        elif expanded != game_dir:
            game_dir = expanded
            repairs.append("game folder path normalized")
    out["game_dir"] = game_dir
    wine_prefix = raw.get("wine_prefix", SETTINGS_DEFAULTS["wine_prefix"])
    if not isinstance(wine_prefix, str) or "\x00" in wine_prefix:
        wine_prefix = SETTINGS_DEFAULTS["wine_prefix"]
        repairs.append("Wine prefix path was invalid; reset to default")
    out["wine_prefix"] = wine_prefix.strip()
    wine_binary = raw.get("wine_binary", "wine")
    if not isinstance(wine_binary, str) or not wine_binary.strip() or "\x00" in wine_binary:
        wine_binary = "wine"
        repairs.append("Wine binary was invalid; reset to wine")
    else:
        wine_binary = wine_binary.strip()
        if wine_binary != "wine":
            expanded = os.path.expanduser(wine_binary)
            if os.sep in expanded or (os.altsep and os.altsep in expanded):
                if not (os.path.isfile(expanded) and os.access(expanded, os.X_OK)):
                    wine_binary = "wine"
                    repairs.append("configured Wine binary was not found; reset to wine")
                else:
                    wine_binary = expanded
            elif not shutil.which(wine_binary):
                wine_binary = "wine"
                repairs.append("configured Wine binary was not found; reset to wine")
    out["wine_binary"] = wine_binary
    bool_keys = ("auto_download", "auto_update", "auto_launch", "beta_watchdog", "beta_terminate", "beta_limit_launcher", "fixer_done")
    for key in bool_keys:
        default = SETTINGS_DEFAULTS[key]
        if key not in raw:
            out[key] = default
        elif isinstance(raw.get(key), bool):
            out[key] = raw[key]
        else:
            out[key] = default
            repairs.append(key.replace("_", " ") + " value was invalid; reset")
    theme = raw.get("theme", "dark")
    if not isinstance(theme, str):
        theme = "dark"
        repairs.append("theme was invalid; reset to dark")
    else:
        theme = theme.strip().lower()
        if theme not in ("dark", "white", "red", "blue"):
            theme = "dark"
            repairs.append("unknown theme reset to dark")
    out["theme"] = theme
    bg_style = raw.get("bg_style", "gradient_waves")
    if not isinstance(bg_style, str) or bg_style != "gradient_waves":
        bg_style = "gradient_waves"
        repairs.append("background style reset")
    out["bg_style"] = bg_style
    delay = raw.get("launch_delay", 5)
    try:
        if isinstance(delay, bool):
            raise ValueError
        delay = int(round(float(delay)))
        if not (0 <= delay <= 30):
            raise ValueError
    except Exception:
        delay = 5
        repairs.append("launch delay was invalid; reset to 5")
    out["launch_delay"] = delay
    fixer_dir = _clean_text(raw.get("fixer_custom_dir"), "")
    if fixer_dir and not os.path.isdir(os.path.expanduser(fixer_dir)):
        fixer_dir = ""
        repairs.append("custom token folder was missing; cleared")
    out["fixer_custom_dir"] = fixer_dir
    installed_version = raw.get("installed_version", "")
    if not isinstance(installed_version, str):
        installed_version = ""
        repairs.append("installed game version was invalid; cleared")
    else:
        installed_version = installed_version.strip()
        if installed_version and not _VERSION_RE.match(installed_version):
            installed_version = ""
            repairs.append("installed game version was invalid; cleared")
    out["installed_version"] = installed_version
    selected_version = raw.get("selected_version", SUPPORTED_GAME_VERSION)
    if not isinstance(selected_version, str) or not _VERSION_RE.match(selected_version.strip()):
        selected_version = SUPPORTED_GAME_VERSION
        repairs.append("selected game version was invalid; reset to " + SUPPORTED_GAME_VERSION)
    else:
        selected_version = selected_version.strip()
    out["selected_version"] = selected_version
    installed_versions = raw.get("installed_versions", [])
    clean_versions = []
    if not isinstance(installed_versions, list):
        installed_versions = []
        repairs.append("installed versions list was invalid; cleared")
    for item in installed_versions:
        if isinstance(item, str) and _VERSION_RE.match(item.strip()):
            value = item.strip()
            if value not in clean_versions:
                clean_versions.append(value)
        else:
            repairs.append("invalid installed version entry removed")
    out["installed_versions"] = clean_versions
    primary = raw.get("primary_version", "")
    if not isinstance(primary, str) or (primary.strip() and not _VERSION_RE.match(primary.strip())):
        primary = ""
        repairs.append("primary game version was invalid; cleared")
    out["primary_version"] = primary.strip() if isinstance(primary, str) else ""
    accounts = raw.get("accounts", [])
    clean_accounts = []
    seen_ids = set()
    if not isinstance(accounts, list):
        accounts = []
        repairs.append("accounts list was invalid; cleared")
    for acc in accounts:
        if not isinstance(acc, dict):
            repairs.append("invalid account entry removed")
            continue
        row = {k: v for k, v in acc.items() if isinstance(k, str) and (isinstance(v, (str, bool, int, float)) or v is None)}
        for key in ("id", "token", "username", "avatar_url"):
            if key in row and not isinstance(row[key], str):
                row[key] = ""
                repairs.append("account " + key + " had an invalid type; cleared")
        aid = _clean_text(row.get("id"), "")
        if not aid or aid in seen_ids:
            aid = secure.account_id()
            repairs.append("account id was missing or duplicated; regenerated")
        row["id"] = aid
        seen_ids.add(aid)
        row["token"] = _clean_text(row.get("token"), "")
        row["username"] = _clean_text(row.get("username"), "")
        row["avatar_url"] = _clean_text(row.get("avatar_url"), "")
        clean_accounts.append(row)
    if len(clean_accounts) > 5:
        clean_accounts = clean_accounts[:5]
        repairs.append("extra saved accounts removed")
    out["accounts"] = clean_accounts
    epic = raw.get("epic", {})
    if not isinstance(epic, dict):
        epic = {}
        repairs.append("Epic account data was invalid; cleared")
    clean_epic = {k: v for k, v in epic.items() if isinstance(k, str) and (isinstance(v, (str, bool, int, float)) or v is None)}
    for key in ("token", "name", "account_id", "avatar_url"):
        if key in clean_epic and not isinstance(clean_epic[key], str):
            clean_epic[key] = ""
            repairs.append("Epic " + key + " had an invalid type; cleared")
    out["epic"] = clean_epic
    mods = raw.get("installed_mods", [])
    clean_mods = []
    seen_mods = set()
    if not isinstance(mods, list):
        mods = []
        repairs.append("installed mods list was invalid; cleared")
    for entry in mods:
        if isinstance(entry, str):
            entry = {"id": entry}
        if not isinstance(entry, dict):
            repairs.append("invalid installed mod entry removed")
            continue
        mid = _clean_text(entry.get("id"), "")
        if not mid or not re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", mid) or mid in seen_mods:
            repairs.append("invalid installed mod entry removed")
            continue
        meta = next((m for m in MODS if m.get("id") == mid), None)
        name = entry.get("name") if isinstance(entry.get("name"), str) and entry.get("name").strip() else (meta.get("name") if meta else mid)
        version = entry.get("version") if isinstance(entry.get("version"), (str, list)) else (meta.get("version") if meta else "")
        if isinstance(version, list):
            version = [v for v in version if isinstance(v, str)]
        clean_mods.append({"id": mid, "name": name, "version": version})
        seen_mods.add(mid)
    out["installed_mods"] = clean_mods
    return out, repairs


def _backup_settings_file(tag):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        dest = SETTINGS_FILE + "." + tag + "-" + time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(SETTINGS_FILE, dest)
        os.chmod(dest, 0o600)
        return dest
    except Exception:
        return ""


def load_settings():
    if not os.path.exists(SETTINGS_FILE):
        return dict(SETTINGS_DEFAULTS)
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as f:
            raw = json.load(f)
    except Exception:
        backup = _backup_settings_file("broken")
        _note_repair(["settings file was corrupt; backup saved and defaults restored" if backup else "settings file was corrupt; defaults restored"])
        clean = dict(SETTINGS_DEFAULTS)
        save_settings(clean)
        return clean
    prepared, pre_repairs = _prepare_raw_settings(raw)
    if prepared is None:
        backup = _backup_settings_file("broken")
        _note_repair(pre_repairs + (["backup saved"] if backup else []))
        clean = dict(SETTINGS_DEFAULTS)
        save_settings(clean)
        return clean
    token_lost = False
    for acc in prepared.get("accounts", []):
        if secure.is_encrypted(acc.get("token", "")):
            token_lost = True
            break
    epic_raw = prepared.get("epic") or {}
    if secure.is_encrypted(epic_raw.get("token", "")):
        token_lost = True
    try:
        decrypted = secure.from_disk(prepared)
    except Exception:
        backup = _backup_settings_file("broken")
        _note_repair(["settings tokens could not be read; backup saved and defaults restored"])
        clean = dict(SETTINGS_DEFAULTS)
        save_settings(clean)
        return clean
    if token_lost:
        still_encrypted = False
        for acc_raw, acc_dec in zip(prepared.get("accounts", []), decrypted.get("accounts", [])):
            if secure.is_encrypted(acc_raw.get("token", "")) and not acc_dec.get("token"):
                still_encrypted = True
                break
        if secure.is_encrypted(epic_raw.get("token", "")) and not (decrypted.get("epic") or {}).get("token"):
            still_encrypted = True
        if still_encrypted:
            backup = _backup_settings_file("broken")
            _note_repair(["a saved token could not be decrypted" + ("; encrypted backup saved" if backup else "")])
    clean, repairs = _sanitize_settings(decrypted)
    all_repairs = pre_repairs + repairs
    if all_repairs:
        _backup_settings_file("bak")
        _note_repair(all_repairs)
        save_settings(clean)
    return clean


def save_settings(settings):
    with _SETTINGS_LOCK:
        os.makedirs(os.path.dirname(SETTINGS_FILE), exist_ok=True)
        tmp = SETTINGS_FILE + ".tmp"
        try:
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(secure.for_disk(settings), f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, SETTINGS_FILE)
            os.chmod(SETTINGS_FILE, 0o600)
        except Exception as e:
            try:
                os.unlink(tmp)
            except Exception:
                pass
            try:
                log("settings: save failed: " + str(e)[:200])
            except Exception:
                pass


def _repair_runtime_state():
    repairs = []
    changed = False
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        for name in os.listdir(DATA_DIR):
            if name.endswith((".tmp", ".part")):
                path = os.path.join(DATA_DIR, name)
                if os.path.isfile(path):
                    try:
                        os.remove(path)
                        repairs.append("removed stale temp file " + name)
                    except OSError:
                        pass
    except Exception:
        pass
    try:
        if os.path.isdir(ICON_CACHE_DIR):
            removed = 0
            cutoff = time.time() - 7 * 86400
            for name in os.listdir(ICON_CACHE_DIR):
                path = os.path.join(ICON_CACHE_DIR, name)
                if not os.path.isfile(path):
                    continue
                try:
                    broken = name.endswith((".tmp", ".part")) or (name.endswith(".png") and os.path.getsize(path) == 0)
                    stale = os.path.getmtime(path) < cutoff and name.endswith((".tmp", ".part"))
                    if broken or stale:
                        os.remove(path)
                        removed += 1
                except OSError:
                    pass
            if removed:
                repairs.append("cleaned " + str(removed) + " broken icon cache file(s)")
    except Exception:
        pass
    try:
        tmpdir = tempfile.gettempdir()
        for name in ("among-us-app.zip", "bepinex.zip"):
            path = os.path.join(tmpdir, name)
            if os.path.isfile(path):
                try:
                    os.remove(path)
                    repairs.append("removed stale download cache " + name)
                except OSError:
                    pass
    except Exception:
        pass
    prefix = settings.get("wine_prefix") or os.path.join(HOME, ".wine-au")
    prefix = os.path.expanduser(str(prefix))
    if os.path.exists(prefix) and not os.path.isdir(prefix):
        if settings.get("wine_prefix"):
            settings["wine_prefix"] = ""
            changed = True
        repairs.append("Wine prefix path was not a folder; reset to default")
        prefix = os.path.join(HOME, ".wine-au")
    if not os.path.isdir(prefix):
        try:
            os.makedirs(prefix, exist_ok=True)
            repairs.append("created missing Wine prefix folder")
        except Exception:
            if settings.get("wine_prefix"):
                settings["wine_prefix"] = ""
                changed = True
                repairs.append("Wine prefix could not be created; reset to default")
    try:
        game_dir = detect_game_dir()
    except Exception:
        game_dir = ""
    if game_dir:
        bdir = os.path.join(game_dir, "BepInEx")
        plugins = os.path.join(bdir, "plugins")
        if os.path.isdir(bdir) and not os.path.isdir(plugins):
            try:
                os.makedirs(plugins, exist_ok=True)
                repairs.append("recreated missing BepInEx plugins folder")
            except OSError:
                pass
        if os.path.isdir(plugins):
            removed = 0
            try:
                for name in os.listdir(plugins):
                    path = os.path.join(plugins, name)
                    if not os.path.isfile(path):
                        continue
                    if name.endswith((".tmp", ".part")) or (name.lower().endswith(".dll") and os.path.getsize(path) == 0):
                        try:
                            os.remove(path)
                            removed += 1
                        except OSError:
                            pass
            except OSError:
                pass
            if removed:
                repairs.append("removed " + str(removed) + " broken mod file(s)")
        if os.path.isdir(bdir):
            missing = [n for n in ("winhttp.dll", "doorstop_config.ini") if not os.path.exists(os.path.join(game_dir, n))]
            marker = os.path.join(bdir, ".rigby_bepinex_version")
            if missing and os.path.isfile(marker):
                try:
                    os.remove(marker)
                    repairs.append("reset incomplete BepInEx install marker")
                except OSError:
                    pass
    if repairs:
        _note_repair(repairs)
    if changed:
        save_settings(settings)


settings = load_settings()

def _raw_has_plaintext_tokens():
    try:
        with open(SETTINGS_FILE) as f:
            raw = json.load(f)
        return any(a.get("token") and not secure.is_encrypted(a.get("token"))
                   for a in raw.get("accounts", []))
    except Exception:
        return False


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


_PROC_STAT_LOCK = threading.Lock()
_PROC_CPU_PREV = {}
_PROC_PAGE_SIZE = os.sysconf("SC_PAGE_SIZE") if hasattr(os, "sysconf") else 4096
_PROC_CLK_TCK = os.sysconf("SC_CLK_TCK") if hasattr(os, "sysconf") else 100


def _read_proc_stat(pid):
    """Read /proc/<pid>/stat as (comm, cpu_ticks, rss_bytes, start_ticks)."""
    try:
        with open("/proc/%d/stat" % pid, "rb") as f:
            raw = f.read(4096).decode("utf-8", "replace")
    except Exception:
        return None
    open_at = raw.find("(")
    close_at = raw.rfind(")")
    if open_at < 0 or close_at <= open_at:
        return None
    comm = raw[open_at + 1:close_at]
    fields = raw[close_at + 2:].split()
    if len(fields) < 22:
        return None
    try:
        ticks = int(fields[11]) + int(fields[12])
        start_ticks = int(fields[19])
        rss = int(fields[21]) * _PROC_PAGE_SIZE
    except (ValueError, IndexError):
        return None
    return comm, ticks, rss, start_ticks


def _read_proc_cmdline(pid):
    try:
        with open("/proc/%d/cmdline" % pid, "rb") as f:
            raw = f.read(8192)
        return raw.replace(b"\x00", b" ").decode("utf-8", "replace").strip()
    except Exception:
        return ""


def _proc_cpu_percent(pid, ticks, start_ticks, now=None):
    """CPU use since the previous sample; lifetime average on the first sample."""
    now = time.time() if now is None else now
    key = (pid, start_ticks)
    with _PROC_STAT_LOCK:
        prev = _PROC_CPU_PREV.get(key)
        _PROC_CPU_PREV[key] = (ticks, now)
    if prev is not None and now - prev[1] > 0.001:
        pct = (ticks - prev[0]) / _PROC_CLK_TCK / (now - prev[1]) * 100.0
    else:
        try:
            with open("/proc/uptime") as f:
                uptime = float(f.read().split()[0])
            elapsed = max(0.001, uptime - start_ticks / _PROC_CLK_TCK)
            pct = ticks / _PROC_CLK_TCK / elapsed * 100.0
        except Exception:
            pct = 0.0
    return max(0.0, pct)


def _au_game_procs_proc(strict=False):
    self_pid = os.getpid()
    res = []
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        pid = int(name)
        if pid == self_pid:
            continue
        args = _read_proc_cmdline(pid)
        if not args:
            continue
        low = args.lower()
        if "rigby" in low or "amongus-launcher" in low:
            continue
        if "among us" not in low and "amongus.exe" not in low and "amogus" not in low:
            continue
        info = _read_proc_stat(pid)
        if not info:
            continue
        comm, ticks, rss, start_ticks = info
        if strict and not _looks_like_game_process(pid, args):
            continue
        pct = 0.0 if strict else _proc_cpu_percent(pid, ticks, start_ticks)
        res.append((pid, pct, rss, args))
    cutoff = time.time() - 300.0
    with _PROC_STAT_LOCK:
        stale = [k for k, v in _PROC_CPU_PREV.items() if v[1] < cutoff]
        for k in stale:
            _PROC_CPU_PREV.pop(k, None)
    return res


def _au_game_procs_ps(strict=False):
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


def _au_game_procs(strict=False):
    if os.name == "nt":
        return []
    if os.path.isdir("/proc"):
        try:
            return _au_game_procs_proc(strict)
        except Exception:
            pass
    return _au_game_procs_ps(strict)

_last_launch_ts = 0.0

LAUNCH_VERIFY_TIMEOUT = float(os.environ.get("RIGBY_LAUNCH_TIMEOUT", "90"))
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
        time.sleep(2)
        if _au_game_procs(strict=True):
            continue
        with _launch_lock:
            if LAUNCH_STATE["id"] == launch_id and LAUNCH_STATE["status"] == "running":
                LAUNCH_STATE.update({"status": "idle", "pids": [], "message": ""})
        log("launch %s: game exited" % launch_id)
        return


def _usable_display():
    """Pick an X display Wine can actually connect to (env first, then common ones)."""
    candidates = [os.environ.get("DISPLAY", ""), ":0", ":1", ":2"]
    for display in candidates:
        if not display:
            continue
        try:
            env = dict(os.environ)
            env["DISPLAY"] = display
            r = subprocess.run(["xdpyinfo", "-display", display], stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, env=env, timeout=3)
            if r.returncode == 0:
                return display
        except Exception:
            pass
    return os.environ.get("DISPLAY") or ":0"


def _saved_epic_token_valid(game_dir):
    """True when ShadowSlime/token.dat holds an unexpired Epic refresh token."""
    path = os.path.join(game_dir, "ShadowSlime", "token.dat")
    try:
        with open(path, "rb") as f:
            token = bytes(b ^ 0xAA for b in f.read()).decode("ascii")
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        exp = float(json.loads(base64.urlsafe_b64decode(payload)).get("exp", 0))
        return exp > time.time() + 86400
    except Exception:
        return False


def _ensure_epic_autologin(game_dir):
    """Make EpicFix reuse the saved refresh token instead of the browser login flow.

    ShadowFix copies ShadowFix.ini to EpicFix.ini on every launch, so ShadowFix.ini is
    the config that controls the game's Epic login. With IngameAuth=true EpicFix logs
    in with EOS_LCT_RefreshToken using ShadowSlime/token.dat (and saves the rotated
    token back); without it EpicFix always starts the browser/device-code flow.
    """
    if not any(os.path.exists(os.path.join(game_dir, n))
               for n in ("ShadowFix.ini", "ShadowFix64.dll", "EpicFix.ini")):
        return
    path = os.path.join(game_dir, "ShadowFix.ini")
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            text = f.read()
    except OSError:
        text = "[Info]\r\nId=4375\r\n\r\n[EOS]\r\nSaveToken=true\r\n"
    newline = "\r\n" if "\r\n" in text else "\n"
    out = []
    in_eos = False
    found_eos = False
    seen = set()

    def flush_missing():
        for key in ("IngameAuth", "SaveToken"):
            if key.lower() not in seen:
                out.append("%s=true" % key)

    for line in text.splitlines():
        s = line.strip()
        if s.startswith("[") and s.endswith("]"):
            if in_eos:
                flush_missing()
            in_eos = s.lower() == "[eos]"
            if in_eos:
                found_eos = True
                seen = set()
            out.append(line)
            continue
        if in_eos and "=" in s:
            key = s.split("=", 1)[0].strip().lower()
            if key == "ingameauth":
                out.append("IngameAuth=true")
                seen.add("ingameauth")
                continue
            if key == "savetoken":
                out.append("SaveToken=true")
                seen.add("savetoken")
                continue
        out.append(line)
    if in_eos:
        flush_missing()
    elif not found_eos:
        if out and out[-1].strip():
            out.append("")
        out.append("[EOS]")
        out.append("IngameAuth=true")
        out.append("SaveToken=true")
    updated = newline.join(out) + newline
    if updated != text:
        try:
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(updated)
            log("epic autologin: enabled IngameAuth in %s" % path)
        except OSError as e:
            log("epic autologin: could not update %s: %s" % (path, e))


def _game_url_shim_dir():
    """Create an xdg-open shim that suppresses Epic auth pages opened by the game."""
    folder = os.path.join(DATA_DIR, "bin")
    path = os.path.join(folder, "xdg-open")
    real = shutil.which("xdg-open") or "/usr/bin/xdg-open"
    try:
        os.makedirs(folder, exist_ok=True)
        if not os.path.exists(path):
            with open(path, "w") as f:
                f.write("#!/bin/sh\n"
                        "case \"$1\" in\n"
                        "  *epicgames.com*) exit 0 ;;\n"
                        "esac\n"
                        "exec %s \"$@\"\n" % real)
            os.chmod(path, 0o755)
    except Exception as e:
        log("game shim: could not create xdg-open shim: %s" % e)
        return ""
    return folder


def _launch_worker(launch_id, game_dir, exe_path):
    log_path = os.path.join(LAUNCH_LOG_DIR, "launch-%s.log" % launch_id)
    proc = None
    lf = None
    try:
        os.makedirs(LAUNCH_LOG_DIR, exist_ok=True)
        lf = open(log_path, "wb")
        wine_bin = settings.get("wine_binary", "") or "wine"
        wine_prefix = settings.get("wine_prefix", "") or os.path.join(HOME, ".wine-au")
        _ensure_epic_autologin(game_dir)
        if sys.platform == "win32":
            log("launch %s: starting %s" % (launch_id, exe_path))
            proc = subprocess.Popen([exe_path], cwd=game_dir, stdin=subprocess.DEVNULL,
                                    stdout=lf, stderr=subprocess.STDOUT)
        else:
            shim = _game_url_shim_dir() if _saved_epic_token_valid(game_dir) else ""
            env = {"WINEPREFIX": wine_prefix, "HOME": HOME,
                   "USER": os.environ.get("USER", ""),
                   "DISPLAY": _usable_display(),
                   "XAUTHORITY": os.environ.get("XAUTHORITY", os.path.join(HOME, ".Xauthority")),
                   "WAYLAND_DISPLAY": os.environ.get("WAYLAND_DISPLAY", ""),
                   "PATH": (shim + ":" if shim else "") + "/usr/local/bin:/usr/bin:/bin",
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
            time.sleep(0.25)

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
_beta_wake = threading.Event()
_BETA_STATE_LOCK = threading.Lock()
_BETA_NICE_ORIG = None


def _notify_beta_watchdog():
    _beta_wake.set()


def _self_cpu_percent():
    info = _read_proc_stat(os.getpid())
    if not info:
        return 0.0
    _comm, ticks, _rss, start_ticks = info
    return _proc_cpu_percent(os.getpid(), ticks, start_ticks)


def _lower_launcher_priority():
    global _BETA_NICE_ORIG
    if not hasattr(os, "getpriority") or not hasattr(os, "setpriority"):
        return
    with _BETA_STATE_LOCK:
        try:
            if _BETA_NICE_ORIG is None:
                _BETA_NICE_ORIG = os.getpriority(os.PRIO_PROCESS, 0)
            target = min(19, _BETA_NICE_ORIG + 10)
            if os.getpriority(os.PRIO_PROCESS, 0) != target:
                os.setpriority(os.PRIO_PROCESS, 0, target)
                print("[beta-watchdog] lowered launcher priority (nice %d)" % target, flush=True)
        except Exception:
            pass


def _restore_launcher_priority():
    global _BETA_NICE_ORIG
    if not hasattr(os, "setpriority"):
        _BETA_NICE_ORIG = None
        return
    with _BETA_STATE_LOCK:
        if _BETA_NICE_ORIG is None:
            return
        try:
            os.setpriority(os.PRIO_PROCESS, 0, _BETA_NICE_ORIG)
            print("[beta-watchdog] restored launcher priority (nice %d)" % _BETA_NICE_ORIG, flush=True)
        except Exception:
            pass
        _BETA_NICE_ORIG = None


def start_beta_monitor():
    global _beta_mon_started
    if _beta_mon_started:
        return
    _beta_mon_started = True
    self_pid = os.getpid()

    def loop():
        high_streak = 0
        launcher_streak = 0
        while True:
            enabled = bool(settings.get("beta_watchdog"))
            _beta_wake.wait(1.0 if enabled else 5.0)
            _beta_wake.clear()
            try:
                if not settings.get("beta_watchdog"):
                    high_streak = 0
                    launcher_streak = 0
                    _restore_launcher_priority()
                    continue
                procs = _au_game_procs()
                game_cpu = max((p[1] for p in procs), default=0.0)
                launcher_cpu = _self_cpu_percent()
                if procs and game_cpu > 90.0:
                    high_streak = min(high_streak + 1, 99)
                elif high_streak > 0:
                    high_streak -= 1
                if launcher_cpu > 90.0:
                    launcher_streak = min(launcher_streak + 1, 99)
                elif launcher_streak > 0:
                    launcher_streak -= 1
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
                    if killed:
                        print("[beta-watchdog] terminated Among Us (cpu %.0f%%, sustained %ds)"
                              % (game_cpu, high_streak), flush=True)
                    high_streak = 0
                    launcher_streak = 0
                elif settings.get("beta_limit_launcher") and (high_streak >= 2 or launcher_streak >= 2):
                    _lower_launcher_priority()
                elif high_streak == 0 and launcher_streak == 0:
                    _restore_launcher_priority()
            except Exception:
                pass

    threading.Thread(target=loop, name="rigby-watchdog", daemon=True).start()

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
                self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
                self.send_header("Pragma", "no-cache")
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
            _trigger_epic_avatar_refresh()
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
                "epic_logged_in": bool((settings.get("epic") or {}).get("token")),
                "epic_name": (settings.get("epic") or {}).get("name", ""),
                "epic_avatar_url": _proxy_image((settings.get("epic") or {}).get("avatar_url", "")),
                "settings": secure.public_settings(settings),
                "selected_version": selected_version,
                "selected_is_epic_build": selected_version == SUPPORTED_GAME_VERSION,
                "installed_version": (selected_version if _is_version_installed(selected_version) else settings.get("installed_version", "")),
                "installed_versions": [v for v in RELEASES if _is_version_installed(v)],
                "latest_release": latest_release_tag,
                "versions": list(RELEASES.keys()),
                "catalog": {"loaded": catalog_status().get("loaded", False),
                            "source": catalog_status().get("source", "builtin")},
                "telemetry_prompt": telemetry_pending(),
                "repairs": list(SETTINGS_REPAIRS[-10:]),
            })

        elif path == "/api/versions":
            self._send_json({"versions": list(RELEASES.keys()), "selected": selected_version,
                             "supported": SUPPORTED_GAME_VERSION})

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
            epic = settings.get("epic") or {}
            self._send_json({**secure.public_fixer(self.__class__.fixer_status),
                             "busy": self.__class__.fixer_busy,
                             "account_busy": self.__class__.fixer_account_busy,
                             "epic_logged_in": bool(epic.get("token")),
                             "epic_name": epic.get("name", ""),
                             "epic_account_id": epic.get("account_id", "")})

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
            epic = settings.get("epic") or {}
            if epic.get("account_id"):
                if not epic.get("avatar_url"):
                    _trigger_epic_avatar_refresh(block=True)
                    for _ in range(30):
                        epic = settings.get("epic") or {}
                        if epic.get("avatar_url") or not _EPIC_AVATAR_STATE["busy"]:
                            break
                        time.sleep(0.1)
                    epic = settings.get("epic") or {}
                else:
                    _trigger_epic_avatar_refresh()
            self._send_json({"accounts": out, "max": 5, "epic": {
                "logged_in": bool(epic.get("token")),
                "name": epic.get("name", ""),
                "avatar_url": _proxy_image(epic.get("avatar_url", "")),
            }})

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

        elif path.startswith("/static/"):
            name = os.path.basename(path)
            self._send_file(os.path.join(os.path.dirname(__file__), "static", name))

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
            incoming = data if isinstance(data, dict) else {}
            with _SETTINGS_LOCK:
                merged = dict(settings)
                for k, v in incoming.items():
                    if k not in SETTINGS_DEFAULTS:
                        continue
                    if k in ("game_dir", "wine_prefix", "wine_binary"):
                        if not isinstance(v, str) or not v.strip():
                            existing = settings.get(k)
                            if isinstance(existing, str) and existing.strip():
                                continue
                    merged[k] = v
                clean, repairs = _sanitize_settings(merged)
                settings = clean
                if repairs:
                    _note_repair(repairs)
                save_settings(settings)
            _notify_beta_watchdog()
            self._send_json({"ok": True, "settings": secure.public_settings(settings), "repairs": repairs})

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

        elif parsed.path == "/api/epic/login/start":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            else:
                self._send_json(_epic_login_start())

        elif parsed.path == "/api/epic/login/open":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            else:
                opened = _epic_open_browser()
                self._send_json({"ok": opened,
                                 "verification_uri": EPIC_LOGIN.get("verification_uri", ""),
                                 "message": "" if opened else "Could not open a browser. Open the URL shown in the dialog and enter the code."})

        elif parsed.path == "/api/epic/login/poll":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            else:
                self._send_json(_epic_login_poll())

        elif parsed.path == "/api/epic/logout":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            else:
                settings["epic"] = {}
                _EPIC_AVATAR_STATE["checked"] = 0.0
                save_settings(settings)
                self._send_json({"ok": True, "message": "Epic Games signed out."})

        elif parsed.path == "/api/fixer/epic/merge":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            elif data.get("confirm") is not True:
                self._send_json({"ok": False, "message": "Confirmation required."}, 400)
            else:
                self._send_json(self._fixer_epic_merge())

        elif parsed.path == "/api/fixer/epic/unlink":
            if not self._local_action_allowed():
                self._send_json({"ok": False, "message": "Request blocked."}, 403)
            elif data.get("confirm") is not True:
                self._send_json({"ok": False, "message": "Confirmation required."}, 400)
            else:
                self._send_json(self._fixer_epic_unlink())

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
            result = self._launcher_install()
            if result.get("ok"):
                _clear_launcher_cache()
            self._send_json(result)

        elif parsed.path.startswith("/api/mods/install"):
            mod_id = parsed.path.rsplit("/", 1)[-1]
            self._send_json(self._install_mod(mod_id))

        elif parsed.path.startswith("/api/mods/remove"):
            mod_id = parsed.path.rsplit("/", 1)[-1]
            self._send_json(self._remove_mod(mod_id))

        else:
            self._send_json({"error": "unknown endpoint"}, 404)

    def _get_wine_version(self):
        wine_bin = settings.get("wine_binary", "") or "wine"
        cached = _WINE_VERSION_CACHE.get(wine_bin)
        if cached is not None:
            return cached
        try:
            result = subprocess.run([wine_bin, "--version"], capture_output=True, text=True, timeout=5)
            version = result.stdout.strip() or "wine"
        except Exception:
            return ""
        _WINE_VERSION_CACHE[wine_bin] = version
        return version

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

    def _epic_session(self):
        epic = settings.get("epic") or {}
        token = epic.get("token", "")
        if not token:
            return None, {"ok": False, "message": "Sign in with Epic Games first (Add Epic Games in the account menu)."}
        try:
            return _eos_auth("epic", token), None
        except Exception as exc:
            return None, {"ok": False, "message": _eos_error_message(exc)}

    def _fixer_epic_merge(self):
        """Link the signed-in Epic account to the itch.io account, keeping itch.io progress."""
        if self.__class__.fixer_busy:
            return {"ok": False, "message": "Another fixer action is already running."}
        itch_token = self.__class__.fixer_status.get("token", "")
        if not self.__class__.fixer_status.get("logged_in") or not itch_token:
            return {"ok": False, "message": "Sign in with itch.io first (Run Fixer in Settings)."}
        epic_eos, err = self._epic_session()
        if err:
            return err
        self.__class__.fixer_busy = True
        with self.__class__.fixer_merge_lock:
            self.__class__.fixer_merge = {}
        try:
            itch_eos = _eos_auth("itchio", itch_token)
            primary = _eos_query_primary(itch_eos)
            linked = [str(p).lower() for p in (primary.get("platforms") or [])]
            if "epic" in linked or "epic games" in linked:
                return {"ok": False, "message": "Epic Games is already linked to this itch.io account."}
            try:
                _eos_query_secondary(epic_eos, primary.get("puid"))
            except Exception as exc:
                if "(404)" not in str(exc):
                    raise
            epic_token = (settings.get("epic") or {}).get("token", "")
            result = _eos_merge(itch_eos, epic_eos, "epic", epic_token)
            if "Success" not in str(result):
                return {"ok": False, "message": "Unexpected response: " + str(result)[:160]}
            return {"ok": True, "message": "Done! Your itch.io progress, stars and cosmetics are now on "
                                           "the Epic Games account. Restart Among Us on the Epic build to see them."}
        except Exception as exc:
            return {"ok": False, "message": _eos_error_message(exc)}
        finally:
            self.__class__.fixer_busy = False
            with self.__class__.fixer_merge_lock:
                self.__class__.fixer_merge = {}

    def _fixer_epic_unlink(self):
        if self.__class__.fixer_busy:
            return {"ok": False, "message": "Another fixer action is already running."}
        epic_eos, err = self._epic_session()
        if err:
            return err
        self.__class__.fixer_busy = True
        try:
            _eos_unlink(epic_eos)
            return {"ok": True, "message": "Epic Games unlinked. The itch.io account was not touched."}
        except Exception as exc:
            return {"ok": False, "message": _eos_error_message(exc)}
        finally:
            self.__class__.fixer_busy = False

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
                        user = None
                        now = time.time()
                        if _ITCH_PROFILE_CACHE["token"] == token and now - _ITCH_PROFILE_CACHE["at"] < 60:
                            user = _ITCH_PROFILE_CACHE["user"]
                        else:
                            user = _itch_profile(token)
                            if user:
                                _ITCH_PROFILE_CACHE.update(token=token, user=user, at=now)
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
            r = requests.get("https://api.github.com/repos/RBLXShadowScripts/AULStorageUnit/releases/latest",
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
        usr_root = "/usr/share/rigby-launcher"
        if module_path == usr_root or module_path.startswith(usr_root + os.sep):
            markers.append(os.path.join(usr_root, "VERSION"))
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
        now = time.time()
        with _LAUNCHER_CACHE_LOCK:
            cached = dict(_LAUNCHER_INSTALLED_CACHE)
        if cached["version"] and cached["pkg"] == pkg and now - cached["at"] < LAUNCHER_CACHE_TTL:
            return cached["version"]
        version = LAUNCHER_VERSION
        try:
            if pkg == "arch" and shutil.which("pacman"):
                out = subprocess.run(["pacman", "-Q", "rigby-launcher"], capture_output=True, text=True, timeout=5)
                if out.returncode == 0:
                    version = out.stdout.split()[-1]
                else:
                    version = LAUNCHER_VERSION + "-1"
            elif pkg == "deb" and shutil.which("dpkg-query"):
                out = subprocess.run(["dpkg-query", "-W", "-f=${Version}", "rigby-launcher"], capture_output=True, text=True, timeout=5)
                if out.returncode == 0 and out.stdout.strip():
                    version = out.stdout.strip()
        except Exception:
            pass
        local_marker = os.path.join(local_root, "VERSION")
        if local_marker not in markers:
            try:
                with open(local_marker, encoding="utf-8") as f:
                    local_version = f.read().strip()
                if local_version and self._version_key(local_version) > self._version_key(version):
                    version = local_version
            except Exception:
                pass
        with _LAUNCHER_CACHE_LOCK:
            _LAUNCHER_INSTALLED_CACHE.update(pkg=pkg, at=now, version=version)
        return version

    def _launcher_latest(self):
        pkg = self._pkg_type()
        current = self._installed_launcher_version()
        result = {"available": False, "pkg_type": pkg, "current_version": current,
                  "latest_version": None, "asset_name": None, "download_url": None}
        now = time.time()
        with _LAUNCHER_CACHE_LOCK:
            rel = _LAUNCHER_RELEASE_CACHE["release"]
            cached_at = _LAUNCHER_RELEASE_CACHE["at"]
        if rel is None or now - cached_at >= LAUNCHER_CACHE_TTL:
            rel = None
            try:
                import requests
                r = requests.get(f"https://api.github.com/repos/{LAUNCHER_REPO}/releases/latest", timeout=10, headers={"User-Agent": USER_AGENT})
                if r.status_code == 200:
                    rel = r.json()
                    with _LAUNCHER_CACHE_LOCK:
                        _LAUNCHER_RELEASE_CACHE.update(at=now, release=rel)
            except Exception:
                rel = None
        if not rel:
            return result
        try:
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
                _clear_launcher_cache()
                return {"ok": True, "message": f"Updated to {info.get('latest_version')}. Restart Rigby Launcher to use the new build.", "version": info.get("latest_version")}
            if info["pkg_type"] == "arch":
                rc = subprocess.run(["tar", "-xf", tmp.name, "-C", staging], capture_output=True, text=True, timeout=180)
            elif info["pkg_type"] == "deb":
                if not shutil.which("dpkg-deb"):
                    return {"ok": False, "message": "dpkg-deb is not installed; cannot extract the .deb. Install dpkg-deb or run: sudo dpkg -i <file>.deb"}
                rc = subprocess.run(["dpkg-deb", "-x", tmp.name, staging], capture_output=True, text=True, timeout=180)
            else:
                return {"ok": False, "manual": True, "message": "Automatic update is not supported on Windows. Download and run the latest RigbyLauncher.exe from GitHub Releases."}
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
                if info.get("latest_version"):
                    try:
                        marker_dir = "/usr/share/rigby-launcher"
                        os.makedirs(marker_dir, exist_ok=True)
                        with open(os.path.join(marker_dir, "VERSION"), "w", encoding="utf-8") as f:
                            f.write(str(info.get("latest_version")).strip() + "\n")
                    except OSError:
                        pass
                _clear_launcher_cache()
                return {"ok": True, "message": f"Updated to {info.get('latest_version')}. Restart Rigby Launcher to use the new build.", "version": info.get("latest_version")}
            self._install_local_launcher(src_usr, info.get("latest_version"))
            _clear_launcher_cache()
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
                for chunk in response.iter_content(chunk_size=65536):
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
_repair_runtime_state()
