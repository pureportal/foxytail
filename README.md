<p align="center">
  <img src="apps/web/public/brand/foxytail.svg" width="72" alt="" />
</p>

<h1 align="center">Foxytail</h1>

<p align="center">
  <strong>Your movies, shows, anime and music — on your own server, on every screen.</strong><br />
  Watch, request, download and organize everything in one place. No cloud account, no subscription, no tracking.
</p>

<p align="center">
  <a href="https://github.com/pureportal/foxytail/releases/latest">Download</a> ·
  <a href="#-get-started-in-5-minutes">Get started</a> ·
  <a href="#-apps">Apps</a> ·
  <a href="#-questions">Questions</a>
</p>

![Foxytail library](docs/images/library.png)

## ✨ What you get

- 🎬 **One library for everything** — movies with editions and extras, series and anime with proper episode numbering, and music with albums, playlists and lyrics.
- ▶️ **Plays on every device** — in the browser, on Windows, on Android phones and tablets, and on Android TV. Files play directly whenever possible and are only converted when a device needs it.
- 🔎 **Discover and request** — browse what's new and popular, request a movie or a season, and follow it until it's ready to watch.
- ⬇️ **Automatic downloads** — connect SABnzbd and Foxytail finds, downloads, renames and files new releases into the right library for you.
- 💾 **As many disks as you like** — a library can span several folders and drives. Foxytail can keep your drives evenly filled and moves titles between them at night.
- 👨‍👩‍👧 **Profiles for the whole family** — every person gets their own watch progress, favorites and access rights. Private libraries stay hidden behind a PIN.
- 🔒 **Private by design** — everything runs at home. Nothing is sent to a third party except the metadata lookups and AI connections you enable.

| Movie details | Storage balancing | On your phone |
| --- | --- | --- |
| ![Movie](docs/images/movie.png) | ![Storage](docs/images/storage.png) | ![Phone](docs/images/phone.png) |

## 🚀 Get started in 5 minutes

You need a computer that stays on (a home server, NAS or mini PC) with [Docker](https://docs.docker.com/get-docker/) installed.

**1. Create a folder and download the setup file**

```sh
mkdir foxytail && cd foxytail
curl -LO https://github.com/pureportal/foxytail/releases/latest/download/docker-compose.yml
```

**2. Tell Foxytail where your media is**

Open `docker-compose.yml` and point the `media` line to your media folder:

```yaml
    - /path/to/your/media:/data/media
```

Several disks? Add one line per disk:

```yaml
    - /mnt/disk1:/data/media/disk1
    - /mnt/disk2:/data/media/disk2
```

**3. Start it**

```sh
docker compose up -d
```

**4. Open Foxytail**

Go to `http://<your-server>:43990` in your browser, for example `http://192.168.1.20:43990`.
Create your administrator account, add your first library and you're ready to watch.

> Everything else — libraries, users, profiles, downloads and metadata providers — is set up in the browser.
> Passwords and keys are created automatically on the first start. There is nothing to configure in files.

## 📱 Apps

Download the apps from the [latest release](https://github.com/pureportal/foxytail/releases/latest):

| Device | File |
| --- | --- |
| Android phone and tablet | `foxytail-…-android-phone.apk` |
| Android TV | `foxytail-…-android-tv.apk` |
| Windows | `foxytail-…-windows-x64-setup.exe` |

The browser works on every device without installing anything.

The apps connect to your server over **HTTPS**. To use them, give Foxytail a secure address — see [Access from anywhere](#-access-from-anywhere-https). On a TV, enter the server address once; the TV then shows a short code that you approve from your phone or computer.

## 🌍 Access from anywhere (HTTPS)

At home, `http://<your-server>:43990` is all you need. For the apps and for access on the go, put Foxytail behind a reverse proxy with HTTPS. With [Caddy](https://caddyserver.com) it's two lines:

```caddyfile
media.example.com {
	reverse_proxy <your-server>:43990
}
```

Foxytail automatically uses the address you open it with. If your proxy rewrites addresses, set the public address explicitly in `docker-compose.yml` under `server:`:

```yaml
    environment:
      MEDIA_PUBLIC_BASE_URL: https://media.example.com
```

## ⬇️ Downloads with SABnzbd

1. Mount SABnzbd's completed-downloads folder into Foxytail by changing the `downloads` line in `docker-compose.yml`, for example `- /srv/sabnzbd/complete:/data/downloads`.
2. In Foxytail, open **Settings → SABnzbd**, enter its address and API key and choose a default category. Foxytail finds the completed folder by itself; if it can't, it asks for SABnzbd's completed folder and the same folder on this server (`/data/downloads`).
3. Add your indexers under **Settings → Indexers**.
4. Request something — Foxytail takes it from there.

## 🎞️ Faster conversion with your graphics chip (optional)

Foxytail converts on the processor out of the box. On Intel and AMD systems you can use the graphics chip instead. Add this to the `worker:` service:

```yaml
    devices:
      - /dev/dri/renderD128:/dev/dri/renderD128
    group_add:
      - "105" # the group of /dev/dri/renderD128 on your host: stat -c %g /dev/dri/renderD128
    environment:
      MEDIA_HW_ENCODER: h264_vaapi
```

## 🔄 Updating

```sh
docker compose pull
docker compose up -d
```

Your library, accounts and settings stay where they are.

## 💾 Backups

Everything Foxytail knows lives in three Docker volumes: `foxytail_database`, `foxytail_data` and `foxytail_secrets`. Back up all three. Keep the `secrets` volume safe: it holds the key that protects stored passwords and API keys. Your media files are never changed unless you let Foxytail organize a library.

## ❓ Questions

<details>
<summary><b>Foxytail can't see or write my files</b></summary>

Foxytail runs as user `1000`. Make sure that user can read your media and write to libraries Foxytail organizes, for example:

```sh
sudo chown -R 1000:1000 /path/to/your/media
```

</details>

<details>
<summary><b>I forgot my password</b></summary>

```sh
docker compose exec -e MEDIA_RECOVERY_PASSWORD='new password' server media-server admin reset-password --username your-name
```

</details>

<details>
<summary><b>Port 43990 is already in use</b></summary>

Change the left number of the `ports` line, for example `"8096:43990"`, and open `http://<your-server>:8096`.

</details>

<details>
<summary><b>How do I see what's going on?</b></summary>

```sh
docker compose logs -f server worker
```

</details>

<details>
<summary><b>How do I remove Foxytail?</b></summary>

`docker compose down` stops it. `docker compose down -v` also deletes its database and settings. Your media folders are never deleted.

</details>

## 🛠️ For developers

- [Development setup](docs/SETUP.md) and [implementation status](docs/IMPLEMENTATION_STATUS.md)
- [Product specification](docs/PRODUCT_SPECIFICATION.md), [architecture decisions](docs/ARCHITECTURE_DECISIONS.md) and [security model](docs/SECURITY_MODEL.md)
- Releases are automatic: run `pnpm version:patch` (or `version:minor` / `version:major`), commit and push to `main`. GitHub Actions builds the Docker image, the Android apps and the Windows installer and publishes the release.

## 📄 License

Foxytail is licensed under the [Apache License 2.0](LICENSE). Bundled third-party components keep their own licenses — see [third-party notices](docs/THIRD_PARTY_NOTICES.md).

Use Foxytail only with media and download sources you are allowed to access. Foxytail doesn't include any media, indexer or Usenet subscription.
