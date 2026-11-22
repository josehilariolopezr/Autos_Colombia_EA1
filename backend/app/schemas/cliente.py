from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, computed_field, model_validator

from app.models import required_text

ClienteId = Annotated[int, Field(strict=True, ge=1, le=9223372036854775807)]
Texto = Annotated[str, BeforeValidator(lambda value: required_text(value, "El campo"))]
PlacaCliente = Annotated[Texto, AfterValidator(str.upper)]


class ClienteCrear(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nombre: Texto
    telefono: Texto
    placa: PlacaCliente | None = None


class ClienteActualizar(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nombre: Texto | None = None
    telefono: Texto | None = None
    activo: bool | None = None

    @model_validator(mode="after")
    def validate_changes(self) -> "ClienteActualizar":
        if not self.model_fields_set:
            raise ValueError("Debes indicar al menos un dato para actualizar.")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Los datos del cliente no pueden ser nulos.")
        return self


class ClienteEnVehiculo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo: str
    nombre: str
    telefono: str
    vencimiento: date | None
    activo: bool


class ClienteRespuesta(ClienteEnVehiculo):
    placa: str | None = None
    tipo_vehiculo: Literal["MOTO", "AUTOMOVIL", "CAMIONETA"] | None = None

    @computed_field
    @property
    def estado(self) -> Literal["Al día", "Por vencer", "Vencido", "Sin mensualidad"]:
        if self.vencimiento is None:
            return "Sin mensualidad"
        today = datetime.now(ZoneInfo("America/Bogota")).date()
        if self.vencimiento < today:
            return "Vencido"
        if (self.vencimiento - today).days <= 7:
            return "Por vencer"
        return "Al día"


class ClientesPagina(BaseModel):
    items: list[ClienteRespuesta]
    total: int
    offset: int
    limit: int
