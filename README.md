# Taskboard starter

A basic task-board app with a React/Vite frontend, an Express API, and a Flask
service ready to connect to a local AI model.

## Requirements

- Node.js 18+
- Python 3.9+

## Run locally

From the project root, install the JavaScript dependencies:

```powershell
npm install
npm --prefix frontend install
npm --prefix backend install
```

Install Flask and start the frontend, API, and AI service:

```powershell
python -m pip install -r ai-service/requirements.txt
npm run dev
```

Open the Vite URL printed in the terminal (usually `http://localhost:5173`).
The frontend proxies `/api` requests to Express on port 3001. Express forwards
`/api/ai/assistant` requests to Flask on port 5001.

The board currently keeps tasks in the Express process memory; restarting the
API resets them. The Flask assistant is an integration stub, not a model.
Connect your preferred on-device model in `ai-service/app.py`.

## QuickCourt API foundation

The FastAPI/PostgreSQL backend foundation and the existing Express API are in
`backend/`. QuickCourt setup, migrations, authentication endpoints, and tests
are documented in [`backend/README.md`](backend/README.md). Run the FastAPI
service separately from the taskboard Express API.
