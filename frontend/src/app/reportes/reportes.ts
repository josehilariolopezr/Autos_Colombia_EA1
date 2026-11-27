import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { DashboardResumen } from '../models/dashboard';
import { Operador } from '../models/operador';
import {
  EstanciaReporteItem,
  PagoMensualidadReporteItem,
  UsoEstanciaMensualRespuesta,
} from '../models/reporte';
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
  protected readonly monthlyUsage = signal<UsoEstanciaMensualRespuesta | null>(null);
  protected readonly monthlyUsageLoading = signal(false);
  protected readonly monthlyUsageError = signal('');
  protected readonly monthlyPeriod = signal(this.currentPeriod());
  protected readonly monthlySearch = signal('');
  protected readonly selectedClientId = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected dateFilter = '';
  protected operatorFilter = '';
  protected searchFilter = '';
  private appliedFilters: { fecha?: string; operador_id?: number; busqueda?: string } = {};

  constructor() {
    this.load();
    this.loadMonthlyUsage();
  }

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

  protected applyMonthlyFilters(): void {
    this.selectedClientId.set(null);
    this.loadMonthlyUsage();
  }

  protected selectMonthlyClient(clientId: number): void {
    this.selectedClientId.set(clientId);
    this.loadMonthlyUsage(clientId);
  }

  protected clearMonthlyClient(): void {
    this.selectedClientId.set(null);
    this.loadMonthlyUsage();
  }

  protected loadMonthlyUsage(clientId = this.selectedClientId() ?? undefined): void {
    const [yearText, monthText] = this.monthlyPeriod().split('-');
    const anio = Number(yearText);
    const mes = Number(monthText);
    if (!anio || !mes) {
      this.monthlyUsageError.set('Selecciona un mes y año válidos.');
      return;
    }
    this.monthlyUsageLoading.set(true);
    this.monthlyUsageError.set('');
    this.api
      .usoEstanciaMensual({
        mes,
        anio,
        cliente_id: clientId,
        busqueda: this.monthlySearch().trim() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.monthlyUsage.set(result);
          this.monthlyUsageLoading.set(false);
        },
        error: () => {
          this.monthlyUsageLoading.set(false);
          this.monthlyUsageError.set('No se pudo consultar el uso mensual de estancias.');
        },
      });
  }

  protected minutes(value: number): string {
    const total = Math.max(0, Math.round(value));
    const hours = Math.floor(total / 60);
    const remainder = total % 60;
    return `${new Intl.NumberFormat('es-CO').format(total)} minutos (${hours} h ${remainder} min)`;
  }

  protected printMonthlyDetail(): void {
    window.print();
  }

  protected exportMonthlyDetail(): void {
    const detail = this.monthlyUsage()?.detalle_cliente;
    if (!detail) return;
    const escapeCsv = (value: string | number) => {
      const text = String(value).replace(/^[=+\-@]/, (prefix) => `'${prefix}`);
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = [
      ['Fecha y hora de entrada', 'Fecha y hora de salida', 'Placa', 'Celda', 'Tiempo (minutos)'],
      ...detail.estancias.map((stay) => [
        this.date(stay.fecha_ingreso),
        stay.fecha_salida ? this.date(stay.fecha_salida) : 'En curso',
        stay.placa,
        stay.celda,
        stay.duracion_minutos,
      ]),
      [],
      [
        `Total estancia mensual: ${this.minutes(detail.total_duracion_minutos)} en ${detail.total_ingresos} visitas`,
        '',
        '',
        '',
        detail.total_duracion_minutos,
      ],
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `estancias-${detail.cliente_id}-${this.monthlyPeriod()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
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

  private currentPeriod(): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === 'year')?.value ?? '2026';
    const month = parts.find((part) => part.type === 'month')?.value ?? '01';
    return `${year}-${month}`;
  }
}
