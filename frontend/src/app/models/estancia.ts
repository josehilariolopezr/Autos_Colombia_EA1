import { Celda } from './celda';
import { Vehiculo } from './vehiculo';

export interface EntradaCrear {
  placa: string;
  celda_id: number;
}
export interface SalidaCrear {
  placa: string;
}
export interface EstanciaSalida extends Estancia {
  operador_salida_nombre: string;
  placa: string;
  tipo_vehiculo: string;
  celda: string;
  cliente: { nombre: string; documento: string } | null;
  estado_mensualidad: string;
  operador_ingreso: string;
  operador_salida: string;
  fecha_ingreso: string;
  fecha_salida: string;
  duracion_minutos: number;
  duracion_formateada: string;
}
export interface Estancia {
  id: number;
  vehiculo_id: number;
  celda_id: number;
  entrada: string;
  salida: string | null;
  duracion_minutos: number | null;
  operador_entrada_id: number;
  operador_salida_id: number | null;
  operador_entrada_nombre: string;
  operador_salida_nombre: string | null;
}
export interface OperadorEntrada {
  id: number;
  nombre: string;
  telefono: string;
}
export interface EstadoVehiculo {
  vehiculo: Vehiculo;
  esta_dentro: boolean;
  estancia: (Estancia & { celda: Celda; operador_entrada: OperadorEntrada }) | null;
}
export interface EstanciaReciente {
  id: number;
  placa: string;
  celda: string;
  entrada: string;
  salida: string | null;
  operador_entrada_nombre: string;
  operador_salida_nombre: string | null;
}
