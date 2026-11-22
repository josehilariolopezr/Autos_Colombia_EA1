from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, aliased, joinedload

from app.models import Celda, Cliente, Estancia, Operador, PagoMensualidad, Vehiculo
from app.schemas.reporte import (
    AuditoriaPagoItem,
    AuditoriaPagosRespuesta,
    EstanciaReporteItem,
    PagoMensualidadReporteItem,
    ReporteOperativoRespuesta,
)


class ReporteError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        self.status_code = status_code
        self.detail = detail


def get_reporte_operativo(
    session: Session,
    fecha: date | None = None,
    operador_id: int | None = None,
    busqueda: str | None = None,
) -> ReporteOperativoRespuesta:
    operador_entrada = aliased(Operador)
    operador_salida = aliased(Operador)
    estancias_stmt = (
        select(Estancia, Vehiculo, Celda, Cliente, operador_entrada, operador_salida)
        .join(Vehiculo, Vehiculo.id == Estancia.vehiculo_id)
        .join(Celda, Celda.id == Estancia.celda_id)
        .outerjoin(Cliente, Cliente.id == Vehiculo.cliente_id)
        .join(operador_entrada, operador_entrada.id == Estancia.operador_entrada_id)
        .outerjoin(operador_salida, operador_salida.id == Estancia.operador_salida_id)
    )
    pagos_stmt = (
        select(PagoMensualidad, Operador, Cliente, Vehiculo)
        .join(Operador, Operador.id == PagoMensualidad.operador_id)
        .join(Cliente, Cliente.id == PagoMensualidad.cliente_id)
        .join(Vehiculo, Vehiculo.id == PagoMensualidad.vehiculo_id)
    )

    if fecha is not None:
        bogota_tz = ZoneInfo("America/Bogota")
        fecha_inicio = datetime.combine(fecha, time.min, tzinfo=bogota_tz)
        fecha_fin = fecha_inicio + timedelta(days=1)
        estancias_stmt = estancias_stmt.where(
            Estancia.entrada >= fecha_inicio,
            Estancia.entrada < fecha_fin,
        )
        pagos_stmt = pagos_stmt.where(
            PagoMensualidad.fecha_pago >= fecha_inicio,
            PagoMensualidad.fecha_pago < fecha_fin,
        )

    if operador_id is not None:
        estancias_stmt = estancias_stmt.where(
            or_(
                Estancia.operador_entrada_id == operador_id,
                Estancia.operador_salida_id == operador_id,
            )
        )
        pagos_stmt = pagos_stmt.where(PagoMensualidad.operador_id == operador_id)

    if busqueda and busqueda.strip():
        term = f"%{busqueda.strip()}%"
        match = or_(Cliente.nombre.ilike(term), Vehiculo.placa.ilike(term))
        estancias_stmt = estancias_stmt.where(match)
        pagos_stmt = pagos_stmt.where(match)

    try:
        estancia_rows = session.execute(
            estancias_stmt.order_by(Estancia.entrada.desc(), Estancia.id.desc()).limit(20)
        ).all()
        pago_rows = session.execute(
            pagos_stmt.order_by(PagoMensualidad.fecha_pago.desc(), PagoMensualidad.id.desc())
        ).all()
        return ReporteOperativoRespuesta(
            estancias_recientes=[
                EstanciaReporteItem(
                    id=stay.id,
                    placa=vehicle.placa,
                    celda=cell.codigo,
                    entrada=stay.entrada,
                    salida=stay.salida,
                    cliente_nombre=client.nombre if client is not None else None,
                    operador_entrada_nombre=entry_operator.nombre,
                    operador_salida_nombre=exit_operator.nombre if exit_operator is not None else None,
                )
                for stay, vehicle, cell, client, entry_operator, exit_operator in estancia_rows
            ],
            pagos_mensualidad=[
                PagoMensualidadReporteItem(
                    id=payment.id,
                    fecha_pago=payment.fecha_pago,
                    operador_nombre=operator.nombre,
                    cliente_nombre=client.nombre,
                    placa=vehicle.placa,
                    metodo_pago=payment.metodo_pago,
                    valor=payment.valor,
                    fecha_inicio=payment.fecha_inicio,
                    fecha_fin=payment.fecha_fin,
                )
                for payment, operator, client, vehicle in pago_rows
            ],
        )
    except SQLAlchemyError:
        session.rollback()
        raise ReporteError(503, "No se pudieron consultar los reportes operativos.") from None


def get_auditoria_pagos(
    session: Session,
    operador_id: int | None = None,
    busqueda: str | None = None,
    fecha_desde: date | None = None,
    fecha_hasta: date | None = None,
    offset: int = 0,
    limit: int = 50,
) -> AuditoriaPagosRespuesta:
    try:
        statement = (
            select(PagoMensualidad)
            .join(PagoMensualidad.cliente)
            .join(PagoMensualidad.vehiculo)
            .join(PagoMensualidad.operador)
            .options(
                joinedload(PagoMensualidad.cliente),
                joinedload(PagoMensualidad.vehiculo),
                joinedload(PagoMensualidad.operador),
            )
        )

        if operador_id is not None:
            statement = statement.where(PagoMensualidad.operador_id == operador_id)

        if busqueda:
            term = f"%{busqueda.strip()}%"
            statement = statement.where(
                or_(
                    Cliente.nombre.ilike(term),
                    Cliente.codigo.ilike(term),
                    Vehiculo.placa.ilike(term),
                )
            )

        bogota_tz = ZoneInfo("America/Bogota")
        if fecha_desde is not None:
            dt_desde = datetime.combine(fecha_desde, time.min, tzinfo=bogota_tz)
            statement = statement.where(PagoMensualidad.fecha_pago >= dt_desde)

        if fecha_hasta is not None:
            dt_hasta = datetime.combine(fecha_hasta, time.max, tzinfo=bogota_tz)
            statement = statement.where(PagoMensualidad.fecha_pago <= dt_hasta)

        total_stmt = select(
            func.count(PagoMensualidad.id),
            func.coalesce(func.sum(PagoMensualidad.valor), 0),
        ).select_from(statement.subquery())

        total_count, total_recaudado = session.execute(total_stmt).one()

        pagos = session.scalars(
            statement.order_by(PagoMensualidad.fecha_pago.desc(), PagoMensualidad.id.desc())
            .offset(offset)
            .limit(limit)
        ).all()

        items = [
            AuditoriaPagoItem(
                id=pago.id,
                placa=pago.vehiculo.placa,
                tipo_vehiculo=pago.vehiculo.tipo,
                nombre_cliente=pago.cliente.nombre,
                codigo_cliente=pago.cliente.codigo,
                nombre_operador=pago.operador.nombre,
                operador_id=pago.operador_id,
                valor=pago.valor,
                metodo_pago=pago.metodo_pago,
                fecha_pago=pago.fecha_pago,
                fecha_inicio=pago.fecha_inicio,
                fecha_fin=pago.fecha_fin,
            )
            for pago in pagos
        ]

        return AuditoriaPagosRespuesta(
            items=items,
            total=total_count or 0,
            total_recaudado=int(total_recaudado or 0),
        )
    except SQLAlchemyError:
        session.rollback()
        raise ReporteError(503, "No se pudo consultar la auditoría de pagos.") from None
