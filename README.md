# AI Guru

AI Guru is a playful educational application with a Next.js (TypeScript) frontend and a Python (FastAPI) backend.

## Project Structure

```text
AI- GURU/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── config.py
│   │   └── main.py
│   ├── .env
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── app/
│   │   │   ├── globals.css
│   │   │   ├── layout.tsx
│   │   │   └── page.tsx
│   │   └── components/
│   │       ├── GuruMascot.tsx
│   │       ├── MagicalBookIllustration.tsx
│   │       └── PastelBackdrop.tsx
│   ├── .env.example
│   ├── .env.local
│   ├── eslint.config.mjs
│   ├── next.config.ts
│   ├── package.json
│   └── tsconfig.json
├── scripts/
│   ├── dev.mjs
│   └── dev.ps1
├── .gitignore
├── package.json
└── README.md
```

## Development Setup

### Single-Command Setup (Recommended)

Start both the Next.js frontend (port `3000`) and the FastAPI backend (port `8000`) concurrently from the repository root:

```powershell
npm run dev
```

Or on Windows PowerShell directly (without needing `npm` on your `PATH`):

```powershell
.\scripts\dev.ps1
```

Or using Node directly:

```powershell
node scripts/dev.mjs
```

Once started:
- **Frontend (Next.js):** `http://localhost:3000`
- **Backend (FastAPI):** `http://127.0.0.1:8000`
- **Health check:** `http://127.0.0.1:8000/health`

Logs from both services are streamed together with `[frontend]` and `[backend]` prefixes. Press `Ctrl+C` in the terminal to stop both servers cleanly.

---

### Running Services Individually (Optional)

#### Backend (FastAPI)

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

#### Frontend (Next.js)

```powershell
cd frontend
npm run dev
```
