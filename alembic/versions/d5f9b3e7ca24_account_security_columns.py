"""doctors and admins: when the password last changed, last used MFA code

Revision ID: d5f9b3e7ca24
Revises: c4e8a2d6b913
Create Date: 2026-12-28 22:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd5f9b3e7ca24'
down_revision: Union[str, Sequence[str], None] = 'c4e8a2d6b913'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for table in ('doctors', 'admins'):
        op.add_column(table, sa.Column('password_changed_at', sa.DateTime(timezone=True), nullable=True))
        op.add_column(table, sa.Column('mfa_last_step', sa.Integer(), nullable=True))


def downgrade() -> None:
    for table in ('doctors', 'admins'):
        op.drop_column(table, 'mfa_last_step')
        op.drop_column(table, 'password_changed_at')
