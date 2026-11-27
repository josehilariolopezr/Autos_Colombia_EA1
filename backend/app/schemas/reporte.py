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


class EstanciaReporteItem(BaseModel):
    id: int
    placa: str
    celda: str
    entrada: datetime
    salida: datetime | None
    cliente_nombre: str | None
    operador_entrada_nombre: str
    operador_salida_nombre: str | None


class PagoMensualidadReporteItem(BaseModel):
    id: int
    fecha_pago: datetime
    operador_nombre: str
    cliente_nombre: str
    placa: str
    metodo_pago: Literal["EFECTIVO", "TARJETA", "TRANSFERENCIA"]
    valor: int
    fecha_inicio: date
    fecha_fin: date


class ReporteOperativoRespuesta(BaseModel):
    estancias_recientes: list[EstanciaReporteItem]
    pagos_mensualidad: list[PagoMensualidadReporteItem]


class UsoEstanciaClienteItem(BaseModel):
    posicion: int
    cliente_id: int
    cliente_nombre: str
    documento: str
    placas: list[str]
    total_ingresos: int
    total_duracion_minutos: int
    promedio_minutos_visita: int


class UsoEstanciaDetalleItem(BaseModel):
    estancia_id: int
    placa: str
    fecha_ingreso: datetime
    fecha_salida: datetime | None
    celda: str
    duracion_minutos: int


class UsoEstanciaClienteDetalle(BaseModel):
    cliente_id: int
    cliente_nombre: str
    documento: str
    total_ingresos: int
    total_duracion_minutos: int
    estancias: list[UsoEstanciaDetalleItem]


class UsoEstanciaMensualRespuesta(BaseModel):
    mes: int
    anio: int
    ranking: list[UsoEstanciaClienteItem]
    detalle_cliente: UsoEstanciaClienteDetalle | None
