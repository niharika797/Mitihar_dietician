"""add dish_allergens (the doctor's "contains" answer for dishes they add)

Revision ID: a3d7f1c9e254
Revises: e9a1c4b7d302
Create Date: 2026-12-28 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a3d7f1c9e254'
down_revision: Union[str, Sequence[str], None] = 'e9a1c4b7d302'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'dish_allergens',
        sa.Column('food_item_id', sa.Integer(), nullable=False),
        sa.Column('allergens', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('confirmed_by', sa.Integer(), nullable=True),
        sa.Column('confirmed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['confirmed_by'], ['doctors.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['food_item_id'], ['food_items.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('food_item_id'),
    )


def downgrade() -> None:
    op.drop_table('dish_allergens')
