import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { EMPTY, Observable, expand, reduce, throwError, timeout } from 'rxjs';
import { Celda } from '../models/celda';
import { Operador } from '../models/operador';
import { EntradaCrear, SalidaCrear, Estancia, EstadoVehiculo, EstanciaReciente } from '../models/estancia';
import { API_BASE_URL } from './api.service';
import { TipoVehiculo } from '../models/vehiculo';
import { CeldasService } from './celdas.service';
import { OperadoresService } from './operadores.service';

interface Pagina<T> {
  items: T[];
  offset: number;
  limit: number;
  total: number;
}

@Injectable({ providedIn: 'root' })
export class EstanciasService {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(API_BASE_URL)}/estancias`;
  private readonly cells = inject(CeldasService);
  private readonly operators = inject(OperadoresService);

  entrada(data: EntradaCrear) {
    return this.http.post<Estancia>(`${this.base}/entrada`, data).pipe(timeout(15000));
  }
  salida(data: SalidaCrear) {
    return this.http.post<Estancia>(`${this.base}/salida`, data).pipe(timeout(15000));
  }
  consultar(placa: string) {
    return this.http
      .get<EstadoVehiculo>(`${this.base}/vehiculo/${encodeURIComponent(placa)}`)
      .pipe(timeout(15000));
  }
  sugerirCelda(tipo: TipoVehiculo) {
    return this.http.get<Celda>(`${this.base}/sugerir-celda`, { params: { tipo } }).pipe(timeout(15000));
  }
  recientes(limit = 20) {
    return this.http.get<EstanciaReciente[]>(`${this.base}/recientes`, { params: { limit } }).pipe(timeout(15000));
  }
  celdas(): Observable<Celda[]> {
    return this.todas((offset) => this.cells.list(offset, 100));
  }
  operadores(incluirInactivos = false): Observable<Operador[]> {
    return this.todas((offset) => this.operators.list(offset, 100, incluirInactivos));
  }

  private todas<T>(load: (offset: number) => Observable<Pagina<T>>): Observable<T[]> {
    return load(0).pipe(
      expand((page) => {
        const next = page.offset + page.items.length;
        if (next >= page.total) return EMPTY;
        if (!page.items.length)
          return throwError(() => new Error('Catálogo incompleto. Recarga las opciones.'));
        return load(next);
      }),
      reduce((items, page) => [...items, ...page.items], [] as T[]),
    );
  }
}
