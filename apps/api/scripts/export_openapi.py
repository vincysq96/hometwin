"""Write the OpenAPI document (the API contract) to packages/api-client/openapi.json."""

import json
import sys
from pathlib import Path

from pydantic import SecretStr

from hometwin_api.main import create_app
from hometwin_api.settings import Settings

OUT = Path(__file__).resolve().parents[3] / "packages" / "api-client" / "openapi.json"

settings = Settings(
    environment="development",
    database_url=SecretStr("postgresql+asyncpg://unused/unused"),
    redis_url=SecretStr("redis://unused"),
)
spec = create_app(settings).openapi()
text = json.dumps(spec, indent=2, sort_keys=True) + "\n"
if "--check" in sys.argv:
    if not OUT.exists() or OUT.read_text("utf8") != text:
        sys.exit("openapi.json is out of date: run `make codegen`")
    print("openapi.json is up to date")
else:
    OUT.write_text(text, "utf8", newline="\n")
    print(f"wrote {OUT}")
