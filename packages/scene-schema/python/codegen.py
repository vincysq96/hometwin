"""Generate Pydantic v2 models from the JSON Schema source of truth (run via `make codegen`)."""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCHEMA = ROOT.parent / "schema" / "scene.v1.schema.json"
OUT = ROOT / "src" / "hometwin_scene_schema" / "generated" / "models_v1.py"

cmd = [
    sys.executable,
    "-m",
    "datamodel_code_generator",
    "--input",
    str(SCHEMA),
    "--input-file-type",
    "jsonschema",
    "--output",
    str(OUT),
    "--output-model-type",
    "pydantic_v2.BaseModel",
    "--target-python-version",
    "3.12",
    "--use-annotated",
    "--use-standard-collections",
    "--use-union-operator",
    "--field-constraints",
    "--extra-fields",
    "forbid",
    "--strict-types",
    "str",
    "int",
    "float",
    "bool",
    "--use-title-as-name",
    "--enum-field-as-literal",
    "all",
    "--disable-timestamp",
    "--collapse-root-models",
    "--formatters",
    "ruff-format",
    "--custom-file-header",
    "# AUTO-GENERATED from schema/scene.v1.schema.json by codegen.py. Do not edit.",
]
subprocess.run(cmd, check=True)  # noqa: S603
# Ship the schema itself so the runtime can validate with the same JSON Schema as Ajv.
shutil.copyfile(SCHEMA, OUT.parent / "scene.v1.schema.json")
(OUT.parent / "__init__.py").touch()
print(f"scene-schema: generated {OUT.relative_to(ROOT)}")
