
# Chat WS — Heroku & Railway Ready

## Deploy on Heroku
1. Push this repo to GitHub.
2. Create a Heroku app → Connect GitHub → Enable deploys.
3. Settings → Config Vars:
   - `JWT_SECRET` = (random long string)
   - `DATABASE_URL` = (added automatically if you add Heroku Postgres)
4. Resources → Add-on → **Heroku Postgres** (Mini is fine).
5. Deploy.

The app auto-detects `DATABASE_URL` and uses **PostgreSQL**.
If `DATABASE_URL` is missing, it falls back to **SQLite** (`chat.db`), but note: Heroku's FS is ephemeral → data will reset on restart/redeploy.

## Deploy on Railway
1. New Project → Deploy from GitHub.
2. Variables:
   - `JWT_SECRET` = (random long string)
   - (Option A) `DATABASE_URL` → add **Railway Postgres**.
   - (Option B) Use SQLite with a **Persistent Volume** and set env `SQLITE_PATH=/data/chat.db`, and attach a volume mounted at `/data`.
3. Service → Start Command:
   ```
   uvicorn server:app --host 0.0.0.0 --port $PORT
   ```

## Notes
- Single process is recommended (no multiple workers) since WebSocket hub is in-memory.
- Static files served from `/static` folder.
- Notifications work via WebSocket + Notification API (browser permission required).
