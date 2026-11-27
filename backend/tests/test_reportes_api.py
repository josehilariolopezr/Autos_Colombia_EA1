from datetime import date, datetime, timezone
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.database import get_session
from app.main import app


class FakeSession:
    def __init__(self):
        self.statements = []

    def execute(self, statement):
        self.statements.append(statement)
        if len(self.statements) == 1:
            stay = SimpleNamespace(
                id=10,
                entrada=datetime(2026, 11, 21, 14, tzinfo=timezone.utc),
                salida=None,
            )
            vehicle = SimpleNamespace(placa="ABC123")
            cell = SimpleNamespace(codigo="A-01")
            client = SimpleNamespace(nombre="Ana Pérez")
            entry_operator = SimpleNamespace(nombre="Luis")
            return SimpleNamespace(
                all=lambda: [(stay, vehicle, cell, client, entry_operator, None)]
            )

        payment = SimpleNamespace(
            id=20,
            fecha_pago=datetime(2026, 11, 21, 15, tzinfo=timezone.utc),
            metodo_pago="EFECTIVO",
            valor=120000,
            fecha_inicio=date(2026, 11, 21),
            fecha_fin=date(2026, 12, 20),
        )
        return SimpleNamespace(
            all=lambda: [
                (
                    payment,
                    SimpleNamespace(nombre="Luis"),
                    SimpleNamespace(nombre="Ana Pérez"),
                    SimpleNamespace(placa="ABC123"),
                )
            ]
        )

    def rollback(self):
        raise AssertionError("Una consulta exitosa no debe revertirse.")


def test_reportes_operativos_incluye_nombres_y_aplica_filtros():
    session = FakeSession()

    def override_session():
        yield session

    app.dependency_overrides[get_session] = override_session
    try:
        with TestClient(app) as client:
            response = client.get(
                "/reportes/operativos",
                params={"fecha": "2026-11-21", "operador_id": 4, "busqueda": "Ana"},
            )
    finally:
        app.dependency_overrides.pop(get_session, None)

    assert response.status_code == 200
    assert response.json() == {
        "estancias_recientes": [
            {
                "id": 10,
                "placa": "ABC123",
                "celda": "A-01",
                "entrada": "2026-11-21T14:00:00Z",
                "salida": None,
                "cliente_nombre": "Ana Pérez",
                "operador_entrada_nombre": "Luis",
                "operador_salida_nombre": None,
            }
        ],
        "pagos_mensualidad": [
            {
                "id": 20,
                "fecha_pago": "2026-11-21T15:00:00Z",
                "operador_nombre": "Luis",
                "cliente_nombre": "Ana Pérez",
                "placa": "ABC123",
                "metodo_pago": "EFECTIVO",
                "valor": 120000,
                "fecha_inicio": "2026-11-21",
                "fecha_fin": "2026-12-20",
            }
        ],
    }

    for statement in session.statements:
        params = statement.compile().params.values()
        assert 4 in params
        assert "%Ana%" in params
        assert any(
            isinstance(value, datetime) and value.date() == date(2026, 11, 21)
            for value in params
        )


def test_reportes_operativos_rechaza_parametros_invalidos():
    with TestClient(app) as client:
        assert client.get("/reportes/operativos?fecha=no-es-fecha").status_code == 422
        assert client.get("/reportes/operativos?operador_id=0").status_code == 422
        assert client.get("/reportes/uso-estancia-mensual?mes=13&anio=2026").status_code == 422
