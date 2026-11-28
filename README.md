# Rigby Launcher

Rigby Launcher a native launcher for Among Us on Linux (with Windows support, but no MacOS support!). it is very lightweight launcher, uses almost no ram (unlike electron) and it is supported on many distros! . it Features game version management, automatic downloads, itch.io login fixer, and a glass-morphism UI with WebGL-animated background.

credits go to jogamerforges2021, without him this launcher wouldnt be possible

also join our discord server 

[![Discord](https://invidget.switchblade.xyz/MPzuWvg2BT?theme=dark)](https://discord.gg/MPzuWvg2BT)

[![Get it on Orion Store](https://raw.githubusercontent.com/RookieEnough/Orion-Store/refs/heads/main/assets/orion-badge.png)](https://rookieenough.github.io/Orion-Data/redirect.html?id=rigby-launcher&icon=https%3A%2F%2Fcdn.discordapp.com%2Fattachments%2F1401987157517930637%2F1555864409253879858%2Fcdfa751e-5ca7-4717-8c25-107442b991a6.png%3Fbackend%3Db2%26ex%3D6ad72b25%26is%3D6ad5d9a5%26hm%3D357d97b470e5a1b32791c4913a3849dc46dd324496ab2b6115335c3ed2f23ef0%26)

![Rigby Launcher](1.png)

## Features

- Download and manage multiple Among Us versions
- One-click itch.io authorization
- muli itch accounts
- Auto-update to latest releases
- Auto-launch game on startup
- Easy updating
- Built-in mod manager
- Fast launcher updates
- Native linux support (mac not supported)
- Better launcher perfomance than others!
- Custom Wine prefix/binary support
- Dark, Red, Blue and white themes
- Glass-morphism UI with animated WebGL wave background
- Resource watchdog for low end devices
- Smooth animations

## Privacy

Rigby Launcher sends one anonymous install event when a new installation
starts. The event only says that a new installation started; it does not
include account, game, settings, mod, or persistent identifier data.

On first launch, a prompt lets you choose whether to include your operating
system family (for example, Windows or Linux) with that event. Choosing
**Install count only** sends the event without the OS field. The event is sent
at most once per installation; existing installations are not counted as new
users. See [PRIVACY.md](PRIVACY.md) for the full policy.

## Adding versions, mods, and changelogs

Edit `catalog.json` in the repo; no code changes are needed. The launcher
downloads it at startup and merges it with the built-in list. If the download
fails, the last cached catalog is used, then the built-ins.

- `versions`: add a version link, e.g. `"20I": "https://.../app.zip"`.
- `mods`: add a mod object with `id`, `name`, `version` (array), `categories`,
  `description`, `image`, `url`, and optional `bepinex` links.
- `changelog`: add `{"version": "v0.9", "date": "Month 2026", "items": [...]}`.
  Newest entries are shown first.

`catalog.json` includes a `_help` field with the same notes. For local testing,
set `RIGBY_CATALOG_URL=file:///path/to/catalog.json` before starting the launcher.
Run `python3 -m json.tool catalog.json` before committing; the **Validate
catalog** workflow also checks it. If the file is malformed, the launcher falls
back to the last cached copy and then the built-in list.

## Installation

### Linux

#### Arch Linux (PKGBUILD)
(i recommend you build it yourself because arch builds get build last and may get released later than .deb or .exe)
```bash
git clone https://github.com/pileton/rigby-launcher
cd rigby-launcher
makepkg -si
```

> On a Wayland-only session `makepkg -si` can fail because WebKit2GTK needs an X
> display at build time. Install `xwayland` (or use an X11 session) and make sure
> `base-devel`, `webkit2gtk-4.1` and `gtk3` are installed first. A pre-built
> `rigby-launcher-0.9-1-any.pkg.tar.zst` is also published if building fails.

#### Debian/Ubuntu (.deb)

```bash
sudo dpkg -i rigby-launcher_0.9_all.deb
sudo apt install -f
```

#### AppImage

```bash
chmod +x rigby-launcher-0.9-x86_64.AppImage
./rigby-launcher-0.9-x86_64.AppImage
```

The AppImage uses the system `python3`, PyGObject, WebKit2GTK 4.1, `requests`,
and Wine. If FUSE is unavailable, run it with
`./rigby-launcher-0.9-x86_64.AppImage --appimage-extract-and-run`.

#### Manual (pip)

```bash
git clone https://github.com/pileton/rigby-launcher
cd rigby-launcher
pip install -r requirements.txt
python -m rigby_launcher
```

### Windows

```bash
pip install -r requirements.txt
python -m rigby_launcher
```

Or download the pre-built executable from Releases.

### Account token safety (v0.9+)

Itch.io tokens are **encrypted at rest** in `settings.json` with authenticated
encryption (AES-GCM, with a pure-stdlib fallback). The key is kept in a separate
`0600` file under the launcher data directory and is also mirrored to the OS
keyring when one is available — base64 is only used to write the ciphertext in
JSON, it is not the encryption. Tokens are no longer included in the launcher's
local API responses, and account actions use opaque IDs instead of tokens.

Among Us itself needs the token as plaintext in its AppData `itch` file, so the
launcher still writes that one copy, with `0600` permissions. This protects
against casual file inspection and config-scraping malware; it is **not** an OS
sandbox — a process running as your user that can read the key file could still
decrypt the stored tokens. Keep your account session private and remove accounts
you no longer use.

> On Linux it is launched through Wine, so Wine must
> be installed (`pacman -S wine` / `apt install wine`); if the launcher can't
> find your game, point **Settings -> Game Directory** at your Among Us install
> folder.

## Building from Source

### Linux (AppImage)

```bash
# Debian/Ubuntu build deps: python3, python3-gi, gir1.2-webkit2-4.1, wine
./packaging/build-appimage.sh
```

The script bundles the Python package and icon, and uses `appimagetool` from
`PATH` (or `APPIMAGETOOL=/path/to/appimagetool`). The resulting file is
`rigby-launcher-<version>-x86_64.AppImage`.

### Windows (PyInstaller)

```batch
pip install pyinstaller pywebview
pyinstaller --onefile --windowed --name RigbyLauncher rigby_launcher/__main__.py
```

## Packaging

See the `packaging/` directory for build scripts:
- `build-deb.sh` - Debian package
- `build-appimage.sh` - AppImage
- `build-windows.bat` - Windows executable

## License

Rigby Launcher License v1.0 — see [LICENSE](LICENSE).

This software is **free and open source** for **non-commercial use only**.
You may use, modify, and share it, but:
- **No commercial use** — you may not sell, monetize, or profit from it
- **No closed source** — all forks must include complete source code
- **No additional restrictions** — forks must use these same terms
- **Attribution required** — credit the original author
- **No warranty** — provided "as is" without liability

This license exists to keep Rigby Launcher free forever.
