#!/usr/bin/env python3
import os
import subprocess
import sys
import threading
import time
from http.server import HTTPServer, ThreadingHTTPServer
from urllib.parse import urlparse

from rigby_launcher.server import APIHandler, DATA_DIR, _prefetch_icons, ensure_catalog, init_telemetry

os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")

try:
    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("WebKit2", "4.1")
    from gi.repository import Gtk, WebKit2
except Exception:
    Gtk = WebKit2 = None

BIND_HOST = "127.0.0.1"
_INSTANCE_LOCK = None


def _acquire_instance_lock():
    """Keep a second launch from opening another window and port."""
    path = os.path.join(DATA_DIR, "launcher.lock")
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        fh = open(path, "a+")
    except Exception:
        return None, True
    try:
        if sys.platform == "win32":
            import msvcrt
            fh.seek(0)
            if not fh.read(1):
                fh.write("0")
                fh.flush()
            fh.seek(0)
            msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        fh.seek(0)
        fh.truncate()
        fh.write(str(os.getpid()) + "\n")
        fh.flush()
        return fh, True
    except OSError:
        try:
            fh.close()
        except Exception:
            pass
        return None, False


def _find_port(start):
    for port in range(start, start + 100):
        try:
            s = ThreadingHTTPServer((BIND_HOST, port), APIHandler)
            return port, s
        except OSError:
            continue
    raise RuntimeError("no available port found")


def _make_policy_handler(app_host):
    local_hosts = {"127.0.0.1", "localhost", app_host or ""}

    def on_decide_policy(webview, decision, decision_type, navigation_action=None):
        uri = None
        try:
            if navigation_action is not None:
                req = navigation_action.get_request()
                uri = req.get_uri() if req else None
        except Exception:
            uri = None
        if not uri:
            try:
                uri = decision.get_navigation_action().get_request().get_uri()
            except Exception:
                try:
                    uri = decision.get_request().get_uri()
                except Exception:
                    uri = None
        if uri and uri.startswith(("http://", "https://")):
            host = urlparse(uri).hostname
            if host and host not in local_hosts:
                try:
                    subprocess.Popen(["xdg-open", uri],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                except Exception:
                    pass
                try:
                    decision.ignore()
                except Exception:
                    pass
                return True
        return False

    return on_decide_policy


def main():
    global _INSTANCE_LOCK
    _INSTANCE_LOCK, acquired = _acquire_instance_lock()
    if not acquired:
        print("Rigby Launcher is already running.")
        return
    port, server = _find_port(8765)
    app_host = server.socket.getsockname()[0]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    threading.Thread(target=_prefetch_icons, daemon=True).start()
    ensure_catalog()
    init_telemetry()

    if sys.platform == "win32":
        _open_windows(port)
    else:
        win = None
        try:
            if WebKit2 is None:
                raise RuntimeError("webkit not available")
            win = Gtk.Window.new(Gtk.WindowType.TOPLEVEL)
            win.set_title("Rigby Launcher")
            win.set_default_size(900, 620)
            win.set_position(Gtk.WindowPosition.CENTER)
            win.set_resizable(True)

            webview = WebKit2.WebView.new()
            webview.connect("decide-policy", _make_policy_handler(app_host))
            webview.load_uri(f"http://{BIND_HOST}:{port}")
            settings = webview.get_settings()
            settings.set_enable_developer_extras(False)
            for name, value in (
                ("enable-page-cache", False),
                ("enable-media", False),
                ("enable-webrtc", False),
                ("enable-mediasource", False),
                ("enable-encrypted-media", False),
                ("enable-media-stream", False),
                ("enable-offline-web-application-cache", False),
                ("enable-dns-prefetching", False),
            ):
                try:
                    settings.set_property(name, value)
                except Exception:
                    pass
            win.add(webview)

            win.connect("destroy", lambda w: Gtk.main_quit())
            win.show_all()
            Gtk.main()

        except Exception as e:
            print(f"GTK unavailable ({e}), trying pywebview...")
            if win is not None:
                try:
                    win.destroy()
                except Exception:
                    pass
            _open_native(port)


def _open_windows(port):
    try:
        import webview
        webview.create_window("Rigby Launcher", f"http://{BIND_HOST}:{port}", width=900, height=620, resizable=True)
        webview.start()
    except ImportError:
        import webbrowser
        webbrowser.open(f"http://{BIND_HOST}:{port}")
        while True:
            time.sleep(1)


def _open_native(port):
    try:
        import webview
        webview.create_window("Rigby Launcher", f"http://{BIND_HOST}:{port}", width=900, height=620, resizable=True)
        webview.start()
    except ImportError:
        import webbrowser
        print("Opening in browser...")
        webbrowser.open(f"http://{BIND_HOST}:{port}")
        while True:
            time.sleep(1)


if __name__ == "__main__":
    main()
