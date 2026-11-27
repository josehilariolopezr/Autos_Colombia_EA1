from fastapi.testclient import TestClient
import pytest

from app.main import app
from app.schemas.estancia import EntradaCrear, SalidaCrear


def test_openapi_y_salud():
    with TestClient(app) as client:
        schema = client.get('/openapi.json').json()
        for path, method in [('/estancias/entrada', 'post'), ('/estancias/salida', 'post'),
                             ('/estancias/celdas-disponibles', 'get'),
                             ('/estancias/vehiculo/{placa}', 'get')]:
            assert method in schema['paths'][path]
        assert client.get('/health').json() == {'status': 'ok'}


@pytest.mark.parametrize('payload', [
    {}, {'placa': ' ', 'celda_id': 1, 'operador_id': 1},
    {'placa': None, 'celda_id': 1, 'operador_id': 1},
    {'placa': 'TEST', 'celda_id': 0, 'operador_id': 1},
    {'placa': 'TEST', 'celda_id': True, 'operador_id': 1},
    {'placa': 'TEST', 'celda_id': '1', 'operador_id': 1},
    {'placa': 'TEST', 'celda_id': 1, 'operador_id': 1, 'entrada': '2026-01-01'},
])
def test_entrada_invalida(payload):
    with TestClient(app) as client:
        assert client.post('/estancias/entrada', json=payload).status_code == 422


def test_operador_id_es_opcional_en_schemas_de_entrada_y_salida():
    assert EntradaCrear(placa='TEST', celda_id=1).operador_id is None
    assert EntradaCrear(placa='TEST', celda_id=1, operador_id=99).operador_id == 99
    assert SalidaCrear(placa='TEST').operador_id is None
    assert SalidaCrear(placa='TEST', operador_id=99).operador_id == 99


def test_salida_no_admite_celda_ni_fecha():
    with TestClient(app) as client:
        for extra in ({'celda_id': 1}, {'salida': '2026-01-01'}, {'id': 1}):
            assert client.post('/estancias/salida', json={'placa': 'TEST', 'operador_id': 1, **extra}).status_code == 422
        assert client.get('/estancias/vehiculo/%20%20').status_code == 422
