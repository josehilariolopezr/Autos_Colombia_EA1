from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError

from app.models import Cliente
from app.schemas.cliente import ClienteActualizar
from app.services.cliente import update_client


def test_actualiza_nombre_y_telefono_sin_cambiar_el_estado() -> None:
    client = Cliente(
        id=1,
        codigo="CL-0001",
        nombre="Nombre anterior",
        telefono="3000000000",
        activo=True,
    )
    session = MagicMock()
    session.scalar.return_value = client

    updated = update_client(
        session,
        1,
        ClienteActualizar(nombre="  Ana Pérez ", telefono=" 3101234567 "),
    )

    assert updated.nombre == "Ana Pérez"
    assert updated.telefono == "3101234567"
    assert updated.activo is True
    session.commit.assert_called_once()


@pytest.mark.parametrize("payload", [{}, {"nombre": None}, {"telefono": None}, {"activo": None}])
def test_rechaza_actualizaciones_vacias_o_nulas(payload: dict) -> None:
    with pytest.raises(ValidationError):
        ClienteActualizar.model_validate(payload)


def test_conserva_actualizacion_solo_de_estado() -> None:
    assert ClienteActualizar(activo=False).model_dump(exclude_unset=True) == {"activo": False}
