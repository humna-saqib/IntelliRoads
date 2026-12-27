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

## If something is wrong

```bash
sudo docker compose logs --tail 50
```

## Do not

- Do not run `docker compose down -v`. The `-v` deletes the database, settings and certificate.
- Do not share or commit `deploy/.env`.

## Good to know

- Live readings older than 48 hours are deleted (`KEEP_HOURS` in `.env` changes this).
- Traffic is simulated. This is not data from real roads.
- One simulation is shared by everyone who is signed in.
