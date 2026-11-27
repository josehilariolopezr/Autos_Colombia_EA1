from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock, call

import pytest

from app.models import Operador, Vehiculo
from app.routers.novedades import create
from app.schemas.novedad import NovedadCreate
from app.services.novedad import NovedadError


def _session_for_novedad() -> tuple[Mock, Vehiculo]:
    vehicle = Vehiculo(
        placa="ABC123",
        color="Azul",
        modelo=2025,
        marca="Marca",
        tipo="AUTOMOVIL",
    )
    vehicle.id = 1
    operator = Operador(nombre="Operador autenticado", telefono="3001234567")
    operator.id = 4
    operator.activo = True
    session = Mock()
    session.get.side_effect = lambda model, identifier: {
        Vehiculo: vehicle,
        Operador: operator,
    }.get(model) if identifier in {1, 4} else None

    def flush() -> None:
        row = session.add.call_args.args[0]
        row.id = 10
        row.vehiculo_id = vehicle.id
        row.operador_id = operator.id
        row.estancia_id = None
        row.fecha_registro = datetime(2026, 10, 19, tzinfo=timezone.utc)

    session.flush.side_effect = flush
    return session, vehicle


def test_create_novedad_uses_authenticated_operator_not_client_operator_id():
    session, _ = _session_for_novedad()
    data = NovedadCreate(
        vehiculo_id=1,
        operador_id=99,
        descripcion="Revisar el estado del vehículo.",
    )

    result = create(data, session, SimpleNamespace(operador_id=4))

    assert result.operador_id == 4
    assert result.nombre_operador == "Operador autenticado"
    assert session.get.call_args_list == [
        call(Vehiculo, 1),
        call(Operador, 4),
    ]
    session.commit.assert_called_once()


def test_create_novedad_rejects_session_without_operator_link():
    session, _ = _session_for_novedad()
    data = NovedadCreate(vehiculo_id=1, descripcion="Revisar el estado.")

    with pytest.raises(NovedadError, match="no está vinculada a un operador"):
        create(data, session, SimpleNamespace(operador_id=None))

    session.get.assert_not_called()
    session.rollback.assert_called_once()
