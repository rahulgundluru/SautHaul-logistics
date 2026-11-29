"""ai_providers.vendor: which catalogue preset a provider was created from

Branding only. `kind` still decides how a provider is called. Existing providers are matched to a preset by name.

Revision ID: 0014
Revises: 0013
Create Date: 2026-11-29 12:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: Union[str, None] = "0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("ai_providers", sa.Column("vendor", sa.String(length=40), nullable=True))
    op.execute(
        """
        UPDATE ai_providers SET vendor = CASE
            WHEN lower(name) LIKE '%azure%' THEN 'azure_openai'
            WHEN lower(name) LIKE '%anthropic%' THEN 'anthropic'
            WHEN lower(name) LIKE '%gemini%' OR lower(name) LIKE '%google%' THEN 'google'
            WHEN lower(name) LIKE '%openrouter%' THEN 'openrouter'
            WHEN lower(name) LIKE '%together%' THEN 'together'
            WHEN lower(name) LIKE '%groq%' THEN 'groq'
            WHEN lower(name) LIKE '%ollama%' THEN 'ollama'
            WHEN lower(name) LIKE '%vllm%' THEN 'vllm'
            WHEN lower(name) LIKE '%openai%' THEN 'openai'
            ELSE NULL END
        WHERE vendor IS NULL AND kind <> 'mock'
        """
    )


def downgrade() -> None:
    op.drop_column("ai_providers", "vendor")
