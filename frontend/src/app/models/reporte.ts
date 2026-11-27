export interface AuditoriaPagoItem {
  id: number;
  placa: string;
  tipo_vehiculo: string;
  nombre_cliente: string;
  codigo_cliente: string;
  nombre_operador: string;
  operador_id: number;
  valor: number;
  metodo_pago: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
  fecha_pago: string;
  fecha_inicio: string;
  fecha_fin: string;
}

export interface AuditoriaPagosRespuesta {
  items: AuditoriaPagoItem[];
  total: number;
  total_recaudado: number;
}

export interface EstanciaReporteItem {
  id: number;
  placa: string;
  celda: string;
  entrada: string;
  salida: string | null;
  cliente_nombre: string | null;
  operador_entrada_nombre: string;
  operador_salida_nombre: string | null;
}

export interface PagoMensualidadReporteItem {
  id: number;
  fecha_pago: string;
  operador_nombre: string;
  cliente_nombre: string;
  placa: string;
  metodo_pago: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
  valor: number;
  fecha_inicio: string;
  fecha_fin: string;
}

export interface ReporteOperativoRespuesta {
  estancias_recientes: EstanciaReporteItem[];
  pagos_mensualidad: PagoMensualidadReporteItem[];
}

export interface UsoEstanciaClienteItem {
  posicion: number;
  cliente_id: number;
  cliente_nombre: string;
  documento: string;
  placas: string[];
  total_ingresos: number;
  total_duracion_minutos: number;
  promedio_minutos_visita: number;
}

export interface UsoEstanciaDetalleItem {
  estancia_id: number;
  placa: string;
  fecha_ingreso: string;
  fecha_salida: string | null;
  celda: string;
  duracion_minutos: number;
}

export interface UsoEstanciaClienteDetalle {
  cliente_id: number;
  cliente_nombre: string;
  documento: string;
  total_ingresos: number;
  total_duracion_minutos: number;
  estancias: UsoEstanciaDetalleItem[];
}

export interface UsoEstanciaMensualRespuesta {
  mes: number;
  anio: number;
  ranking: UsoEstanciaClienteItem[];
  detalle_cliente: UsoEstanciaClienteDetalle | null;
}
