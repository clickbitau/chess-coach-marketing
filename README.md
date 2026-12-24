# Chess Coach website

Marketing site, legal pages and an admin panel for texts, images and links.

## Run it

You need Node 18 or newer. There is nothing to install.

```bash
ADMIN_PASSWORD='choose a long password' node server.mjs
```

- Website: http://localhost:8080
- Admin panel: http://localhost:8080/admin

The password needs at least 12 characters. Without one, the site runs and the admin panel stays off.

## Put it online

Run it with Docker, behind a proxy that adds HTTPS (Caddy, nginx or your host's own):

```bash
docker build -t chess-coach-site .
docker run -d -p 127.0.0.1:8080:8080 -v chess-coach-site:/data \
  -e ADMIN_PASSWORD='choose a long password' -e TRUST_PROXY=1 chess-coach-site
```

A container platform needs: the repo root as build context, `Dockerfile`, port `8080`,
health check `/healthz`, and a persistent volume at `/data`.

Set `TRUST_PROXY=1` only when a proxy is in front. It must set `X-Forwarded-For` and `X-Forwarded-Proto`.

Use a domain or subdomain of its own, because the app already uses `/privacy` on its address.

## Where edits are kept

In the `data` folder (`/data` in Docker): `content.json`, `uploads/`, and the last 30 saves in `history/`.
Back this folder up. To go back to an older version, stop the server, copy a file from `history/` over
`content.json` and start it again.

## Without the server

The pages also work on any static host. They then show the original texts, and the admin panel can't save.
