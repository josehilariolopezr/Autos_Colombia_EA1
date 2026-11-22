import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { DashboardResumen } from '../models/dashboard';
import { Operador } from '../models/operador';
import { EstanciaReporteItem, PagoMensualidadReporteItem } from '../models/reporte';
import { ApiService } from '../services/api.service';
import { EstanciasService } from '../services/estancias.service';

@Component({
  selector: 'app-reportes',
  standalone: true,
  templateUrl: './reportes.html',
  styleUrl: './reportes.css',
})
export class Reportes {
  private readonly api = inject(ApiService);
  private readonly staysApi = inject(EstanciasService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly summary = signal<DashboardResumen | null>(null);
  protected readonly stays = signal<EstanciaReporteItem[]>([]);
  protected readonly payments = signal<PagoMensualidadReporteItem[]>([]);
  protected readonly operators = signal<Operador[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected dateFilter = '';
  protected operatorFilter = '';
  protected searchFilter = '';
  private appliedFilters: { fecha?: string; operador_id?: number; busqueda?: string } = {};

  constructor() { this.load(); }

  protected load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      summary: this.api.dashboardSummary(),
      report: this.api.reporteOperativo(this.appliedFilters),
      operators: this.staysApi.operadores(true),
    })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (data) => {
          this.summary.set(data.summary);
          this.stays.set(data.report.estancias_recientes);
          this.payments.set(data.report.pagos_mensualidad);
          this.operators.set(data.operators);
          this.loading.set(false);
        },
        error: () => { this.loading.set(false); this.error.set('No se pudieron consultar los reportes. Verifica la API y la base de datos.'); },
      });
  }

  protected applyFilters(): void {
    const filters: { fecha?: string; operador_id?: number; busqueda?: string } = {};
    if (this.dateFilter) filters.fecha = this.dateFilter;
    if (this.operatorFilter) filters.operador_id = Number(this.operatorFilter);
    if (this.searchFilter.trim()) filters.busqueda = this.searchFilter.trim();
    this.appliedFilters = filters;
    this.load();
  }

  protected clearFilters(): void {
    this.dateFilter = '';
    this.operatorFilter = '';
    this.searchFilter = '';
    this.appliedFilters = {};
    this.load();
  }

  protected cop(value: number | null): string {
    return value === null ? '—' : new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(value);
  }

  protected date(value: string): string {
    return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(value));
  }

  protected calendarDate(value: string): string {
    return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' }).format(new Date(`${value}T12:00:00`));
  }
}
