from datetime import date, datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, selectinload

from app.models import Cliente, Estancia, Operador, PagoMensualidad, Usuario, Vehiculo
from app.schemas.cliente import ClienteActualizar, ClienteCrear, ClienteRespuesta
from app.schemas.mensualidad import MensualidadPagoCrear, MensualidadPagoRespuesta


class ClienteError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        self.status_code = status_code
        self.detail = detail


TARIFAS_MENSUALES = {
    "MOTO": 30000,
    "AUTOMOVIL": 50000,
    "CAMIONETA": 60000,
}


def tarifa_mensual(tipo_vehiculo: str) -> int:
    try:
        return TARIFAS_MENSUALES[tipo_vehiculo]
    except KeyError:
        raise ClienteError(422, "Tipo de vehículo no válido para una mensualidad.") from None


def create_client(session: Session, data: ClienteCrear) -> ClienteRespuesta:
    try:
        with session.begin():
            vehiculo = None
            if data.placa is not None:
                vehiculo = session.scalar(
                    select(Vehiculo).where(Vehiculo.placa == data.placa).with_for_update()
                )
                if vehiculo is None:
                    raise ClienteError(404, "No existe un vehículo registrado con esa placa.")
                if not vehiculo.activo:
                    raise ClienteError(400, "No se puede asociar un vehículo inactivo a un cliente.")
                if vehiculo.cliente_id is not None:
                    raise ClienteError(409, "El vehículo ya está asociado a un cliente.")
            cliente = Cliente(
                codigo=f"TMP-{uuid4().hex}", nombre=data.nombre, telefono=data.telefono
            )
            session.add(cliente)
            session.flush()
            cliente.codigo = f"CL-{cliente.id:04d}"
            if vehiculo is not None:
                vehiculo.cliente = cliente
            session.flush()
            return ClienteRespuesta.model_validate(cliente)
    except ClienteError:
        session.rollback()
        raise
    except IntegrityError:
        session.rollback()
        raise ClienteError(409, "No se pudo asignar un código único al cliente.") from None
    except SQLAlchemyError:
        session.rollback()
        raise ClienteError(503, "No se pudo registrar el cliente.") from None


def list_clients(session: Session, offset: int, limit: int, incluir_inactivos: bool = False) -> dict:
    try:
        statement = select(Cliente)
        if not incluir_inactivos:
            statement = statement.where(Cliente.activo.is_(True))
        total = session.scalar(select(func.count()).select_from(statement.subquery())) or 0
        items = list(
            session.scalars(
                statement
                .options(selectinload(Cliente.vehiculos))
                .order_by(Cliente.codigo.desc())
                .offset(offset)
                .limit(limit)
            )
        )
        return {"items": items, "total": total, "offset": offset, "limit": limit}
    except SQLAlchemyError:
        session.rollback()
        raise ClienteError(503, "No se pudo consultar el registro de clientes.") from None


def update_client(session: Session, cliente_id: int, data: ClienteActualizar) -> ClienteRespuesta:
    try:
        cliente = session.scalar(select(Cliente).where(Cliente.id == cliente_id).with_for_update())
        if cliente is None:
            raise ClienteError(404, "Cliente no encontrado.")
        changes = data.model_dump(exclude_unset=True)
        if changes.get("activo") is False and cliente.activo:
            open_stay = session.scalar(
                select(Estancia.id)
                .join(Vehiculo, Vehiculo.id == Estancia.vehiculo_id)
                .where(Vehiculo.cliente_id == cliente.id, Estancia.salida.is_(None))
            )
            if open_stay is not None:
                raise ClienteError(400, "No se puede desactivar el cliente mientras uno de sus vehículos tenga una estancia abierta.")
        for field, value in changes.items():
            setattr(cliente, field, value)
        session.commit()
        session.refresh(cliente)
        return ClienteRespuesta.model_validate(cliente)
    except ClienteError:
        session.rollback()
        raise
    except SQLAlchemyError:
        session.rollback()
        raise ClienteError(503, "No se pudo actualizar el cliente.") from None


def register_monthly_payment(
    session: Session,
    cliente_id: int,
    data: MensualidadPagoCrear,
    current_user: Usuario | None = None,
) -> MensualidadPagoRespuesta:
    try:
        with session.begin():
            cliente = session.scalar(
                select(Cliente).where(Cliente.id == cliente_id).with_for_update()
            )
            if cliente is None:
                raise ClienteError(404, "Cliente no encontrado.")
            if not cliente.activo:
                raise ClienteError(400, "Reactiva el cliente antes de registrar una mensualidad.")
            vehiculo = session.scalar(
                select(Vehiculo).where(Vehiculo.cliente_id == cliente.id, Vehiculo.placa == data.placa)
            )
            if vehiculo is None:
                raise ClienteError(409, "La placa no está asociada a este cliente.")
            if not vehiculo.activo:
                raise ClienteError(400, "Reactiva el vehículo antes de registrar una mensualidad.")

            target_operador_id = None
            if current_user is not None and getattr(current_user, "operador_id", None) is not None:
                target_operador_id = current_user.operador_id
            elif data.operador_id is not None:
                target_operador_id = data.operador_id
            else:
                primer_operador = session.scalar(
                    select(Operador).where(Operador.activo.is_(True)).order_by(Operador.id)
                )
                if primer_operador is not None:
                    target_operador_id = primer_operador.id
                else:
                    raise ClienteError(400, "No hay un operador disponible para registrar el pago.")

            operador = session.get(Operador, target_operador_id)
            if operador is None:
                raise ClienteError(404, "Operador no encontrado.")
            if not operador.activo:
                raise ClienteError(400, "El operador está inactivo y no puede registrar pagos.")

            hoy = datetime.now(ZoneInfo("America/Bogota")).date()
            if cliente.vencimiento is None:
                inicio = hoy
                fin = hoy + timedelta(days=30)
            else:
                inicio = cliente.vencimiento
                fin = cliente.vencimiento + timedelta(days=30)

            valor = tarifa_mensual(vehiculo.tipo)
            pago = PagoMensualidad(
                cliente_id=cliente.id,
                operador_id=operador.id,
                vehiculo_id=vehiculo.id,
                valor=valor,
                metodo_pago=data.metodo_pago,
                fecha_inicio=inicio,
                fecha_fin=fin,
            )
            cliente.vencimiento = fin
            session.add(pago)
            session.flush()
            return MensualidadPagoRespuesta(
                id=pago.id,
                placa=vehiculo.placa,
                tipo_vehiculo=vehiculo.tipo,
                nombre_cliente=cliente.nombre,
                codigo_cliente=cliente.codigo,
                nombre_operador=operador.nombre,
                valor=pago.valor,
                metodo_pago=pago.metodo_pago,
                fecha_pago=pago.fecha_pago or datetime.now(timezone.utc),
                fecha_inicio=inicio,
                fecha_fin=fin,
            )
    except ClienteError:
        session.rollback()
        raise
    except SQLAlchemyError as error:
        session.rollback()
        sqlstate = getattr(getattr(error, "orig", None), "sqlstate", None)
        if sqlstate == "42P01":
            raise ClienteError(
                503,
                "Falta la tabla de pagos de mensualidad. Revisa y aplica la migración 0004.",
            ) from None
        raise ClienteError(
            503,
            "No se pudo guardar el pago. Verifica la conexión con PostgreSQL y la migración 0004.",
        ) from None


def list_monthly_payments(
    session: Session, cliente_id: int, offset: int, limit: int
) -> list[MensualidadPagoRespuesta]:
    try:
        if session.get(Cliente, cliente_id) is None:
            raise ClienteError(404, "Cliente no encontrado.")
        pagos = session.scalars(
            select(PagoMensualidad)
            .options(
                selectinload(PagoMensualidad.cliente),
                selectinload(PagoMensualidad.vehiculo),
                selectinload(PagoMensualidad.operador),
            )
            .where(PagoMensualidad.cliente_id == cliente_id)
            .order_by(PagoMensualidad.fecha_pago.desc(), PagoMensualidad.id.desc())
            .offset(offset)
            .limit(limit)
        )
        return [
            MensualidadPagoRespuesta(
                id=pago.id,
                placa=pago.vehiculo.placa,
                tipo_vehiculo=pago.vehiculo.tipo,
                nombre_cliente=pago.cliente.nombre,
                codigo_cliente=pago.cliente.codigo,
                nombre_operador=pago.operador.nombre,
                valor=pago.valor,
                metodo_pago=pago.metodo_pago,
                fecha_pago=pago.fecha_pago,
                fecha_inicio=pago.fecha_inicio,
                fecha_fin=pago.fecha_fin,
            )
            for pago in pagos
        ]
    except ClienteError:
        raise
    except SQLAlchemyError:
        session.rollback()
        raise ClienteError(503, "No se pudo consultar el historial de pagos.") from None
