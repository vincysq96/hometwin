# AUTO-GENERATED from schema/scene.v2.schema.json by codegen.py. Do not edit.

from __future__ import annotations

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    StringConstraints,
)
from typing import Annotated, Any, Literal


class Vec2(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    x: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]
    z: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]


class Vec3(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    x: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]
    y: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]
    z: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]


class Size3(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    x: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    y: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    z: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]


class Scale3(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    x: Annotated[StrictFloat, Field(gt=0.0, le=100.0)]
    y: Annotated[StrictFloat, Field(gt=0.0, le=100.0)]
    z: Annotated[StrictFloat, Field(gt=0.0, le=100.0)]


class Provenance(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    source: Literal["manual", "text", "ai"]
    confidence: Annotated[StrictFloat | None, Field(ge=0.0, le=1.0)] = None
    reviewed: Annotated[
        StrictBool | None,
        Field(description="True once the user accepted or edited an AI proposal."),
    ] = None


class Wall(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    start: Vec2
    end: Vec2
    thickness: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    height: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    provenance: Provenance | None = None


class Opening(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    wallId: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    kind: Literal["door", "window", "passage"]
    offset: Annotated[StrictFloat, Field(ge=0.0, le=1000.0)]
    width: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    height: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    sillHeight: Annotated[StrictFloat, Field(ge=0.0, le=1000.0)]
    provenance: Provenance | None = None


class LayerData(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    layerVersion: Annotated[StrictInt, Field(ge=1)]
    data: dict[str, Any]


class FurnitureItem(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    assetId: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    floorId: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    roomId: Annotated[
        StrictStr | None,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ] = None
    label: Annotated[StrictStr | None, Field(max_length=120)] = None
    position: Vec3
    rotationY: Annotated[StrictFloat, Field(ge=-7.0, le=7.0)]
    scale: Scale3
    dimensions: Size3
    locked: StrictBool | None = None
    provenance: Provenance | None = None


class MaterialAssignment(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    targetKind: Literal["roomFloor", "roomCeiling", "wall"]
    targetId: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    materialId: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]


class VariantLayout(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schemaVersion: Literal[2]
    styleId: Annotated[
        StrictStr | None,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ] = None
    furniture: Annotated[list[FurnitureItem], Field(max_length=5000)]
    materials: Annotated[list[MaterialAssignment], Field(max_length=10000)]


class Plane(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    a: Annotated[StrictFloat, Field(ge=-10.0, le=10.0)]
    b: Annotated[StrictFloat, Field(ge=-10.0, le=10.0)]
    c: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]


class CeilingPreset1(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["flat"]
    height: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]


class CeilingPreset2(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["shed"]
    lowHeight: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    highHeight: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    riseAngle: Annotated[
        StrictFloat,
        Field(
            description="Direction in which the ceiling rises (radians, 0 = +X).", ge=-7.0, le=7.0
        ),
    ]


class CeilingPreset3(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["gable"]
    eaveHeight: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    ridgeHeight: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    ridgeAngle: Annotated[
        StrictFloat,
        Field(description="Direction of the ridge line (radians, 0 = along +X).", ge=-7.0, le=7.0),
    ]
    ridgeOffset: Annotated[
        StrictFloat,
        Field(
            description="Ridge position across the room as a fraction of its width (0 = centred).",
            ge=-0.5,
            le=0.5,
        ),
    ]


class CeilingPreset4(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["custom"]


class Ceiling(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    planes: Annotated[list[Plane], Field(max_length=16, min_length=1)]
    preset: Annotated[
        CeilingPreset1 | CeilingPreset2 | CeilingPreset3 | CeilingPreset4,
        Field(
            description="How the planes were made in the editor (for re-editing). The planes are the truth.",
            title="CeilingPreset",
        ),
    ]


class Beam(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    start: Vec3
    end: Vec3
    width: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=2.0,
            title="Length",
        ),
    ]
    height: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=2.0,
            title="Length",
        ),
    ]
    materialId: Annotated[
        StrictStr | None,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ] = None


class Skylight(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    center: Vec2
    width: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=5.0,
            title="Length",
        ),
    ]
    length: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=5.0,
            title="Length",
        ),
    ]
    rotation: Annotated[StrictFloat, Field(description="Radians around +Y.", ge=-7.0, le=7.0)]


class FloorVoid(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    outline: Annotated[list[Vec2], Field(max_length=64, min_length=3)]


class Stair(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    kind: Literal["straight", "l", "u", "spiral"]
    toFloorId: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    origin: Annotated[
        Vec2,
        Field(description="Centre of the first step's front edge (spiral: centre of the column)."),
    ]
    rotation: Annotated[StrictFloat, Field(description="Radians around +Y.", ge=-7.0, le=7.0)]
    width: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=3.0,
            title="Length",
        ),
    ]
    run: Annotated[
        StrictFloat,
        Field(
            description="Horizontal length of the first flight (spiral: outer diameter).",
            gt=0.0,
            le=20.0,
            title="Length",
        ),
    ]
    steps: Annotated[StrictInt, Field(ge=2, le=40)]
    turn: Literal["left", "right"]


class Room(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    name: Annotated[StrictStr, Field(max_length=120, min_length=1)]
    type: Annotated[
        Literal[
            "living",
            "kitchen",
            "dining",
            "bedroom",
            "bathroom",
            "office",
            "hallway",
            "storage",
            "laundry",
            "balcony",
            "other",
        ],
        Field(title="RoomType"),
    ]
    outline: Annotated[list[Vec2], Field(max_length=256, min_length=3)]
    provenance: Provenance | None = None
    ceiling: Ceiling
    beams: Annotated[list[Beam] | None, Field(max_length=200)] = None
    skylights: Annotated[list[Skylight] | None, Field(max_length=50)] = None


class Floor(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: Annotated[
        StrictStr,
        Field(
            description="Stable client- or server-generated identifier (UUID recommended).",
            pattern="^[A-Za-z0-9_-]{1,64}$",
            title="Id",
        ),
    ]
    name: Annotated[StrictStr, Field(max_length=120, min_length=1)]
    level: Annotated[StrictInt, Field(ge=-10, le=200)]
    elevation: Annotated[
        StrictFloat,
        Field(description="A coordinate in metres.", ge=-10000.0, le=10000.0, title="Coordinate"),
    ]
    rooms: Annotated[list[Room], Field(max_length=500)]
    walls: Annotated[list[Wall], Field(max_length=5000)]
    openings: Annotated[list[Opening], Field(max_length=5000)]
    stairs: Annotated[list[Stair] | None, Field(max_length=50)] = None
    voids: Annotated[list[FloorVoid] | None, Field(max_length=50)] = None


class HomeGeometry(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schemaVersion: Literal[2]
    floors: Annotated[list[Floor], Field(max_length=50, min_length=1)]
    layers: Annotated[
        dict[
            Annotated[
                str, StringConstraints(pattern=r"^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$", strict=True)
            ],
            LayerData,
        ]
        | None,
        Field(max_length=64),
    ] = None


class HomeScene(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schemaVersion: Literal[2]
    geometry: HomeGeometry
    variant: VariantLayout
