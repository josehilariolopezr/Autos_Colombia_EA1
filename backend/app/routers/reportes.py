from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_session
from app.schemas.reporte import (
    AuditoriaPagosRespuesta,
    ReporteOperativoRespuesta,
    UsoEstanciaMensualRespuesta,
)
from app.services.reporte import (
    get_auditoria_pagos,
    get_reporte_estancia_mensual,
    get_reporte_operativo,
)

router = APIRouter(
    prefix="/reportes",
    tags=["Reportes"],
    dependencies=[Depends(get_current_user)],
)
DatabaseSession = Annotated[Session, Depends(get_session)]


@router.get("/operativos", response_model=ReporteOperativoRespuesta)
def reportes_operativos(
    session: DatabaseSession,
    fecha: Annotated[date | None, Query()] = None,
    operador_id: Annotated[int | None, Query(ge=1)] = None,
    busqueda: Annotated[str | None, Query(max_length=100)] = None,
) -> ReporteOperativoRespuesta:
    return get_reporte_operativo(
        session,
        fecha=fecha,
        operador_id=operador_id,
        busqueda=busqueda,
    )


@router.get("/uso-estancia-mensual", response_model=UsoEstanciaMensualRespuesta)
def uso_estancia_mensual(
    session: DatabaseSession,
    mes: Annotated[int, Query(ge=1, le=12)],
    anio: Annotated[int, Query(ge=1, le=9998)],
    cliente_id: Annotated[int | None, Query(ge=1)] = None,
    busqueda: Annotated[str | None, Query(max_length=100)] = None,
) -> UsoEstanciaMensualRespuesta:
    return get_reporte_estancia_mensual(
        session,
        mes=mes,
        anio=anio,
        cliente_id=cliente_id,
        busqueda=busqueda,
    )


@router.get("/auditoria-pagos", response_model=AuditoriaPagosRespuesta)
def auditoria_pagos(
    session: DatabaseSession,
    operador_id: Annotated[int | None, Query(ge=1)] = None,
    busqueda: Annotated[str | None, Query(max_length=50)] = None,
    fecha_desde: Annotated[date | None, Query()] = None,
    fecha_hasta: Annotated[date | None, Query()] = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> AuditoriaPagosRespuesta:
    return get_auditoria_pagos(
        session,
        operador_id=operador_id,
        busqueda=busqueda,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        offset=offset,
        limit=limit,
    )
