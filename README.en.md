# Drama Mill — AI Short-Drama Production Platform

[中文](./README.md) | [English](./README.en.md)

[![Version](https://img.shields.io/badge/version-v1.0.0-red)](./CHANGELOG.md)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.13.0-339933)](https://nodejs.org)
[![MySQL](https://img.shields.io/badge/MySQL-8.4-4479A1)](https://www.mysql.com)
[![License](https://img.shields.io/badge/License-AGPL--3.0--or--later-blue)](./LICENSE)

Drama Mill is a multi-tenant AI short-drama production platform covering novel import, script rewriting, character/scene/prop extraction, storyboarding, image and video generation, dubbing, editing, composition, and export. Tasks are persisted and support pause, resume, retry, cost accounting, and governance.

## Features

- Novels and scripts: `.txt`, `.md`, and `.docx` import, chapter detection, episode templates, and batch production.
- Assets and storyboards: subject library, style presets, reference images, and character/scene/prop consistency.
- Generation and production: text, image, video, and TTS adapters with queues, rate limits, watchdogs, and recovery.
- Workspaces and governance: personal/team workspaces, project grants, signed private media, audit logs, quotas, and costs.
- Open API: optional Open API, Playground, signed callbacks, and output streaming.
- Operations: Docker Compose, PM2 bare-metal deployment, backup/restore, admin password reset, and Nginx templates.

## Quick Start with Docker Compose

Docker Compose v2 is recommended. The host only needs Docker, Compose, Git, and OpenSSL; Node.js and MySQL run in containers.

```bash
git clone https://github.com/duducat2026/drama-mill.git && cd drama-mill
bash scripts/init-docker-env.sh
docker compose up -d --build
docker compose logs -f drama-mill
```

The first build may take several minutes. When the logs report `status: "ready"`, open:

- Platform: <http://127.0.0.1:5679>
- Readiness: <http://127.0.0.1:5679/api/v1/health/ready>

The initialization script generates random database passwords, JWT and media-signing secrets, writes a root `.env` with mode `600`, and refuses to overwrite an existing file. App and MySQL ports bind to `127.0.0.1` by default.

### No Build Needed: Pull the GHCR Image

CI publishes multi-arch images (`linux/amd64` and `linux/arm64`); the host needs neither Node.js nor a local build. Use it with the bundled Compose file (the image replaces the app service; MySQL still comes from Compose):

```bash
bash scripts/init-docker-env.sh
docker pull ghcr.io/duducat2026/drama-mill:v1.0.0
echo 'DRAMA_MILL_IMAGE=ghcr.io/duducat2026/drama-mill:v1.0.0' >> .env
docker compose up -d
docker compose logs -f drama-mill
```

Compose skips rebuilding when the image already exists locally. The image contains the app only — no database or user data; see the [deployment guide](docs/deployment.md) for details.

### First Login

When accounts are first created, startup logs show one-time random passwords:

| Role | Username | Initial password |
|---|---|---|
| Administrator | `drama-mill` | Check the first startup logs |
| Regular user | `test` | Check the first startup logs |

Save and change them immediately. An existing administrator prevents creation of a new admin seed; the regular user is created only if its username is absent. If logs are lost, follow the [deployment guide](docs/deployment.md) to reset the admin password.

### Platform Readiness Is Not AI Readiness

Third-party AI keys are not required to start the platform. After login, open **Settings → AI Service Configuration**, configure Base URL, API key, and models for text, image, and video services, then run connectivity tests. Without AI services, account and platform management still work, but generation does not.

## Development and Bare-Metal Deployment

Bare-metal deployment supports macOS/Linux and requires Node.js `>=22.13.0`, npm `>=10`, MySQL 8.4, PM2, curl, tar, mysqldump, and the mysql client. Windows users should use WSL2 or Docker.

```bash
cp backend/.env.example backend/.env
# Edit backend/.env with database settings and JWT_SECRET
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run db:check
npm --prefix backend run dev
# In another terminal
npm --prefix frontend run dev
```

The development frontend defaults to <http://localhost:3013> and the backend to <http://127.0.0.1:5679>. See the [deployment guide](docs/deployment.md) for production deployment, Nginx, HTTPS, remote publishing, backup, and recovery.

## Common Commands

| Command | Purpose |
|---|---|
| `docker compose config --quiet` | Validate Compose configuration |
| `docker compose ps` / `logs -f drama-mill` | Container status and logs |
| `npm run db:check` | Check bare-metal database configuration and connectivity |
| `npm run deploy` | Full bare-metal deployment with readiness wait |
| `npm run deploy:backend` / `deploy:frontend` | Partial bare-metal updates |
| `npm run backup -- --output /secure/path/backup` | Back up database, media, and workspace |
| `npm run restore -- --from /secure/path/backup --yes` | Restore after explicit confirmation |
| `npm run reset-admin-password` | Randomly reset the admin password and invalidate old JWTs |

For Docker database backups, see the [deployment guide](docs/deployment.md). Backups contain sensitive business data and must never be committed.

## Configuration

- The [Docker template](./.env.docker.example) and [bare-metal template](./backend/.env.example) serve different deployment modes.
- `DATABASE_URL` takes precedence over individual `MYSQL_*` settings.
- `JWT_SECRET` and enabled U7/U8 secrets are checked for length and placeholder values.
- U8 enables signed private media by default; Nginx proxies media to the backend instead of bypassing authorization with disk aliases.
- AI service settings are stored in the database, not passed through environment variables.

See [Configuration](docs/configuration.md) for variables, defaults, loading order, and secret-rotation effects.

## Quality Checks

```bash
npm --prefix backend run typecheck
npm --prefix backend run typecheck:scripts
npm --prefix backend run lint:lines
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run generate
```

The project uses `node:test` and structural tests; backend and frontend tests do not require a browser. CI covers image builds, Compose smoke tests, Nginx `nginx -t`, and multi-architecture validation.

## Documentation and Community

- [Deployment Guide](docs/deployment.md)
- [Configuration](docs/configuration.md)
- [Repository Map](docs/repo-wiki.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Changelog](CHANGELOG.md)
- [Data and Third-Party Notices](NOTICE.md)

## License

This project is licensed under [GNU AGPL v3.0 or later (AGPL-3.0-or-later)](./LICENSE). Comply with its source-code provision obligations when distributing modified versions or offering network services. Commercial licensing: 52859273@qq.com.
