from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

from app.services.reporte import get_reporte_estancia_mensual


def _row(stay_id, client_id, client_name, code, plate, cell, minutes, entry_minute):
    entry = datetime(2026, 11, 12, 12, tzinfo=timezone.utc) + timedelta(minutes=entry_minute)
    stay = SimpleNamespace(
        id=stay_id,
        entrada=entry,
        salida=entry + timedelta(minutes=minutes),
        duracion_minutos=minutes,
    )
    vehicle = SimpleNamespace(placa=plate)
    parking_cell = SimpleNamespace(codigo=cell)
    client = SimpleNamespace(id=client_id, nombre=client_name, codigo=code)
    return stay, vehicle, parking_cell, client


def test_reporte_mensual_rankea_por_minutos_busca_placa_y_detalla_cliente():
    rows = [
        _row(1, 10, "Ana Pérez", "CL-010", "ABC123", "A-01", 45, 0),
        _row(2, 10, "Ana Pérez", "CL-010", "XYZ789", "A-02", 75, 120),
        _row(3, 20, "Luis Díaz", "CL-020", "BETA456", "M-01", 60, 240),
    ]
    session = Mock()
    session.execute.return_value.all.return_value = rows

    report = get_reporte_estancia_mensual(session, mes=11, anio=2026)
    assert [item.cliente_id for item in report.ranking] == [10, 20]
    assert report.ranking[0].posicion == 1
    assert report.ranking[0].placas == ["ABC123", "XYZ789"]
    assert report.ranking[0].total_ingresos == 2
    assert report.ranking[0].total_duracion_minutos == 120
    assert report.ranking[0].promedio_minutos_visita == 60
    assert report.detalle_cliente is None

    filtered = get_reporte_estancia_mensual(
        session,
        mes=11,
        anio=2026,
        busqueda="beta",
    )
    assert [item.cliente_id for item in filtered.ranking] == [20]

    detail = get_reporte_estancia_mensual(
        session,
        mes=11,
        anio=2026,
        cliente_id=10,
        busqueda="does-not-match",
    )
    assert detail.detalle_cliente is not None
    assert detail.detalle_cliente.total_duracion_minutos == 120
    assert detail.detalle_cliente.total_ingresos == 2
    assert [stay.placa for stay in detail.detalle_cliente.estancias] == ["ABC123", "XYZ789"]
    assert all(stay.fecha_salida is not None for stay in detail.detalle_cliente.estancias)

    statement = session.execute.call_args.args[0]
    assert "estancia.entrada >=" in str(statement)
    params = statement.compile().params.values()
    assert any(
        isinstance(value, datetime) and value.month == 11 and value.day == 1
        for value in params
    )
