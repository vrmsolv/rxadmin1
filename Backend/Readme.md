# Backend FastAPI Setup Guide

## Prerequisites
- Python 3.11+
- PostgreSQL running

## Setup Instructions

### 1. Create Virtual Environment
```powershell
cd Backend
python -m venv .venv
```

### 2. Activate Virtual Environment
```powershell
.\.venv\Scripts\Activate
```


### 3. Install Dependencies
```powershell
pip install -r requirements.txt
```

### 4. Configure Environment
Create a `.env` file in the `Backend` folder:
```env
SECRET_KEY=your_secret_key_here
JWT_ALGORITHM=HS256
DATABASE_URL=postgresql://user:password@localhost:5432/asset_db
```

### 5. Run the Server
```powershell
cd ..
python -m uvicorn Backend.fastapi_main:app --reload --port 8000
```

### 6. Access API
- Swagger UI: http://127.0.0.1:8000/docs
- ReDoc: http://127.0.0.1:8000/redoc

---

## Troubleshooting

### "No module named 'Backend'"
Run from the **parent directory**, not from inside `Backend`.

### "No module named 'fastapi'"
Ensure venv is activated (you should see `(.venv)` in your prompt).

### Cannot delete `.venv` folder
```powershell
taskkill /F /IM python.exe
Remove-Item -Recurse -Force .venv
```

### Venv corrupted
```powershell
Remove-Item -Recurse -Force .venv
python -m venv .venv
.\.venv\Scripts\Activate
pip install -r requirements.txt
```

---

## Quick Start
```powershell
cd Backend
python -m venv .venv
.\.venv\Scripts\Activate
pip install -r requirements.txt
cd ..
python -m uvicorn Backend.fastapi_main:app --reload --port 8000
```
