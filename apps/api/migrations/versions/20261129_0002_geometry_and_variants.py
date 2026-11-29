"""home geometry document and variants

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-29

Existing homes get an empty single-floor geometry and an "Original" variant with an empty layout,
so every home always has at least one variant.
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

EMPTY_GEOMETRY = {
    "schemaVersion": 1,
    "floors": [
        {
            "id": "floor-0",
            "name": "Ground floor",
            "level": 0,
            "elevation": 0,
            "rooms": [],
            "walls": [],
            "openings": [],
        }
    ],
}
EMPTY_LAYOUT = {"schemaVersion": 1, "furniture": [], "materials": []}


def upgrade() -> None:
    op.add_column(
        "homes",
        sa.Column(
            "geometry",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text(f"'{json.dumps(EMPTY_GEOMETRY)}'::jsonb"),
        ),
    )
    op.alter_column("homes", "geometry", server_default=None)
    op.create_table(
        "variants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "home_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("layout", postgresql.JSONB(), nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("version >= 1", name="ck_variants_version_positive"),
    )
    op.create_index("ix_variants_home_id", "variants", ["home_id"])
    op.execute(
        sa.text(
            "INSERT INTO variants (id, home_id, name, layout, version, created_at, updated_at) "
            "SELECT gen_random_uuid(), id, 'Original', CAST(:layout AS jsonb), 1, now(), now() "
            "FROM homes"
        ).bindparams(layout=json.dumps(EMPTY_LAYOUT))
    )


def downgrade() -> None:
    op.drop_index("ix_variants_home_id", table_name="variants")
    op.drop_table("variants")
    op.drop_column("homes", "geometry")
