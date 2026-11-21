from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, joinedload

from app.models import Cliente, Operador, PagoMensualidad, Vehiculo
from app.schemas.reporte import AuditoriaPagoItem, AuditoriaPagosRespuesta


class ReporteError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        self.status_code = status_code
        self.detail = detail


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
