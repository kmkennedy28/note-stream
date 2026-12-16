from fastapi import FastAPI

from material_previews import router as preview_router
app = FastAPI()
app.include_router(preview_router)

@app.get("/")
def main():
    return {"message": "Hello World"}
