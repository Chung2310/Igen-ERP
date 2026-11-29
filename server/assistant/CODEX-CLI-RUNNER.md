# Codex CLI runner outside the ERP container

The ERP container can use a Codex CLI process on its VPS host through a small authenticated HTTP runner. The runner accepts only planner/analysis jobs, runs a fixed `codex exec --sandbox read-only` command, and always uses one configured source directory. It never accepts a command or working directory from the ERP container.

## VPS setup

Use a dedicated Linux account for the runner. Do not reuse `/root/.local/bin/codex` or run the service as root.

1. Create the runner account and source directory:

   ```sh
   useradd --create-home --shell /bin/bash igen-codex
   install -d -o igen-codex -g igen-codex -m 0750 /opt/igen-codex/source
   ```

2. Export a clean source snapshot from the VPS checkout. Replace `/path/to/host/checkout` with the repository path on the VPS. `git archive` includes committed files only, so an untracked `.env` is not copied:

   ```sh
   git -C /path/to/host/checkout archive HEAD | tar -x -C /opt/igen-codex/source
   chown -R root:igen-codex /opt/igen-codex/source
   chmod -R u=rwX,g=rX,o= /opt/igen-codex/source
   ```

   Refresh this snapshot after deploying source changes. Keep credentials, `.env` files, production data, and MCP configuration out of the runner workspace.

3. Install and authenticate Codex CLI for `igen-codex`, then copy `server/assistant/codex-cli-runner.mjs` to `/opt/igen-codex/codex-cli-runner.mjs` with read permission for that account. Set `CODEX_RUNNER_BIN` below to the path returned by `command -v codex` for that account. The CLI login for `root` is not shared with `igen-codex`.

4. Find the Docker host gateway. Bind the runner to that address so its port is not listening on the VPS public interface:

   ```sh
   docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'
   ```

5. Generate a private token on the VPS with `openssl rand -hex 32`. Put the same value in the runner environment file and in the staging deployment secret. Do not commit or send the token in chat.

   Create `/etc/igen-codex-runner.env` with mode `0600` and these settings:

   ```dotenv
   CODEX_RUNNER_HOST=<docker-host-gateway-ip>
   CODEX_RUNNER_PORT=8787
   CODEX_RUNNER_TOKEN=<generated-token>
   CODEX_RUNNER_BIN=/path/returned/by/command-v/codex
   CODEX_RUNNER_CWD=/opt/igen-codex/source
   CODEX_RUNNER_MODEL=
   CODEX_RUNNER_TIMEOUT_MS=90000
   CODEX_RUNNER_MAX_CONCURRENCY=2
   CODEX_HOME=/home/igen-codex/.codex
   ```

6. Create `/etc/systemd/system/igen-codex-runner.service`, replacing `/usr/bin/node` if `command -v node` returns another path:

   ```ini
   [Unit]
   Description=Read-only Codex runner for iGen ERP
   After=network.target docker.service

   [Service]
   Type=simple
   User=igen-codex
   Group=igen-codex
   Environment=HOME=/home/igen-codex
   EnvironmentFile=/etc/igen-codex-runner.env
   WorkingDirectory=/opt/igen-codex/source
   ExecStart=/usr/bin/node /opt/igen-codex/codex-cli-runner.mjs
   Restart=on-failure
   RestartSec=3
   NoNewPrivileges=true
   PrivateTmp=true
   ProtectSystem=strict
   ReadOnlyPaths=/opt/igen-codex/source
   ReadWritePaths=/home/igen-codex/.codex /tmp

   [Install]
   WantedBy=multi-user.target
   ```

   Start it with:

   ```sh
   systemctl daemon-reload
   systemctl enable --now igen-codex-runner
   systemctl status igen-codex-runner
   ```

## Staging app settings

Add these to the GitHub Actions `ENV_FILE` secret used for the `develop` deployment. Keep the token identical to `CODEX_RUNNER_TOKEN`:

```dotenv
ASSISTANT_PLANNER_PROVIDER=codex-cli
ASSISTANT_CODEX_CLI_RUNNER_URL=http://host.docker.internal:8787
ASSISTANT_CODEX_CLI_RUNNER_TOKEN=<generated-token>
ASSISTANT_CODEX_CLI_TIMEOUT_MS=90000
ASSISTANT_CODEX_CLI_MAX_CONCURRENCY=2
```

The Docker Compose file adds `host.docker.internal` using Docker's host-gateway mapping. The app container does not need `ASSISTANT_CODEX_CLI_BIN` or `ASSISTANT_CODEX_CLI_CWD` in runner mode; those are configured on the VPS runner.

After redeploying, check reachability from the staging container:

```sh
docker exec igen-erp-staging node -e 'fetch("http://host.docker.internal:8787/healthz").then(async r => { console.log(r.status, await r.text()); process.exitCode = r.ok ? 0 : 1 }).catch(e => { console.error(e.message); process.exitCode = 1 })'
```

Expected response: `200 {"ok":true}`. The health endpoint has no credentials or prompt data; execution requests require the shared bearer token.
