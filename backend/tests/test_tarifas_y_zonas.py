from unittest.mock import MagicMock

import pytest

from app.models import Celda
from app.services.cliente import ClienteError, tarifa_mensual
from app.services.estancia import ServicioEstancia


@pytest.mark.parametrize(
    ("tipo", "valor"),
    [("MOTO", 30000), ("AUTOMOVIL", 50000), ("CAMIONETA", 60000)],
)
def test_tarifa_mensual_segun_tipo_de_vehiculo(tipo, valor):
    assert tarifa_mensual(tipo) == valor


def test_tarifa_mensual_rechaza_tipo_desconocido():
    with pytest.raises(ClienteError, match="Tipo de vehículo"):
        tarifa_mensual("PESADO")


@pytest.mark.parametrize(
    ("tipo", "codigo"),
    [("MOTO", "M-01"), ("AUTOMOVIL", "A-01"), ("CAMIONETA", "C-01")],
)
def test_sugerir_celda_usa_la_zona_del_tipo_de_vehiculo(tipo, codigo):
    cells = [
        Celda(id=1, codigo="A-01", tipo="AUTOMOVIL", estado="ACTIVA"),
        Celda(id=2, codigo="C-01", tipo="CAMIONETA", estado="ACTIVA"),
        Celda(id=3, codigo="M-01", tipo="MOTO", estado="ACTIVA"),
    ]
    session = MagicMock()
    session.scalars.return_value = cells

    suggested = ServicioEstancia(session).sugerir_celda(tipo)

    assert suggested.codigo == codigo


def test_celdas_disponibles_filtra_por_zona_y_consulta_solo_activas_libres():
    cells = [
        Celda(id=1, codigo="A-01", tipo="AUTOMOVIL", estado="ACTIVA"),
        Celda(id=2, codigo="M-01", tipo="MOTO", estado="ACTIVA"),
    ]
    session = MagicMock()
    session.scalars.return_value = cells

    available = ServicioEstancia(session).celdas_disponibles("MOTO")

    assert [cell.codigo for cell in available] == ["M-01"]
    statement = str(session.scalars.call_args.args[0]).lower()
    assert "celda.estado = " in statement
    assert "estancia.salida is null" in statement
