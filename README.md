# Skipr

Skipr is a small command-runner system:

- **Control Server** (Express + SQLite): stores commands and receives results
- **Agent** (Node): polls the server, executes commands, and reports results

Reliability (short):

- The agent writes **progress markers** to local state so it can **resume** after a crash/restart and still report results.
- **HTTP_GET_JSON**: any non-200 response is reported as **FAILED** and includes an `error` message.
- **DELAY**: on resume, if the delay already expired during downtime it is reported as **FAILED** with `error=EXPIRED`; otherwise the agent sleeps the remaining time and reports **COMPLETED**.

For a more detailed spec / technical requirements, see:

- `SRS_MERGED.md`

Note: the "crash simulation parameters" (kill-at-marker / crash flags) are **not implemented yet** due to time constraints.

This README is written for a **fresh user** (no local Node setup required) using **Docker + Docker Compose**.

## Prerequisites

- Docker Desktop installed and running
- Postman (optional, but recommended)

## 1) Get the code

Clone the repository and enter the folder:

```bash
git clone https://github.com/konyk79/Skipr.git
cd Skipr
```

## 2) Start everything with Docker

Build images and start containers:

```bash
docker compose up -d --build
```

Verify the server is reachable:

```bash
curl http://localhost:3005/health
```

Expected response:

```json
{"ok":true}
```

## 3) Send commands with Postman

Under Docker, the server is published to your host at:

- `http://localhost:3005`

Important:

- Use **`localhost`** in Postman (NOT `http://server:3005`). The `server` hostname only works *inside* Docker networking.

This repo includes a Postman collection:

- `Skipr.postman_collection.json`

Import it into Postman and use the collection variables:

- `baseUrl` (default `http://localhost:3005`)
- `commandIdDelay`
- `commandIdHttp`

## 4) Viewing logs (recommended workflow)

There are two common ways to watch logs. Use the one that matches how you test.

### Option A (recommended): run in background + follow logs

Start in background:

```bash
docker compose up -d --build
```

Follow logs:

```bash
docker compose logs -f server
docker compose logs -f agent
```

### Option B: attach logs in the same terminal

Run attached:

```bash
docker compose up --build
```

This shows live logs until you detach/stop.

### Log nuance after restarts (important)

If you restart/stop/start containers from another terminal, your original attached `docker compose up` session may **stop showing logs**.

Fix: always re-attach or use `logs -f` again:

```bash
docker compose up
# or
docker compose logs -f server
docker compose logs -f agent
```

## 5) Stopping, starting, restarting (for testing)

Stop everything (keeps the DB volume):

```bash
docker compose down
```

Start again:

```bash
docker compose up -d
```

Restart a single service:

```bash
docker compose restart server
docker compose restart agent
```

Stop/start a single service:

```bash
docker compose stop server
docker compose start server

docker compose stop agent
docker compose start agent
```

## 6) Simulating crashes / downtime (how to test recovery)

This section describes **real recovery testing scenarios**: HTTP failures, delays, stopping/starting agent or server, retries, and recovery.

### A) Test HTTP failures (wrong URL)

The simplest way to verify error handling is to use a wrong URL.

1) Create an HTTP command with an invalid URL (example):

```json
{
  "type": "HTTP_GET_JSON",
  "payload": { "url": "https://jsonplaceholder.typicode.com/todos+ww/1" }
}
```

2) Expected result:

- Agent reports **FAILED**
- Response includes `error` (for `status != 200`, it is a default error string)

3) Check status in Postman (collection stores the last ID automatically in `commandIdHttp`):

```text
GET {{baseUrl}}/commands/{{commandIdHttp}}
```

Or list active commands:

```text
GET {{baseUrl}}/commands/active
```

### B) Test DELAY when the agent is stopped (expired during downtime)

1) Create a delay command (example: 10s).

2) Stop the agent for longer than the delay:

```bash
docker compose stop agent
```

3) Wait > 10s.

4) Start the agent:

```bash
docker compose start agent
```

5) Expected result:

- Agent detects the delay already expired and reports **FAILED** with `error=EXPIRED`.

Check status (collection stores the last delay command in `commandIdDelay`):

```text
GET {{baseUrl}}/commands/{{commandIdDelay}}
```

### C) DELAY + stop the server during the delay

1) Create a delay command.

2) While the delay is running, stop the server:

```bash
docker compose stop server
```

3) The agent completes the delay locally but cannot report to the server → it keeps retrying.

4) Start the server:

```bash
docker compose start server
```

5) Expected result:

- Agent reports the result as soon as the server is back.

### D) Agent down, server up

1) Stop agent:

```bash
docker compose stop agent
```

2) Send commands via Postman while the agent is down.

Expected: they stay **PENDING** on the server.

3) Start agent:

```bash
docker compose start agent
```

4) Agent will pick up pending commands and execute them.

Check:

```text
GET {{baseUrl}}/commands/active
```

### E) Server down, agent up

1) Stop server:

```bash
docker compose stop server
```

2) Agent cannot fetch/report → it retries (watch agent logs).

3) Start server:

```bash
docker compose start server
```

4) Expected result:

- Agent continues and reports results after connectivity is restored.

### F) Postman convenience notes

The Postman collection automatically stores the last created command IDs:

- `commandIdHttp`
- `commandIdDelay`

Check status:

```text
GET {{baseUrl}}/commands/{{commandIdDelay}}
GET {{baseUrl}}/commands/{{commandIdHttp}}
```

List active commands:

```text
GET {{baseUrl}}/commands/active
```

### Logs reminder after restarts

If you stop/start containers while testing, re-run log follow to keep seeing output:

```bash
docker compose logs -f server
docker compose logs -f agent
```

## Environment notes (Docker)

- The agent talks to the server using the Docker service hostname `server`:
  - `CONTROL_SERVER_URL=http://server:3005` (set in `docker-compose.yml`)
- The server exposes port 3005 to your host:
  - `http://localhost:3005`

