from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.vehiculo import Placa

MetodoPago = Literal["EFECTIVO", "TARJETA", "TRANSFERENCIA"]


class MensualidadPagoCrear(BaseModel):
    model_config = ConfigDict(extra="forbid")
    placa: Placa
    metodo_pago: MetodoPago


class MensualidadPagoRespuesta(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    placa: str
    tipo_vehiculo: str
    nombre_cliente: str
    codigo_cliente: str
    nombre_operador: str
    valor: int
    metodo_pago: MetodoPago
    fecha_pago: datetime
    fecha_inicio: date
    fecha_fin: date
