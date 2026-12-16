from fastapi import FastAPI

from material_previews import router as preview_router

app = FastAPI(title="Note Stream")
app.include_router(preview_router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}
