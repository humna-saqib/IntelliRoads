# IntelliRoads

IntelliRoads is an AI-assisted traffic management system built on top of the SUMO simulator. It streams live vehicle telemetry into a FastAPI backend and a React dashboard so you can monitor traffic density, congestion, signal timing, and intersection status in real time.

## Overview

The project combines a Python backend with a Vite + React frontend. The backend collects traffic data from SUMO via TraCI, computes densities and KPIs, detects congestion, and broadcasts live snapshots over WebSocket. The frontend visualizes that data in a dashboard, an interactive map, and analytics views.

If SUMO cannot be started locally, the backend falls back to mock mode so the API can still boot for development.

## Features

- Real-time vehicle telemetry collection
- Vehicle classification by type
- Lane-level density calculation
- Congestion detection and event tracking
- Rule-based traffic signal timing
- KPI computation for the dashboard
- Live WebSocket updates for the UI
- Interactive map with live color-coded intersection status dots
- Analytics and dashboard views for traffic monitoring

## Tech Stack

- Backend: FastAPI, Uvicorn, TraCI, Pydantic, Loguru
- Frontend: React, TypeScript, Vite, Tailwind CSS, Recharts, React Router
- Simulation: SUMO

## Project Structure

```text
IntelliRoads/
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   ├── models/
│   │   ├── services/
│   │   ├── utils/
│   │   └── websocket/
│   ├── sumo/
│   │   ├── config/
│   │   ├── network/
│   │   └── routes/
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── components/
    │   ├── context/
    │   ├── pages/
    │   ├── services/
    │   └── types/
    └── package.json
```

## Prerequisites

- Python 3.9+
- Node.js 18+
- npm
- SUMO 1.13 or compatible (Debian/Ubuntu: `sudo apt update && sudo apt install sumo sumo-tools sumo-doc`)

## Local Setup

### 1. Clone the repository

```bash
git clone <repo-url>
cd IntelliRoads
```

### 2. Install and run the backend

```bash
cd backend
python -m venv venv

# Linux / macOS
source venv/bin/activate

# Install Python dependencies
pip install -r requirements.txt

# Set the admin password (required, the server does not start without it)
export ADMIN_PASSWORD="choose-a-password"      # Windows PowerShell: $env:ADMIN_PASSWORD="choose-a-password"

# Start the API server
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Backend URLs:

- API root: `http://localhost:8000/`
- OpenAPI docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/health`
- WebSocket stream: `ws://localhost:8000/ws/live`

### Login settings

| Variable | Needed | What it does |
|---|---|---|
| `ADMIN_PASSWORD` | Yes | Password for the dashboard login |
| `ADMIN_USERNAME` | No | Login name, `admin` if not set |
| `SECRET_KEY` | No | Signs logins. If not set, a random one is made at each start and you sign in again after a restart |

All `/api` routes except `/api/auth/login` need the header `Authorization: Bearer <token>`.

### 3. Install and run the frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend URL:

- Dashboard: `http://localhost:5173`

If you see `Permission denied` for `vite` or `tsc`, run:

```bash
chmod +x node_modules/.bin/*
```

## Available Pages

- `/` - Dashboard
- `/map` - Interactive traffic map
- `/analytics` - Traffic analytics view
- `/reports` - Performance reports

## API Endpoints

All API routes are prefixed with `/api`.

- `GET /api/vehicles`
- `GET /api/vehicles/{vehicle_id}`
- `GET /api/vehicles/lane/{lane_id}`
- `GET /api/classification`
- `GET /api/density`
- `GET /api/density/{lane_id}`
- `GET /api/congestion`
- `GET /api/congestion/active`
- `GET /api/signals`
- `GET /api/signals/{junction_id}`
- `GET /api/kpis`
- `GET /api/intersections`
- `GET /api/emergency`
- `GET /api/emergency/active`
- `GET /api/occupancy`
- `GET /api/performance`
- `GET /api/rl/stats`
- `GET /api/rl/mode`
- `POST /api/rl/mode`
- `GET /api/rl/state`
- `GET /api/rl/state/{intersection_id}`

## How the Live Data Flow Works

1. SUMO advances the simulation.
2. The backend collects vehicle data through TraCI.
3. Density, congestion, signal timing, and KPI services process the data.
4. The current state is stored in memory and broadcast over WebSocket.
5. The React dashboard consumes the live snapshots and updates the UI.

## Troubleshooting

- If the backend cannot connect to SUMO, it will switch to mock mode.
- Make sure the SUMO config exists at `backend/sumo/config/intelliroads.sumocfg`.
- SUMO requires a display for `sumo-gui`; in headless environments (Codespaces, CI, most servers) it runs headless by default. Set `SUMO_USE_GUI=1` before starting the backend if you're on a machine with a display and want the SUMO GUI window.
- The "Open SUMO view" button needs `SUMO_VIEW=1` and Xvfb (Linux only). The server deploy turns it on.
- If the frontend does not start, reinstall dependencies with `npm install`.
- If you need to check what changed, run `git status` and `git diff`.

## Development Notes

- The backend enables CORS for frontend communication.
- The WebSocket stream is push-based and sends the latest snapshot immediately on connection.
- The project is intended for local development and simulation-driven traffic analysis.

## License

See [LICENSE](LICENSE) for licensing details.


## Running Backend Tests

To run the backend test suite (unit tests + SUMO E2E smoke test):

```bash
cd backend
pytest
```

To run tests with code coverage:

```bash
cd backend
pytest --cov=app --cov-report=term-missing
```

## Running Frontend Tests

The frontend test suite includes component tests (Vitest + React Testing Library + jsdom) and end-to-end tests (Playwright with route interception and mock data, requiring no backend or SUMO).

### 1. Install Dependencies

```bash
cd frontend
npm install
```

### 2. Run Component & Unit Tests (Vitest)

Run the fast unit and component test suite:

```bash
npm run test:run
```

For watch mode during development:

```bash
npm test
```

### 3. Run End-to-End Tests (Playwright)

Install the Playwright Chromium browser binary (one-time setup):

```bash
npx playwright install chromium
```

Run the end-to-end test suite:

```bash
npm run test:e2e
```

All Playwright tests mock backend REST endpoints and WebSocket feeds via route interception, allowing the full test suite to execute deterministically offline without starting the backend or SUMO simulation.
