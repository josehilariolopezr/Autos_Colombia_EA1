import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { Celda } from '../models/celda';
import { EstadoVehiculo } from '../models/estancia';
import { AuthService } from '../services/auth.service';
import { EstanciasService } from '../services/estancias.service';
import { TicketData, TicketIngresoComponent } from '../componentes/ticket-ingreso/ticket-ingreso';
import { NovedadesService } from '../services/novedades.service';

const nonBlank: ValidatorFn = (c) =>
  typeof c.value === 'string' && c.value.trim() ? null : { required: true };
const placa = (value: string) => value.trim().toUpperCase();

@Component({
  selector: 'app-control-acceso',
  standalone: true,
  imports: [ReactiveFormsModule, TicketIngresoComponent],
  templateUrl: './control-acceso.html',
  styleUrl: './control-acceso.css',
})
export class ControlAcceso {
  readonly demoMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';
  readonly demoQuery = signal('JTR-428');
  readonly demoPayment = signal<'Efectivo' | 'Tarjeta' | 'Transferencia'>('Efectivo');
  readonly demoFinished = signal(false);
  private readonly api = inject(EstanciasService);
  private readonly novedadesApi = inject(NovedadesService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  readonly currentUserName = computed(() => this.auth.currentUser()?.nombre || 'Usuario no disponible');
  readonly currentUserRole = computed(() => this.auth.currentUser()?.rol || '—');
  readonly hasLinkedOperator = computed(() => this.auth.currentUser()?.operador_id != null);
  
  // Variables para controlar la visibilidad y datos del ticket de salida
  readonly mostrarTicketSalida = signal<boolean>(false);
  datosSalida: TicketData | null = null;

  private readonly destroy = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private pendingCellId: number | null = null;
  private cellRequest = 0;
  private version = 0;
  
  readonly entrada = this.fb.group({
    placa: this.fb.nonNullable.control('', nonBlank),
    celda_id: this.fb.control<number | null>(null, Validators.required),
  });
  readonly consulta = this.fb.group({
    placa: this.fb.nonNullable.control('', nonBlank),
  });
  readonly celdas = signal<Celda[]>([]);
  readonly celdasLoading = signal(false);
  readonly celdasMessage = signal('');
  readonly saving = signal(false);
  readonly querying = signal(false);
  readonly busy = computed(() => this.saving() || this.querying());
  readonly estado = signal<EstadoVehiculo | null>(null);
  readonly errorEntrada = signal('');
  readonly errorConsulta = signal('');
  readonly exitoEntrada = signal('');
  readonly exitoSalida = signal('');
  readonly showNovedad = signal(false);
  readonly descripcionNovedad = signal('');
  readonly savingNovedad = signal(false);
  readonly errorNovedad = signal('');
  readonly exitoNovedad = signal('');
  readonly mensualidadIngreso = signal('');
  readonly consultandoIngreso = signal(false);

  constructor() {
    if (this.demoMode) return;
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      const rawCell = params.get('celda_id');
      const cellId = rawCell && /^\d+$/.test(rawCell) ? Number(rawCell) : null;
      if (cellId !== null) {
        this.pendingCellId = cellId;
        this.applyPendingCell();
      }
      const vehiclePlate = params.get('placa')?.trim().toUpperCase();
      if (vehiclePlate) {
        this.consulta.controls.placa.setValue(vehiclePlate);
        this.buscar();
      }
    });
    this.consulta.controls.placa.valueChanges
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(() => {
        this.version++;
        this.estado.set(null);
        this.errorConsulta.set('');
        this.exitoSalida.set('');
      });
    this.entrada.controls.placa.valueChanges.pipe(
      debounceTime(350), distinctUntilChanged(), takeUntilDestroyed(this.destroy),
    ).subscribe((value) => this.consultarIngreso(value));
  }

  private applyPendingCell(): void {
    const id = this.pendingCellId;
    if (id !== null && this.celdas().some((cell) => cell.id === id)) {
      this.entrada.controls.celda_id.setValue(id);
      this.pendingCellId = null;
    }
  }

  private consultarIngreso(value: string): void {
    const plate = placa(value);
    const requestId = ++this.cellRequest;
    this.mensualidadIngreso.set('');
    this.celdas.set([]);
    this.entrada.controls.celda_id.setValue(null);
    this.celdasMessage.set('');
    if (plate.length < 3) {
      this.consultandoIngreso.set(false);
      this.celdasLoading.set(false);
      return;
    }
    this.consultandoIngreso.set(true);
    this.celdasLoading.set(true);
    this.celdasMessage.set('Consultando celdas disponibles…');
    this.api.consultar(plate).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (result) => {
        if (
          requestId !== this.cellRequest ||
          this.entrada.controls.placa.value.trim().toUpperCase() !== plate
        )
          return;
        this.consultandoIngreso.set(false);
        const owner = result.vehiculo.cliente;
        const dateParts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
        }).formatToParts(new Date());
        const part = (name: Intl.DateTimeFormatPartTypes) => dateParts.find((item) => item.type === name)?.value ?? '01';
        const today = `${part('year')}-${part('month')}-${part('day')}`;
        const valid = owner?.vencimiento !== null && owner?.vencimiento !== undefined && owner.vencimiento >= today;
        this.mensualidadIngreso.set(valid
          ? `Mensualidad vigente hasta ${this.fechaCorta(owner.vencimiento!)}`
          : 'Sin mensualidad vigente: el ingreso será rechazado.');
        this.api.celdasDisponibles(result.vehiculo.tipo).pipe(takeUntilDestroyed(this.destroy)).subscribe({
          next: (cells) => {
            if (
              requestId !== this.cellRequest ||
              this.entrada.controls.placa.value.trim().toUpperCase() !== plate
            )
              return;
            this.celdas.set(cells);
            this.applyPendingCell();
            const selectedCell =
              cells.find((cell) => cell.id === this.entrada.controls.celda_id.value) ?? cells[0];
            this.entrada.controls.celda_id.setValue(selectedCell?.id ?? null);
            this.celdasLoading.set(false);
            this.celdasMessage.set(
              selectedCell ? '' : 'No hay celdas disponibles compatibles con este vehículo.',
            );
            if (selectedCell) {
              this.mensualidadIngreso.set(
                this.mensualidadIngreso() + ` · Celda sugerida ${selectedCell.codigo}`,
              );
            }
          },
          error: () => {
            if (requestId !== this.cellRequest) return;
            this.celdasLoading.set(false);
            this.celdasMessage.set('No se pudieron cargar las celdas disponibles. Vuelve a consultar la placa.');
          },
        });
      },
      error: (error: HttpErrorResponse) => {
        if (requestId !== this.cellRequest) return;
        this.consultandoIngreso.set(false);
        this.celdasLoading.set(false);
        if (error.status === 404) {
          this.mensualidadIngreso.set('Placa no registrada. Registra el vehículo antes del ingreso.');
          this.celdasMessage.set('Verifica la placa para buscar celdas compatibles.');
        } else {
          this.celdasMessage.set('No se pudo consultar la placa para buscar celdas disponibles.');
        }
      },
    });
  }

  registrarEntrada(): void {
    if (this.busy() || !this.hasLinkedOperator()) return;
    this.entrada.markAllAsTouched();
    if (this.entrada.invalid) return;
    const raw = this.entrada.getRawValue();
    const data = {
      placa: placa(raw.placa),
      celda_id: raw.celda_id!,
    };
    const codigo =
      this.celdas().find((c) => c.id === data.celda_id)?.codigo ?? String(data.celda_id);
    this.entrada.controls.placa.setValue(data.placa);
    this.saving.set(true);
    this.errorEntrada.set('');
    this.exitoEntrada.set('');
    this.version++;
    this.estado.set(null);
    this.api
      .entrada(data)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.exitoEntrada.set(
            `Entrada registrada: ${data.placa}, celda ${codigo}, ${this.fecha(result.entrada)}.`,
          );
        },
        error: (error) => {
          this.saving.set(false);
          this.errorEntrada.set(this.mensaje(error));
        },
      });
  }

  buscar(): void {
    if (this.busy()) return;
    this.consulta.controls.placa.markAsTouched();
    if (this.consulta.controls.placa.invalid) return;
    const value = placa(this.consulta.controls.placa.value);
    this.consulta.controls.placa.setValue(value, { emitEvent: false });
    const version = ++this.version;
    this.estado.set(null);
    this.errorConsulta.set('');
    this.querying.set(true);
    this.api
      .consultar(value)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.querying.set(false);
          if (version === this.version) this.estado.set(result);
        },
        error: (error) => {
          this.querying.set(false);
          if (version === this.version)
            this.errorConsulta.set(
              error.status === 404 ? 'Vehículo no registrado.' : this.mensaje(error),
            );
        },
      });
  }

  registrarSalida(): void {
    if (this.busy() || !this.hasLinkedOperator()) return;
    this.consulta.markAllAsTouched();
    const state = this.estado();
    const value = placa(this.consulta.controls.placa.value);
    if (
      this.consulta.invalid ||
      !state?.estancia ||
      !state.esta_dentro ||
      state.vehiculo.placa !== value
    )
      return;
    const version = this.version;
    this.saving.set(true);
    this.errorConsulta.set('');
    this.exitoSalida.set('');
    this.api
      .salida({ placa: value })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          if (version !== this.version) return;
          this.exitoSalida.set(
            `Salida registrada: ${result.placa}, celda ${result.celda}, ${this.fecha(result.fecha_salida)}. Estancia: ${result.duracion_formateada}; mensualidad, sin cobro por tiempo.`,
          );
          
          this.datosSalida = {
            placa_vehiculo: result.placa,
            tipo_vehiculo: result.tipo_vehiculo,
            codigo_celda: result.celda,
            nombre_cliente: result.cliente?.nombre,
            documento_cliente: result.cliente?.documento,
            estado_mensualidad: result.estado_mensualidad,
            operador_ingreso: result.operador_ingreso,
            operador_salida: result.operador_salida,
            nombre_operador: result.operador_salida,
            fecha_ingreso: result.fecha_ingreso,
            fecha_salida: result.fecha_salida,
            duracion_minutos: result.duracion_minutos,
            duracion_formateada: result.duracion_formateada,
            tipo_ticket: 'SALIDA',
          };
          this.mostrarTicketSalida.set(true);
        },
        error: (error) => {
          this.saving.set(false);
          this.estado.set(null);
          if (version === this.version)
            this.errorConsulta.set(
              this.mensaje(error) + ' Consulta nuevamente antes de confirmar otra salida.',
            );
        },
      });
  }

  registrarNovedad(): void {
    const state = this.estado();
    const operatorId = this.auth.currentUser()?.operador_id;
    const descripcion = this.descripcionNovedad().trim();
    if (!state || operatorId == null || !descripcion) {
      this.errorNovedad.set(
        operatorId == null
          ? 'La cuenta autenticada no tiene un operador asociado. Solicita al administrador que lo vincule.'
          : 'Escribe la descripción de la novedad.',
      );
      return;
    }
    this.savingNovedad.set(true);
    this.errorNovedad.set('');
    this.novedadesApi.create({
      vehiculo_id: state.vehiculo.id,
      estancia_id: state.estancia?.id ?? null,
      operador_id: operatorId,
      descripcion,
    }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.savingNovedad.set(false);
        this.showNovedad.set(false);
        this.descripcionNovedad.set('');
        this.exitoNovedad.set('Novedad registrada para ' + state.vehiculo.placa + '.');
      },
      error: (error: HttpErrorResponse) => {
        this.savingNovedad.set(false);
        this.errorNovedad.set(error.error?.detail ?? 'No se pudo registrar la novedad.');
      },
    });
  }

  fecha(value: string): string {
    return (
      new Intl.DateTimeFormat('es-CO', {
        timeZone: 'America/Bogota',
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(new Date(value)) + ' (Bogotá)'
    );
  }

  duracion(value: string): string {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const remainder = minutes % 60;
    return days ? `${days} d ${hours} h` : hours ? `${hours} h ${remainder} min` : `${remainder} min`;
  }

  iniciales(name: string): string {
    return name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase();
  }

  fechaCorta(value: string): string {
    return new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'medium',
      timeZone: 'America/Bogota',
    }).format(new Date(value.length === 10 ? `${value}T12:00:00` : value));
  }

  hora(value: string): string {
    return new Intl.DateTimeFormat('es-CO', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'America/Bogota',
    }).format(new Date(value));
  }

  private mensaje(error: HttpErrorResponse): string {
    const detail = error.error?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item: unknown) => {
          if (typeof item !== 'object' || item === null || !('msg' in item)) return '';
          return typeof item.msg === 'string' ? item.msg : '';
        })
        .filter(Boolean);
      if (messages.length) return messages.join(' ');
    }
    if (error.status === 0)
      return 'No se pudo conectar con el servicio. Verifica la conexión y vuelve a intentar.';
    if (error.status >= 500)
      return `El servidor respondió con un error HTTP ${error.status}. Revisa los registros del backend para más información.`;
    return `La solicitud falló con el código HTTP ${error.status}.`;
  }
}
