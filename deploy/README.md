# Put IntelliRoads on a server

For Ubuntu 24.04. The domain must already point to the server.

## Before you start (AWS)

In the instance security group allow: port 22 from your own IP, ports 80 and 443 from anywhere.

## First start (on the server)

```bash
git clone https://github.com/humna-saqib/IntelliRoads.git
```

```bash
cd IntelliRoads/deploy
```

```bash
./setup.sh
```

```bash
./update.sh
```

See your password (keep it private):

```bash
grep ADMIN_PASSWORD .env
```

Then open https://intelliroads.tech and sign in as `admin`.

## Update later

```bash
cd ~/IntelliRoads/deploy && ./update.sh
```

It makes a backup first. The database and settings are kept.

## Update by itself

```bash
./auto-update.sh on
```

Each time the server starts, and each night at 22:00 UTC if no dashboard is open, it gets the newest code from `main`, makes a backup and updates the site. If the new version does not build or answer, the old one is put back. `./auto-update.sh status` shows the last result, and `./auto-update.sh off` ends this.

Everything merged into `main` then goes live by itself, so merge only finished work.

## Keep the server on all the time

The server can stay on day and night. The simulation runs only while a signed in dashboard is open. It rests 2 minutes after the last one closes, and goes on from the same place when somebody signs in again. After each start it first runs for 10 minutes, so the roads are not empty. An open tab counts as use. To let the simulation run all the time, add `RUN_WHEN_WATCHED=0` to `.env` and run `sudo docker compose up -d --no-deps app`.

If the server turns itself off now, stop that with `./auto-stop.sh off`. Run `./auto-update.sh on` once more, so the server also updates at night. A server that never stops would not update otherwise.

## Turn the server off by itself

First check in AWS that a shutdown only stops the server: EC2, Instances, select it, Actions, Instance settings, Change shutdown behavior, **Stop**. With Terminate, a shutdown deletes the server.

```bash
./auto-stop.sh on
```

The server then turns off after 60 minutes with no signed in dashboard open, no SSH login and no update running. An open tab counts as use. `./auto-stop.sh off` ends this and `./auto-stop.sh status` shows it. Turn the server on again in AWS with Start instance; the site comes back by itself.

## Traffic assistant

The ready questions work without any key. For questions that people type in their own words, make a free API key at https://console.groq.com/keys and run:

```bash
./set-chat-key.sh
```

Paste the key and press Enter. The key is not shown on the screen. It is saved only in `deploy/.env`, and only the app restarts. Run it again to change the key. To turn typed questions off, delete the `GROQ_API_KEY` line in `.env` and run `sudo docker compose up -d --no-deps app`.

- The AI service gets only the text of the question. It gets no user name and no traffic data. It only picks which ready question fits. All numbers come from this site. Do not type private things in a question.
- Common questions are understood on the server and do not use the AI service.
- Without a key, or when the free limit is used up, the ready questions still work.

Optional lines in `.env`:

| Name | Default | Meaning |
| --- | --- | --- |
| `CHAT_DAILY_LIMIT` | `100` | Most AI calls in one day (UTC). Counting starts again when the app restarts. See your own limit at https://console.groq.com/settings/limits |
| `CHAT_MODEL` | `openai/gpt-oss-20b` | Model name |
| `CHAT_BASE_URL` | `https://api.groq.com/openai/v1` | Another service with the same kind of API. Its key also goes in `GROQ_API_KEY` |

## If something is wrong

```bash
sudo docker compose logs --tail 50
```

## Do not

- Do not run `docker compose down -v`. The `-v` deletes the database, settings and certificate.
- Do not share or commit `deploy/.env`.

## Good to know

- Live readings older than 48 hours are deleted (`KEEP_HOURS` in `.env` changes this). After more than 48 hours without a visitor the reports start again.
- Traffic is simulated. This is not data from real roads.
- One simulation is shared by everyone who is signed in.
- "Open SUMO view" on the Overview and Map pages shows the simulator's own picture (view only). It uses about 70 MB more memory. To turn it off, add `SUMO_VIEW=0` to `.env` and run `./update.sh`. If it cannot start, the site runs without it and `sudo docker compose logs app` says why.
