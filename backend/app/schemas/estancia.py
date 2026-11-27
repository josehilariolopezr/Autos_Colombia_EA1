from datetime import datetime, timezone
from typing import Annotated

from pydantic import AliasPath, BaseModel, ConfigDict, Field, field_validator

from app.schemas.celda import CeldaRespuesta
from app.schemas.vehiculo import Placa, VehiculoRespuesta

Identificador = Annotated[int, Field(strict=True, ge=1, le=9223372036854775807)]


class EntradaCrear(BaseModel):
    model_config = ConfigDict(extra="forbid")
    placa: Placa
    celda_id: Identificador
    operador_id: int | None = None


class SalidaCrear(BaseModel):
    model_config = ConfigDict(extra="forbid")
    placa: Placa
    operador_id: int | None = None


class OperadorEntradaRespuesta(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    nombre: str
    telefono: str


class EstanciaRespuesta(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    vehiculo_id: int
    celda_id: int
    entrada: datetime
    salida: datetime | None
    duracion_minutos: int | None
    operador_entrada_id: int
    operador_salida_id: int | None
    operador_entrada_nombre: str = Field(
        validation_alias=AliasPath("operador_entrada", "nombre")
    )
    operador_salida_nombre: str | None = Field(
        default=None,
        validation_alias=AliasPath("operador_salida", "nombre"),
    )

    @field_validator("entrada", "salida")
    @classmethod
    def fechas_utc(cls, value: datetime | None) -> datetime | None:
        return value.astimezone(timezone.utc) if value is not None else None


class ClienteSalidaRespuesta(BaseModel):
    nombre: str
    documento: str


class EstanciaSalidaRespuesta(EstanciaRespuesta):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    operador_salida_nombre: str = Field(
        validation_alias=AliasPath("operador_salida", "nombre")
    )
    placa: str
    tipo_vehiculo: str
    celda: str
    cliente: ClienteSalidaRespuesta | None
    estado_mensualidad: str
    operador_ingreso: str
    operador_salida: str
    fecha_ingreso: datetime
    fecha_salida: datetime
    duracion_minutos: int
    duracion_formateada: str

    @field_validator("fecha_ingreso", "fecha_salida")
    @classmethod
    def fechas_ticket_utc(cls, value: datetime) -> datetime:
        return value.astimezone(timezone.utc)


class EstanciaAbiertaRespuesta(EstanciaRespuesta):
    celda: CeldaRespuesta
    operador_entrada: OperadorEntradaRespuesta


class EstadoVehiculoRespuesta(BaseModel):
    vehiculo: VehiculoRespuesta
    esta_dentro: bool
    estancia: EstanciaAbiertaRespuesta | None
