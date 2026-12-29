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

Each time the server starts, it gets the newest code from `main`, makes a backup and updates the site. If the new version does not build or answer, the old one is put back. `./auto-update.sh status` shows the last result, and `./auto-update.sh off` ends this.

Everything merged into `main` then goes live at the next start, so merge only finished work.

## Turn the server off by itself

First check in AWS that a shutdown only stops the server: EC2, Instances, select it, Actions, Instance settings, Change shutdown behavior, **Stop**. With Terminate, a shutdown deletes the server.

```bash
./auto-stop.sh on
```

The server then turns off after 60 minutes with no signed in dashboard open, no SSH login and no update running. An open tab counts as use. `./auto-stop.sh off` ends this and `./auto-stop.sh status` shows it. Turn the server on again in AWS with Start instance; the site comes back by itself.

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
- "Open SUMO view" on the Overview and Map pages shows the simulator's own picture (view only). It uses about 70 MB more memory. To turn it off, add `SUMO_VIEW=0` to `.env` and run `./update.sh`. If it cannot start, the site runs without it and `sudo docker compose logs app` says why.
