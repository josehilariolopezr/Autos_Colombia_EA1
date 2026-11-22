export const TIPOS_VEHICULO = ['MOTO', 'AUTOMOVIL', 'CAMIONETA'] as const;
export type TipoVehiculo = (typeof TIPOS_VEHICULO)[number];
export const TARIFAS_MENSUALES: Record<TipoVehiculo, number> = {
  MOTO: 30000,
  AUTOMOVIL: 50000,
  CAMIONETA: 60000,
};
export const ETIQUETAS_TIPO_VEHICULO: Record<TipoVehiculo, string> = {
  MOTO: 'Moto',
  AUTOMOVIL: 'Automóvil',
  CAMIONETA: 'Camioneta',
};
export interface ClienteVehiculo {
  id: number;
  codigo: string;
  nombre: string;
  telefono: string;
  vencimiento: string | null;
  activo: boolean;
}
export interface VehiculoCrear {
  placa: string;
  color: string;
  modelo: number;
  marca: string;
  tipo: TipoVehiculo;
}
export type VehiculoActualizar = Partial<VehiculoCrear> & { cliente_id?: number | null; activo?: boolean };
export interface Vehiculo extends VehiculoCrear {
  id: number;
  cliente_id: number | null;
  cliente: ClienteVehiculo | null;
  activo: boolean;
}
export interface VehiculosPagina {
  items: Vehiculo[];
  total: number;
  offset: number;
  limit: number;
}
export interface ErrorValidacion {
  loc: (string | number)[];
  msg: string;
  type: string;
}
export interface ErrorApi {
  detail?: string | ErrorValidacion[];
}
export interface Cliente extends ClienteVehiculo {
  placa: string | null;
  tipo_vehiculo: TipoVehiculo | null;
  estado: 'Al día' | 'Por vencer' | 'Vencido' | 'Sin mensualidad';
}
export interface ClienteCrear {
  nombre: string;
  telefono: string;
  placa?: string | null;
}
export interface ClienteActualizar {
  nombre?: string;
  telefono?: string;
  activo?: boolean;
}
export interface ClientesPagina {
  items: Cliente[];
  total: number;
  offset: number;
  limit: number;
}

export interface PagoMensualidadCrear {
  placa: string;
  operador_id?: number | null;
  metodo_pago: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
}

export interface PagoMensualidad {
  id: number;
  placa: string;
  tipo_vehiculo: string;
  nombre_cliente: string;
  codigo_cliente: string;
  nombre_operador: string;
  valor: number;
  metodo_pago: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
  fecha_pago: string;
  fecha_inicio: string;
  fecha_fin: string;
}
