from datetime import date, datetime, timedelta, timezone
from unittest.mock import MagicMock
from zoneinfo import ZoneInfo

import pytest
from pydantic import ValidationError

from app.models import Cliente, Operador, Usuario, Vehiculo
from app.schemas.estancia import EntradaCrear
from app.schemas.mensualidad import MensualidadPagoCrear
from app.services.cliente import ClienteError, register_monthly_payment
from app.services.estancia import EstanciaError, ServicioEstancia


def _mock_session_and_models(
    vencimiento: date | None = None,
    cliente_activo: bool = True,
    vehiculo_tipo: str = "AUTOMOVIL",
    vehiculo_activo: bool = True,
    operador_activo: bool = True,
    operador_id: int = 5,
):
    session = MagicMock()
    session.begin.return_value.__enter__.return_value = session
    session.begin.return_value.__exit__.return_value = None

    def mock_add(obj):
        if hasattr(obj, "id") and getattr(obj, "id", None) is None:
            obj.id = 101

    session.add.side_effect = mock_add

    cliente = Cliente(
        id=1,
        codigo="CL-0001",
        nombre="Carlos Gomez",
        telefono="3001234567",
        vencimiento=vencimiento,
        activo=cliente_activo,
    )
    vehiculo = Vehiculo(
        id=10,
        placa="ABC123",
        color="Rojo",
        modelo=2024,
        marca="Mazda",
        tipo=vehiculo_tipo,
        cliente_id=cliente.id,
        activo=vehiculo_activo,
    )
    operador = Operador(
        id=operador_id,
        nombre="Laura Operadora",
        telefono="3009876543",
        activo=operador_activo,
    )

    def mock_scalar(statement):
        statement_str = str(statement).lower()
        if "from cliente" in statement_str:
            return cliente
        if "from vehiculo" in statement_str:
            return vehiculo
        if "from operador" in statement_str:
            return operador
        return None

    def mock_get(model_cls, pk):
        if model_cls is Operador and pk == operador.id:
            return operador
        if model_cls is Cliente and pk == cliente.id:
            return cliente
        if model_cls is Vehiculo and pk == vehiculo.id:
            return vehiculo
        return None

    session.scalar.side_effect = mock_scalar
    session.get.side_effect = mock_get

    return session, cliente, vehiculo, operador


def _authenticated_user(operador: Operador | None) -> Usuario:
    return Usuario(
        id=2,
        nombre="Usuario autenticado",
        documento="1000000002",
        correo="operador@autoscolombia.com",
        password_hash="hash",
        rol="OPERADOR",
        activo=True,
        operador_id=operador.id if operador else None,
    )


def test_primer_pago_mensualidad_exacto_30_dias():
    session, cliente, vehiculo, operador = _mock_session_and_models(vencimiento=None)
    data = MensualidadPagoCrear(placa="ABC123", metodo_pago="EFECTIVO")
    current_user = _authenticated_user(operador)

    hoy = datetime.now(ZoneInfo("America/Bogota")).date()
    respuesta = register_monthly_payment(session, cliente_id=1, data=data, current_user=current_user)

    assert respuesta.fecha_inicio == hoy
    assert respuesta.fecha_fin == hoy + timedelta(days=30)
    assert cliente.vencimiento == hoy + timedelta(days=30)
    assert respuesta.valor == 50000
    assert respuesta.nombre_operador == operador.nombre
    assert respuesta.metodo_pago == "EFECTIVO"
    assert session.add.called


def test_pago_anticipado_suma_30_dias_desde_corte_futuro():
    hoy = datetime.now(ZoneInfo("America/Bogota")).date()
    corte_futuro = hoy + timedelta(days=12)
    session, cliente, vehiculo, operador = _mock_session_and_models(vencimiento=corte_futuro)
    data = MensualidadPagoCrear(placa="ABC123", metodo_pago="TRANSFERENCIA")

    respuesta = register_monthly_payment(
        session, cliente_id=1, data=data, current_user=_authenticated_user(operador)
    )

    assert respuesta.fecha_inicio == corte_futuro
    assert respuesta.fecha_fin == corte_futuro + timedelta(days=30)
    assert cliente.vencimiento == corte_futuro + timedelta(days=30)
    assert respuesta.metodo_pago == "TRANSFERENCIA"


def test_pago_en_mora_suma_30_dias_desde_corte_vencido_sin_correr_fecha():
    hoy = datetime.now(ZoneInfo("America/Bogota")).date()
    corte_vencido = hoy - timedelta(days=15)
    session, cliente, vehiculo, operador = _mock_session_and_models(vencimiento=corte_vencido)
    data = MensualidadPagoCrear(placa="ABC123", metodo_pago="TARJETA")

    respuesta = register_monthly_payment(
        session, cliente_id=1, data=data, current_user=_authenticated_user(operador)
    )

    assert respuesta.fecha_inicio == corte_vencido
    assert respuesta.fecha_fin == corte_vencido + timedelta(days=30)
    assert cliente.vencimiento == corte_vencido + timedelta(days=30)
    assert respuesta.fecha_fin == hoy + timedelta(days=15)
    assert respuesta.fecha_pago.astimezone(ZoneInfo("America/Bogota")).date() == hoy
    assert respuesta.fecha_pago.date() != respuesta.fecha_inicio


def test_rechazo_pago_con_cliente_inactivo():
    session, cliente, vehiculo, operador = _mock_session_and_models(cliente_activo=False)
    data = MensualidadPagoCrear(placa="ABC123", metodo_pago="EFECTIVO")

    with pytest.raises(ClienteError) as exc_info:
        register_monthly_payment(
            session, cliente_id=1, data=data, current_user=_authenticated_user(operador)
        )

    assert exc_info.value.status_code == 400
    assert "Reactiva el cliente" in exc_info.value.detail


def test_rechazo_ingreso_estancia_cliente_inactivo():
    session = MagicMock()
    cliente_inactivo = Cliente(
        id=7,
        codigo="CL-0007",
        nombre="Inactivo Perez",
        telefono="3000000000",
        vencimiento=datetime.now(ZoneInfo("America/Bogota")).date() + timedelta(days=10),
        activo=False,
    )
    vehiculo = Vehiculo(
        id=20,
        placa="XYZ789",
        color="Blanco",
        modelo=2025,
        marca="Renault",
        tipo="AUTOMOVIL",
        cliente_id=7,
        activo=True,
    )

    def mock_scalar(statement):
        statement_str = str(statement).lower()
        if "from vehiculo" in statement_str:
            return vehiculo
        return None

    session.scalar.side_effect = mock_scalar
    session.get.side_effect = lambda model_cls, pk: cliente_inactivo if model_cls is Cliente else None

    servicio = ServicioEstancia(session)
    data = EntradaCrear(placa="XYZ789", celda_id=1)

    with pytest.raises(EstanciaError) as exc_info:
        servicio.entrada(
            data,
            current_user=_authenticated_user(
                Operador(id=1, nombre="Operador", telefono="3001234567")
            ),
        )

    assert exc_info.value.status_code == 422
    assert "cliente asociado está inactivo" in exc_info.value.detail


def test_asigna_al_operador_vinculado_a_la_sesion_autenticada():
    session, cliente, vehiculo, operador_sesion = _mock_session_and_models(operador_id=8)

    def mock_get(model_cls, pk):
        if model_cls is Operador:
            return operador_sesion if pk == 8 else None
        if model_cls is Cliente and pk == cliente.id:
            return cliente
        if model_cls is Vehiculo and pk == vehiculo.id:
            return vehiculo
        return None

    session.get.side_effect = mock_get

    data = MensualidadPagoCrear(placa="ABC123", metodo_pago="EFECTIVO")
    current_user = _authenticated_user(operador_sesion)

    respuesta = register_monthly_payment(session, cliente_id=1, data=data, current_user=current_user)
    assert respuesta.nombre_operador == operador_sesion.nombre


def test_rechaza_pago_si_usuario_no_tiene_operador_vinculado():
    session, cliente, vehiculo, operador = _mock_session_and_models()
    data = MensualidadPagoCrear(placa="ABC123", metodo_pago="EFECTIVO")

    with pytest.raises(ClienteError) as exc_info:
        register_monthly_payment(
            session, cliente_id=1, data=data, current_user=_authenticated_user(None)
        )

    assert exc_info.value.status_code == 400
    assert "no tiene un operador asociado" in exc_info.value.detail


def test_solicitud_no_permite_indicar_un_operador():
    with pytest.raises(ValidationError):
        MensualidadPagoCrear.model_validate({
            "placa": "ABC123",
            "metodo_pago": "EFECTIVO",
            "operador_id": 99,
        })
