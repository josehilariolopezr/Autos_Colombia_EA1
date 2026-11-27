from datetime import datetime, timezone
from functools import wraps
from zoneinfo import ZoneInfo

from sqlalchemy import and_, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    Celda,
    Cliente,
    Estancia,
    Operador,
    Usuario,
    Vehiculo,
    calcular_duracion_minutos,
    required_text,
)
from app.schemas.estancia import (
    EntradaCrear, SalidaCrear, EstanciaRespuesta, EstanciaSalidaRespuesta, EstanciaAbiertaRespuesta,
    EstadoVehiculoRespuesta,
)
from app.schemas.vehiculo import VehiculoRespuesta


class EstanciaError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        self.status_code = status_code
        self.detail = detail


ZONAS_POR_TIPO = {
    "MOTO": ("M",),
    "AUTOMOVIL": ("A",),
    "CAMIONETA": ("C",),
}


def transaccion(operation):
    """Una transacción por solicitud; materializa la respuesta antes del commit."""
    @wraps(operation)
    def wrapped(self, *args, **kwargs):
        try:
            with self.session.begin():
                return operation(self, *args, **kwargs)
        except IntegrityError as error:
            self.session.rollback()
            code = getattr(error.orig, "sqlstate", None)
            constraint = getattr(getattr(error.orig, "diag", None), "constraint_name", None)
            if code == "23505":
                if constraint == "uq_estancia_vehiculo_abierta":
                    raise EstanciaError(409, "El vehículo ya está dentro.") from None
                if constraint == "uq_estancia_celda_abierta":
                    raise EstanciaError(409, "La celda está ocupada.") from None
            if code == "23503":
                raise EstanciaError(404, "Una de las referencias ya no existe. Actualiza los datos.") from None
            if code in {"23502", "23514"}:
                raise EstanciaError(422, "Los datos incumplen las restricciones de la estancia.") from None
            raise EstanciaError(409, "La operación entra en conflicto con los datos existentes.") from None
        except SQLAlchemyError:
            self.session.rollback()
            raise EstanciaError(503, "No se pudo completar la operación con la base de datos.") from None
    return wrapped


def formato_duracion(duracion_minutos: int) -> str:
    if duracion_minutos < 60:
        return f"{duracion_minutos} min"
    horas, minutos = divmod(duracion_minutos, 60)
    return f"{horas} h {minutos} min ({duracion_minutos} min)"


class ServicioEstancia:
    def __init__(self, session: Session) -> None:
        self.session = session

    def _vehiculo(self, placa: str) -> Vehiculo:
        vehiculo = self.session.scalar(select(Vehiculo).where(Vehiculo.placa == placa))
        if vehiculo is None:
            raise EstanciaError(404, "Vehículo no encontrado.")
        return vehiculo

    def _operador(self, operador_id: int) -> Operador:
        operador = self.session.get(Operador, operador_id)
        if operador is None:
            raise EstanciaError(404, "Operador no encontrado.")
        if not operador.activo:
            raise EstanciaError(400, "El operador está inactivo y no puede registrar movimientos.")
        return operador

    def _operador_autenticado(self, current_user: Usuario) -> Operador:
        if current_user.operador_id is None:
            raise EstanciaError(
                400,
                "La cuenta autenticada no está vinculada a un operador. Solicita al administrador que la vincule en Gestión de Usuarios.",
            )
        return self._operador(current_user.operador_id)

    @transaccion
    def entrada(self, data: EntradaCrear, current_user: Usuario) -> EstanciaRespuesta:
        vehiculo = self._vehiculo(data.placa)
        if not vehiculo.activo:
            raise EstanciaError(422, "El vehículo está inactivo. Reactívalo antes de registrar el ingreso.")
        hoy = datetime.now(ZoneInfo("America/Bogota")).date()
        if vehiculo.cliente_id is None:
            raise EstanciaError(422, "El parqueadero opera exclusivamente por mensualidad vigente. Asocia un cliente con mensualidad activa antes del ingreso.")
        cliente = self.session.get(Cliente, vehiculo.cliente_id)
        if cliente is not None and not cliente.activo:
            raise EstanciaError(422, "El cliente asociado está inactivo. Reactívalo antes de registrar el ingreso.")
        if cliente is None or cliente.vencimiento is None or cliente.vencimiento < hoy:
            raise EstanciaError(422, "El parqueadero opera exclusivamente por mensualidad vigente. La mensualidad del vehículo está vencida o no registrada.")
        celda = self.session.scalar(select(Celda).where(Celda.id == data.celda_id).with_for_update())
        if celda is None:
            raise EstanciaError(404, "Celda no encontrada.")
        if celda.estado == "MANTENIMIENTO":
            raise EstanciaError(409, "La celda está en mantenimiento y no se puede asignar.")
        zona_celda = celda.codigo.split("-", maxsplit=1)[0].upper()
        if zona_celda not in ZONAS_POR_TIPO[vehiculo.tipo]:
            raise EstanciaError(422, "La celda seleccionada no es compatible con el tipo de vehículo.")
        operador = self._operador_autenticado(current_user)
        if self.session.scalar(select(Estancia.id).where(
            Estancia.vehiculo_id == vehiculo.id, Estancia.salida.is_(None)
        )) is not None:
            raise EstanciaError(409, "El vehículo ya está dentro.")
        if self.session.scalar(select(Estancia.id).where(
            Estancia.celda_id == celda.id, Estancia.salida.is_(None)
        )) is not None:
            raise EstanciaError(409, "La celda está ocupada.")
        estancia = Estancia(
            vehiculo_id=vehiculo.id,
            celda_id=celda.id,
            operador_entrada_id=operador.id,
            operador_entrada=operador,
            entrada=datetime.now(timezone.utc),
        )
        self.session.add(estancia)
        # Los índices únicos deciden también cuando dos solicitudes superan las consultas previas.
        self.session.flush()
        return EstanciaRespuesta.model_validate(estancia)

    def celdas_disponibles(self, tipo: str) -> list[Celda]:
        zonas = ZONAS_POR_TIPO[tipo]
        statement = (
            select(Celda)
            .where(Celda.estado == "ACTIVA")
            .where(~select(Estancia.id).where(Estancia.celda_id == Celda.id, Estancia.salida.is_(None)).exists())
            .order_by(Celda.codigo, Celda.id)
        )
        try:
            return [
                cell
                for cell in self.session.scalars(statement)
                if cell.codigo.split("-", maxsplit=1)[0].upper() in zonas
            ]
        except SQLAlchemyError:
            self.session.rollback()
            raise EstanciaError(503, "No se pudieron consultar las celdas disponibles.") from None

    def sugerir_celda(self, tipo: str) -> Celda:
        cells = self.celdas_disponibles(tipo)
        if cells:
            return cells[0]
        raise EstanciaError(404, "No hay celdas activas disponibles para ese tipo de vehículo.")

    @transaccion
    def salida(self, data: SalidaCrear, current_user: Usuario) -> EstanciaSalidaRespuesta:
        vehiculo = self._vehiculo(data.placa)
        operador = self._operador_autenticado(current_user)
        # PostgreSQL vuelve a evaluar salida IS NULL tras esperar el bloqueo.
        statement = (
            select(Estancia)
            .where(Estancia.vehiculo_id == vehiculo.id, Estancia.salida.is_(None))
            .options(
                selectinload(Estancia.vehiculo).selectinload(Vehiculo.cliente),
                selectinload(Estancia.celda),
                selectinload(Estancia.operador_entrada),
                selectinload(Estancia.operador_salida),
            )
            .with_for_update()
        )
        estancia = self.session.scalar(statement)
        if estancia is None:
            raise EstanciaError(409, "El vehículo no tiene una estancia abierta.")
        fecha_salida = datetime.now(timezone.utc)
        try:
            estancia.cerrar(fecha_salida, operador)
        except ValueError:
            raise EstanciaError(409, "No se puede cerrar la estancia con su estado o fecha actuales.") from None
        self.session.flush()
        duracion_minutos = estancia.duracion_minutos
        if duracion_minutos is None:
            raise EstanciaError(500, "No se pudo calcular la duración de la estancia.")
        cliente = estancia.vehiculo.cliente
        mensualidad_vigente = (
            cliente is not None
            and cliente.activo
            and cliente.vencimiento is not None
            and cliente.vencimiento >= fecha_salida.astimezone(ZoneInfo("America/Bogota")).date()
        )
        estado_mensualidad = (
            "Mensualidad activa / Sin cobro por tiempo"
            if mensualidad_vigente
            else "Mensualidad no vigente / Sin cobro por tiempo"
        )
        if cliente is None:
            estado_mensualidad = "Sin cliente asociado / Sin cobro por tiempo"

        return EstanciaSalidaRespuesta(
            id=estancia.id,
            vehiculo_id=estancia.vehiculo_id,
            celda_id=estancia.celda_id,
            entrada=estancia.entrada,
            salida=fecha_salida,
            duracion_minutos=duracion_minutos,
            operador_entrada_id=estancia.operador_entrada_id,
            operador_salida_id=estancia.operador_salida_id,
            operador_entrada_nombre=estancia.operador_entrada.nombre,
            operador_salida_nombre=estancia.operador_salida.nombre,
            placa=estancia.vehiculo.placa,
            tipo_vehiculo=estancia.vehiculo.tipo,
            celda=estancia.celda.codigo,
            cliente=(
                {"nombre": cliente.nombre, "documento": cliente.codigo}
                if cliente is not None
                else None
            ),
            estado_mensualidad=estado_mensualidad,
            operador_ingreso=estancia.operador_entrada.nombre,
            operador_salida=estancia.operador_salida.nombre,
            fecha_ingreso=estancia.entrada,
            fecha_salida=fecha_salida,
            duracion_formateada=formato_duracion(duracion_minutos),
        )

    @transaccion
    def consultar(self, placa: str) -> EstadoVehiculoRespuesta:
        placa = required_text(placa, "placa").upper()
        statement = (
            select(Vehiculo, Estancia)
            .outerjoin(
                Estancia,
                and_(Estancia.vehiculo_id == Vehiculo.id, Estancia.salida.is_(None)),
            )
            .options(
                joinedload(Vehiculo.cliente),
                joinedload(Estancia.celda),
                joinedload(Estancia.operador_entrada),
            )
            .where(Vehiculo.placa == placa)
        )
        row = self.session.execute(statement).one_or_none()
        if row is None:
            raise EstanciaError(404, "Vehículo no encontrado.")
        vehiculo, estancia = row
        abierta = None
        if estancia is not None:
            abierta = EstanciaAbiertaRespuesta.model_validate(estancia)
        return EstadoVehiculoRespuesta(vehiculo=VehiculoRespuesta.model_validate(vehiculo),
                                       esta_dentro=estancia is not None, estancia=abierta)
