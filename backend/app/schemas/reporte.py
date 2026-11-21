from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class AuditoriaPagoItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    placa: str
    tipo_vehiculo: str
    nombre_cliente: str
    codigo_cliente: str
    nombre_operador: str
    operador_id: int
    valor: int
    metodo_pago: Literal["EFECTIVO", "TARJETA", "TRANSFERENCIA"]
    fecha_pago: datetime
    fecha_inicio: date
    fecha_fin: date


class AuditoriaPagosRespuesta(BaseModel):
    items: list[AuditoriaPagoItem]
    total: int
    total_recaudado: int
