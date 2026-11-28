# AUTO-GENERATED from schema/scene.v1.schema.json by codegen.py. Do not edit.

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
    ceilingHeight: Annotated[
        StrictFloat,
        Field(
            description="A positive length in metres, bounded to keep documents sane (max 1 km).",
            gt=0.0,
            le=1000.0,
            title="Length",
        ),
    ]
    provenance: Provenance | None = None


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


class LayerData(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    layerVersion: Annotated[StrictInt, Field(ge=1)]
    data: dict[str, Any]


class HomeGeometry(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schemaVersion: Literal[1]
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
    schemaVersion: Literal[1]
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


class HomeScene(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schemaVersion: Literal[1]
    geometry: HomeGeometry
    variant: VariantLayout
