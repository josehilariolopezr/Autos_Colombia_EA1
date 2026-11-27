import { HttpClient } from '@angular/common/http';
import { inject, Injectable, InjectionToken } from '@angular/core';
import { timeout } from 'rxjs';
import { ClienteActualizar, ClienteCrear, ClientesPagina, PagoMensualidad, PagoMensualidadCrear, Vehiculo, VehiculoActualizar, VehiculoCrear, VehiculosPagina } from '../models/vehiculo';
import { DashboardResumen } from '../models/dashboard';
import {
  AuditoriaPagosRespuesta,
  ReporteOperativoRespuesta,
  UsoEstanciaMensualRespuesta,
} from '../models/reporte';

// Mismo origen: el proxy de desarrollo define el destino real del backend.
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', { factory: () => '' });

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);
  private readonly vehicles = `${this.base}/vehiculos`;

  health() {
    return this.http.get<{ status?: unknown } | null>(`${this.base}/health`);
  }
  dashboardSummary() {
    return this.http.get<DashboardResumen>(`${this.base}/dashboard/resumen`).pipe(timeout(15000));
  }
  reporteOperativo(params: { fecha?: string; operador_id?: number; busqueda?: string }) {
    const httpParams: Record<string, string | number> = {};
    if (params.fecha) httpParams['fecha'] = params.fecha;
    if (params.operador_id !== undefined) httpParams['operador_id'] = params.operador_id;
    if (params.busqueda) httpParams['busqueda'] = params.busqueda;
    return this.http
      .get<ReporteOperativoRespuesta>(`${this.base}/reportes/operativos`, { params: httpParams })
      .pipe(timeout(15000));
  }
  usoEstanciaMensual(params: {
    mes: number;
    anio: number;
    cliente_id?: number;
    busqueda?: string;
  }) {
    const httpParams: Record<string, string | number> = {
      mes: params.mes,
      anio: params.anio,
    };
    if (params.cliente_id !== undefined) httpParams['cliente_id'] = params.cliente_id;
    if (params.busqueda) httpParams['busqueda'] = params.busqueda;
    return this.http
      .get<UsoEstanciaMensualRespuesta>(`${this.base}/reportes/uso-estancia-mensual`, {
        params: httpParams,
      })
      .pipe(timeout(15000));
  }
  clients(offset: number, limit: number, incluirInactivos = false) {
    const params: Record<string, string | number> = { offset, limit };
    if (incluirInactivos) params['incluir_inactivos'] = 'true';
    return this.http
      .get<ClientesPagina>(`${this.base}/clientes`, { params })
      .pipe(timeout(15000));
  }
  createClient(data: ClienteCrear) {
    return this.http.post<ClientesPagina['items'][number]>(`${this.base}/clientes`, data).pipe(timeout(15000));
  }
  updateClient(clientId: number, data: ClienteActualizar) {
    return this.http.patch<ClientesPagina['items'][number]>(`${this.base}/clientes/${clientId}`, data).pipe(timeout(15000));
  }
  setClientActive(clientId: number, activo: boolean) {
    return this.updateClient(clientId, { activo });
  }
  payMonthly(clientId: number, data: PagoMensualidadCrear) {
    return this.http.post<PagoMensualidad>(`${this.base}/clientes/${clientId}/mensualidades`, data).pipe(timeout(15000));
  }
  monthlyPayments(clientId: number, offset = 0, limit = 20) {
    return this.http
      .get<PagoMensualidad[]>(`${this.base}/clientes/${clientId}/mensualidades`, { params: { offset, limit } })
      .pipe(timeout(15000));
  }
  auditoriaPagos(params: {
    operador_id?: number | null;
    busqueda?: string;
    fecha_desde?: string;
    fecha_hasta?: string;
    offset?: number;
    limit?: number;
  }) {
    const httpParams: Record<string, string | number> = {};
    if (params.operador_id) httpParams['operador_id'] = params.operador_id;
    if (params.busqueda) httpParams['busqueda'] = params.busqueda;
    if (params.fecha_desde) httpParams['fecha_desde'] = params.fecha_desde;
    if (params.fecha_hasta) httpParams['fecha_hasta'] = params.fecha_hasta;
    if (params.offset !== undefined) httpParams['offset'] = params.offset;
    if (params.limit !== undefined) httpParams['limit'] = params.limit;
    return this.http
      .get<AuditoriaPagosRespuesta>(`${this.base}/reportes/auditoria-pagos`, { params: httpParams })
      .pipe(timeout(15000));
  }
  list(offset: number, limit: number, incluirInactivos = false) {
    const params: Record<string, string | number> = { offset, limit };
    if (incluirInactivos) params['incluir_inactivos'] = 'true';
    return this.http
      .get<VehiculosPagina>(this.vehicles, { params })
      .pipe(timeout(15000));
  }
  get(id: number) {
    return this.http.get<Vehiculo>(`${this.vehicles}/${id}`).pipe(timeout(15000));
  }
  create(data: VehiculoCrear) {
    return this.http.post<Vehiculo>(this.vehicles, data).pipe(timeout(15000));
  }
  update(id: number, data: VehiculoActualizar) {
    return this.http.patch<Vehiculo>(`${this.vehicles}/${id}`, data).pipe(timeout(15000));
  }
}
