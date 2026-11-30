"""ai_providers.default_model_id: the model a provider is tested with and starts routes with

Picked automatically (best general-purpose, low-cost model) when models are loaded; the admin can change it.

Revision ID: 0015
Revises: 0014
Create Date: 2026-11-29 18:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015"
down_revision: Union[str, None] = "0014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("ai_providers", sa.Column("default_model_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_ai_provider_default_model", "ai_providers", "ai_models", ["default_model_id"], ["id"], ondelete="SET NULL")
    # Existing providers: the oldest active model becomes the default so "Test connection" works straight away.
    op.execute(
        """
        UPDATE ai_providers p SET default_model_id = (
            SELECT m.id FROM ai_models m WHERE m.provider_id = p.id AND m.status = 'active' ORDER BY m.created_at, m.model_name LIMIT 1)
        WHERE p.default_model_id IS NULL
        """
    )


def downgrade() -> None:
    op.drop_constraint("fk_ai_provider_default_model", "ai_providers", type_="foreignkey")
    op.drop_column("ai_providers", "default_model_id")
