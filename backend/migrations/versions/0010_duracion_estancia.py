"""Persiste la duración en minutos al cerrar una estancia.

Revision ID: 0010
Revises: 0009
"""

from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("estancia", sa.Column("duracion_minutos", sa.Integer(), nullable=True))
    op.execute(
        """
        UPDATE estancia
        SET duracion_minutos = GREATEST(
            1,
            ROUND(EXTRACT(EPOCH FROM (salida - entrada)) / 60)::integer
        )
        WHERE salida IS NOT NULL
        """
    )
    op.create_check_constraint(
        "ck_estancia_duracion_minutos",
        "estancia",
        "(salida IS NULL AND duracion_minutos IS NULL) OR "
        "(salida IS NOT NULL AND duracion_minutos IS NOT NULL AND duracion_minutos >= 1)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_estancia_duracion_minutos", "estancia", type_="check")
    op.drop_column("estancia", "duracion_minutos")
