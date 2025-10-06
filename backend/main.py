from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
import httpx
import os


UPSTREAM = "https://api-pub.bitfinex.com/v2/candles/trade:4h:tBTCUSD/hist"
DIST_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")

app = FastAPI(title="cryptotester API", docs_url=None, redoc_url=None)

# CORS: allow browser access directly
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/candles")
async def candles(request: Request):
    params = dict(request.query_params)
    # Sanitize known params if present
    query = {}
    for key in ("start", "end", "limit", "sort"):
        if key in params:
            query[key] = params[key]

    async with httpx.AsyncClient(timeout=httpx.Timeout(15.0)) as client:
        try:
            r = await client.get(UPSTREAM, params=query, headers={"User-Agent": "cryptotester/1.0"})
            r.raise_for_status()
        except httpx.HTTPError as e:
            raise HTTPException(status_code=502, detail=str(e))

    # Pass-through JSON body
    return JSONResponse(content=r.json(), headers={"Cache-Control": "no-store"})


# Serve built frontend if available
if os.path.isdir(DIST_DIR):
    app.mount("/", StaticFiles(directory=DIST_DIR, html=True), name="frontend")
else:
    @app.get("/")
    def root():
        return {
            "message": "Frontend build missing. Run 'npm install && npm run build' inside frontend/ then restart backend.",
        }

