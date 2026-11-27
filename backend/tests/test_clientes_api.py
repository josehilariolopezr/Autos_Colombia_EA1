from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.database import get_session
from app.main import app
from app.models import Usuario


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("post", "/clientes", {"nombre": "Cliente Nuevo", "telefono": "3001234567"}),
        ("patch", "/clientes/1", {"nombre": "Nombre actualizado"}),
        ("patch", "/clientes/1", {"activo": False}),
        (
            "post",
            "/clientes/1/mensualidades",
            {"placa": "ABC123", "metodo_pago": "EFECTIVO"},
        ),
        ("get", "/clientes/1/mensualidades", None),
        ("patch", "/vehiculos/1", {"cliente_id": None}),
    ],
)
def test_operador_no_puede_ejecutar_acciones_administrativas(method, path, payload):
    operador = Usuario(
        id=2,
        nombre="Operador",
        documento="1000000002",
        correo="operador@autoscolombia.com",
        password_hash="hash",
        rol="OPERADOR",
        activo=True,
    )
    session = MagicMock()

    def override_session():
        yield session

    app.dependency_overrides[get_current_user] = lambda: operador
    app.dependency_overrides[get_session] = override_session
    try:
        with TestClient(app) as client:
            response = getattr(client, method)(path, json=payload) if payload is not None else getattr(client, method)(path)
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_session, None)

    assert response.status_code == 403
