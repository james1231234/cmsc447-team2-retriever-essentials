## Retriever Essentials Basic Needs Impact Dashboard

## CMSC 447 Team 2
Retriever Essentials is UMBC's basic needs hub. This project aims to create a secure dashboard that brings together information from different offices and data sources so staff can better understand the impact of basic needs support

## Sprint 1 Goals
Set up the project repository and folder structure
Prepare synthetic data for development and testing
Build the initial dashboard layout
Create basic dashboard metrics and visualizations
Begin project requirements and documentation

## Project Structure
- `client/` - dashboard user interface (React + Vite)
- `server/` - Express + MySQL API: auth & roles, data uploads, dashboard metrics, reports, user management (see `server/ReadMe.md`)
- `data/` - synthetic/demo datasets used for development

## Development Data

The dataset currently used in development is synthetic/demo data.

It contains no real UMBC student information, names, IDs, emails, or actual Retriever Essentials service statistics.

The synthetic data is used only for Sprint 1 development, testing, and dashboard prototyping.

## Running locally

```bash
git lfs pull                                   # demo dataset in /data
cd server && cp .env.example .env              # set your MySQL user/password
npm install && npm run db:setup && npm run dev # API on http://localhost:3001

# second terminal
cd client && pnpm install && pnpm dev          # app on http://localhost:8443
```

The frontend's dev server forwards `/api` to the backend on port 3001, so no CORS setup is needed.
Sign in with one of the demo accounts listed in `server/ReadMe.md` (password `Retriever2026!`).

## Running with Docker

```bash
git lfs pull                 # demo dataset in /data
cp .env.example .env         # set the MySQL passwords
docker compose up --build    # MySQL + API on http://localhost:3001
```

The server container creates the tables and loads the synthetic demo data on first start.
Demo logins and the full API reference are in `server/ReadMe.md`.
To run without Docker, see `server/ReadMe.md`.
