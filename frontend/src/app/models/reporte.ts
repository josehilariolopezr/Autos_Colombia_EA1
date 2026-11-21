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
