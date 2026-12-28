"""pantry: remember amounts and what a meal used; one rating per dish without a plan

Revision ID: c4e8a2d6b913
Revises: a3d7f1c9e254
Create Date: 2026-12-28 16:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'c4e8a2d6b913'
down_revision: Union[str, Sequence[str], None] = 'a3d7f1c9e254'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('patient_pantry', sa.Column('in_stock', sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column('patient_meal_choices', sa.Column('pantry_used', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    # Keep the newest of any double ratings, then stop new ones: NULL plans count as equal.
    op.execute("""
        DELETE FROM meal_ratings a USING meal_ratings b
        WHERE a.patient_id = b.patient_id AND a.food_item_id = b.food_item_id
          AND a.recommendation_id IS NOT DISTINCT FROM b.recommendation_id AND a.id < b.id
    """)
    op.drop_constraint('uq_meal_rating', 'meal_ratings', type_='unique')
    op.create_unique_constraint('uq_meal_rating', 'meal_ratings', ['patient_id', 'food_item_id', 'recommendation_id'],
                                postgresql_nulls_not_distinct=True)


def downgrade() -> None:
    op.drop_constraint('uq_meal_rating', 'meal_ratings', type_='unique')
    op.create_unique_constraint('uq_meal_rating', 'meal_ratings', ['patient_id', 'food_item_id', 'recommendation_id'])
    op.drop_column('patient_meal_choices', 'pantry_used')
    # Without the column every row means "has it", so rows marked as not in stock must go.
    op.execute("DELETE FROM patient_pantry WHERE NOT in_stock")
    op.drop_column('patient_pantry', 'in_stock')
