# Nova Imperium

[![CI](https://github.com/nova-imperium-game/nova-imperium/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nova-imperium-game/nova-imperium/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/nova-imperium-game/nova-imperium)](https://github.com/nova-imperium-game/nova-imperium/releases)
[![License: MIT](https://img.shields.io/github/license/nova-imperium-game/nova-imperium)](LICENSE)

A classic space strategy browser game for a group of friends, in the style of
the browser games of 2007/2008. No premium, no paid boosts. The interface is
German. The server computes everything itself, also while nobody is online;
players only need a browser.

## Quick start

```bash
git clone https://github.com/nova-imperium-game/nova-imperium.git && cd nova-imperium
docker/init-env.sh                     # creates .env and secrets/
$EDITOR .env                           # set NOVA_PUBLIC_URL (and SMTP if wanted)
docker compose up -d
docker compose exec app nova invite you@example.org   # prints your invitation link
docker compose exec app nova admin YourName           # after you registered
```

The game listens on `127.0.0.1:8080`; put your reverse proxy with HTTPS in
front. Just trying it out? `docker/init-env.sh --demo && docker compose up -d --build`
starts it on http://localhost:8080 with a local mail sink on
http://localhost:8025.

## Documentation

The documentation website, <https://nova-imperium-game.github.io/nova-imperium/>, brings
all of it together with the Git workflow, the checks and the automation
(built from `docs/` and `okf/` by `website/`).

- [Getting started](docs/getting-started.md): installation, first admin, demo
- [Configuration](docs/configuration.md): every setting in `.env` and the secret files
- [Operations](docs/operations.md): reverse proxy, backup, updates, hardening
- [Development](docs/development.md): layout, commands, quality gates
- [Decisions](okf/index.md): why the project looks like this (OKF bundle)

## License

MIT, see [LICENSE](LICENSE).
