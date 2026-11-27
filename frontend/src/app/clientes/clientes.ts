import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, Observable, expand, reduce } from 'rxjs';
import { ApiService } from '../services/api.service';
import {
  Cliente,
  ClienteActualizar,
  ClienteCrear,
  ETIQUETAS_TIPO_VEHICULO,
  PagoMensualidad,
  TARIFAS_MENSUALES,
  Vehiculo,
} from '../models/vehiculo';
import { OperadoresService } from '../services/operadores.service';
import { TicketData, TicketIngresoComponent } from '../componentes/ticket-ingreso/ticket-ingreso';
import { NovedadesService } from '../services/novedades.service';
import { Novedad } from '../models/novedad';
import { AuthService } from '../services/auth.service';
import { EstanciasService } from '../services/estancias.service';

@Component({ selector: 'app-clientes', imports: [RouterLink, TicketIngresoComponent], templateUrl: './clientes.html', styleUrl: './clientes.css' })
export class Clientes {
  private readonly api = inject(ApiService);
  private readonly operatorsApi = inject(OperadoresService);
  private readonly staysApi = inject(EstanciasService);
  private readonly novedadesApi = inject(NovedadesService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly currentUserName = computed(() => this.auth.currentUser()?.nombre || 'Usuario no disponible');
  protected readonly currentUserRole = computed(() => this.auth.currentUser()?.rol || 'OPERADOR');
  protected readonly isAdmin = computed(() => this.auth.currentUser()?.rol === 'ADMINISTRADOR');
  protected readonly hasLinkedOperator = computed(() => this.auth.currentUser()?.operador_id != null);
  protected readonly tab = signal<'clientes' | 'novedades'>('clientes');
  protected readonly query = signal('');
  protected readonly page = signal(1);
  protected readonly showNew = signal(false);
  protected readonly newName = signal('');
  protected readonly newPhone = signal('');
  protected readonly newPlate = signal('');
  protected readonly createBusy = signal(false);
  protected readonly createError = signal('');
  protected readonly createSuccess = signal('');
  protected readonly actionSuccess = signal('');
  protected readonly openActionClientId = signal<number | null>(null);
  protected readonly actionMenuPosition = signal<{ top: number; left: number } | null>(null);
  protected readonly editingClient = signal<Cliente | null>(null);
  protected readonly editName = signal('');
  protected readonly editPhone = signal('');
  protected readonly editBusy = signal(false);
  protected readonly editError = signal('');
  protected readonly includeInactive = signal(false);
  protected readonly pendingClientStatus = signal<Cliente | null>(null);
  protected readonly statusBusy = signal(false);
  protected readonly associationClient = signal<Cliente | null>(null);
  protected readonly availableVehicles = signal<import('../models/vehiculo').Vehiculo[]>([]);
  protected readonly selectedVehicleId = signal<number | null>(null);
  protected readonly vehiclesLoading = signal(false);
  protected readonly associationBusy = signal(false);
  protected readonly associationError = signal('');
  protected readonly unlinkingClient = signal<Cliente | null>(null);
  protected readonly unlinkTarget = signal<{ client: Cliente; vehicle: Vehiculo } | null>(null);
  protected readonly unlinkLoading = signal(false);
  protected readonly unlinkBusy = signal(false);
  protected readonly unlinkError = signal('');
  protected readonly historyClient = signal<Cliente | null>(null);
  protected readonly paymentHistory = signal<PagoMensualidad[]>([]);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal('');
  protected readonly monthlyClient = signal<Cliente | null>(null);
  protected readonly paymentOperatorName = signal('');
  protected readonly paymentOperatorLoading = signal(false);
  protected readonly paymentMethod = signal<'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA'>('EFECTIVO');
  protected readonly paymentBusy = signal(false);
  protected readonly paymentError = signal('');
  protected readonly ticket = signal<TicketData | null>(null);
  protected readonly showTicket = signal(false);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  private readonly clients = signal<Cliente[]>([]);
  protected readonly list = computed(() => {
    const query = this.query().trim().toLocaleLowerCase('es');
    return this.clients().filter((client) =>
      `${client.nombre} ${client.placa ?? ''} ${client.codigo}`.toLocaleLowerCase('es').includes(query),
    );
  });
  protected readonly rows = computed(() => this.list().slice((this.page() - 1) * 5, this.page() * 5));
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.list().length / 5)));
  protected readonly actionMenuClient = computed(() => {
    const clientId = this.openActionClientId();
    return clientId === null ? null : this.clients().find((client) => client.id === clientId) ?? null;
  });
  protected readonly novedades = signal<Novedad[]>([]);
  protected readonly novedadesLoading = signal(false);
  protected readonly novedadesError = signal('');
  protected readonly showNovedad = signal(false);
  protected readonly novedadVehicles = signal<Vehiculo[]>([]);
  protected readonly novedadVehicleId = signal<number | null>(null);
  protected readonly novedadDescription = signal('');
  protected readonly novedadSaving = signal(false);
  protected readonly novedadError = signal('');

  constructor() { this.load(); }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set('');
    const includeInactive = this.includeInactive();
    this.api.clients(0, 100, includeInactive).pipe(
      expand((page) => page.items.length > 0 && page.offset + page.items.length < page.total
        ? this.api.clients(page.offset + page.items.length, 100, includeInactive)
        : EMPTY),
      reduce((all, page) => all.concat(page.items), [] as Cliente[]),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (clients) => { this.clients.set(clients); this.loading.set(false); },
      error: () => { this.loadError.set('No pudimos cargar los clientes desde la API.'); this.loading.set(false); },
    });
  }

  private loadAllVehicles(includeInactive = false): Observable<Vehiculo[]> {
    return this.api.list(0, 100, includeInactive).pipe(
      expand((page) => page.items.length > 0 && page.offset + page.items.length < page.total
        ? this.api.list(page.offset + page.items.length, 100, includeInactive)
        : EMPTY),
      reduce((all, page) => all.concat(page.items), [] as Vehiculo[]),
    );
  }

  protected selectTab(tab: 'clientes' | 'novedades'): void {
    this.tab.set(tab);
    if (tab === 'novedades') this.loadNovedades();
  }

  protected loadNovedades(): void {
    this.novedadesLoading.set(true);
    this.novedadesError.set('');
    this.novedadesApi.list().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (items) => { this.novedades.set(items); this.novedadesLoading.set(false); },
      error: (error: { error?: { detail?: string } }) => {
        this.novedadesLoading.set(false);
        this.novedadesError.set(error.error?.detail ?? 'No se pudieron cargar las novedades.');
      },
    });
  }

  protected openNovedad(): void {
    this.novedadError.set('');
    this.novedadDescription.set('');
    this.novedadVehicleId.set(null);
    this.novedadVehicles.set([]);
    this.showNovedad.set(true);
    this.loadAllVehicles().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (vehicles) => this.novedadVehicles.set(vehicles),
      error: () => this.novedadError.set('No se pudo cargar el catálogo de vehículos.'),
    });
  }

  protected saveNovedad(): void {
    const vehicleId = this.novedadVehicleId();
    const operatorId = this.auth.currentUser()?.operador_id;
    const description = this.novedadDescription().trim();
    if (vehicleId === null || operatorId == null || !description) {
      this.novedadError.set(
        operatorId == null
          ? 'La cuenta autenticada no tiene un operador asociado. Solicita al administrador que lo vincule.'
          : 'Selecciona el vehículo y escribe una descripción.',
      );
      return;
    }
    this.novedadSaving.set(true);
    this.novedadError.set('');
    this.novedadesApi.create({ vehiculo_id: vehicleId, estancia_id: null, operador_id: operatorId, descripcion: description })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.novedadSaving.set(false);
          this.showNovedad.set(false);
          this.loadNovedades();
          this.actionSuccess.set('Novedad registrada correctamente.');
        },
        error: (error: { error?: { detail?: string } }) => {
          this.novedadSaving.set(false);
          this.novedadError.set(error.error?.detail ?? 'No se pudo registrar la novedad.');
        },
      });
  }

  protected search(value: string): void { this.query.set(value); this.page.set(1); }
  protected setIncludeInactive(value: boolean): void {
    this.includeInactive.set(value);
    this.page.set(1);
    this.load();
  }
  protected requestClientStatus(client: Cliente): void { this.pendingClientStatus.set(client); }
  protected toggleActionMenu(client: Cliente, event: MouseEvent): void {
    event.stopPropagation();
    if (this.openActionClientId() === client.id) {
      this.closeActionMenu();
      return;
    }

    const trigger = event.currentTarget;
    if (!(trigger instanceof HTMLElement)) return;
    const bounds = trigger.getBoundingClientRect();
    const menuWidth = 190;
    const menuHeight = 180;
    const left = Math.max(8, Math.min(bounds.right - menuWidth, window.innerWidth - menuWidth - 8));
    const below = bounds.bottom + 4;
    const top = below + menuHeight <= window.innerHeight - 8
      ? below
      : Math.max(8, bounds.top - menuHeight - 4);

    this.actionMenuPosition.set({ top, left });
    this.openActionClientId.set(client.id);
  }
  protected closeActionMenu(): void {
    this.openActionClientId.set(null);
    this.actionMenuPosition.set(null);
  }
  protected runClientAction(action: 'monthly' | 'edit' | 'unlink' | 'tickets' | 'status', client: Cliente): void {
    this.closeActionMenu();
    if (!this.isAdmin()) return;
    switch (action) {
      case 'monthly':
        this.openMonthlyPayment(client);
        break;
      case 'edit':
        this.openEditClient(client);
        break;
      case 'unlink':
        this.requestUnlink(client);
        break;
      case 'tickets':
        this.openPaymentHistory(client);
        break;
      case 'status':
        this.requestClientStatus(client);
        break;
    }
  }
  @HostListener('document:click', ['$event'])
  protected closeActionMenuOnOutsideClick(event: MouseEvent): void {
    const target = event.target;
    if (
      this.openActionClientId() !== null
      && (!(target instanceof Element) || !target.closest('.action-menu-trigger, .client-action-menu'))
    ) {
      this.closeActionMenu();
    }
  }
  protected openEditClient(client: Cliente): void {
    this.editingClient.set(client);
    this.editName.set(client.nombre);
    this.editPhone.set(client.telefono);
    this.editError.set('');
  }
  protected saveClientDetails(): void {
    const client = this.editingClient();
    const nombre = this.editName().trim();
    const telefono = this.editPhone().trim();
    if (!client || this.editBusy()) return;
    if (!nombre || !telefono) {
      this.editError.set('El nombre y el teléfono son obligatorios.');
      return;
    }
    const data: ClienteActualizar = { nombre, telefono };
    this.editBusy.set(true);
    this.editError.set('');
    this.api.updateClient(client.id, data).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        this.editBusy.set(false);
        this.editingClient.set(null);
        this.actionSuccess.set(`Datos de ${updated.nombre} actualizados correctamente.`);
        this.load();
      },
      error: (error: { error?: { detail?: string } }) => {
        this.editBusy.set(false);
        this.editError.set(error.error?.detail ?? 'No se pudieron actualizar los datos del cliente.');
      },
    });
  }
  protected confirmClientStatus(): void {
    const client = this.pendingClientStatus();
    if (!client || this.statusBusy()) return;
    const activo = !client.activo;
    this.statusBusy.set(true);
    this.api.setClientActive(client.id, activo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.statusBusy.set(false);
        this.pendingClientStatus.set(null);
        this.actionSuccess.set(`Cliente ${client.nombre} ${activo ? 'reactivado' : 'desactivado'}. El historial se conserva.`);
        this.load();
      },
      error: (error: { error?: { detail?: string } }) => {
        this.statusBusy.set(false);
        this.actionSuccess.set(error.error?.detail ?? 'No se pudo cambiar el estado del cliente.');
        this.pendingClientStatus.set(null);
      },
    });
  }
  protected initials(name: string): string { return name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase(); }
  protected dueDate(value: string | null): string {
    return value ? new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date(`${value}T12:00:00`)) : '—';
  }

  protected monthlyValue(client: Cliente): number | null {
    const tipo = client.tipo_vehiculo;
    return tipo === null ? null : TARIFAS_MENSUALES[tipo];
  }

  protected vehicleTypeLabel(client: Cliente): string {
    const tipo = client.tipo_vehiculo;
    return tipo === null ? 'Tipo no definido' : ETIQUETAS_TIPO_VEHICULO[tipo];
  }

  protected formatCop(value: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(value);
  }

  protected formatPaymentDate(value: string): string {
    return new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'America/Bogota',
    }).format(new Date(value));
  }

  protected openPaymentHistory(client: Cliente): void {
    this.historyClient.set(client);
    this.historyError.set('');
    this.paymentHistory.set([]);
    this.historyLoading.set(true);
    this.api.monthlyPayments(client.id, 0, 100).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (payments) => {
        this.paymentHistory.set(payments);
        this.historyLoading.set(false);
      },
      error: (error: { error?: { detail?: string } }) => {
        this.historyLoading.set(false);
        this.historyError.set(error.error?.detail ?? 'No se pudo cargar el historial de pagos.');
      },
    });
  }

  protected reprintPayment(payment: PagoMensualidad): void {
    this.ticket.set({
      id: payment.id,
      placa_vehiculo: payment.placa,
      tipo_vehiculo: payment.tipo_vehiculo,
      nombre_cliente: payment.nombre_cliente,
      codigo_cliente: payment.codigo_cliente,
      nombre_operador: payment.nombre_operador,
      tipo_ticket: 'MENSUALIDAD',
      valor: payment.valor,
      metodo_pago: payment.metodo_pago,
      fecha_pago: payment.fecha_pago,
      fecha_inicio: this.dueDate(payment.fecha_inicio),
      fecha_fin: this.dueDate(payment.fecha_fin),
      es_mensualidad: true,
    });
    this.historyClient.set(null);
    this.showTicket.set(true);
  }

  protected openVehicleAssociation(client: Cliente): void {
    this.associationClient.set(client);
    this.selectedVehicleId.set(null);
    this.associationError.set('');
    this.vehiclesLoading.set(true);
    this.loadAllVehicles().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (vehicles) => {
        this.availableVehicles.set(vehicles.filter((vehicle) => vehicle.cliente_id === null));
        this.vehiclesLoading.set(false);
        if (!vehicles.some((vehicle) => vehicle.cliente_id === null)) {
          this.associationError.set('No hay vehículos libres. Registra el vehículo primero o desvincúlalo de su cliente actual.');
        }
      },
      error: () => {
        this.vehiclesLoading.set(false);
        this.associationError.set('No se pudieron consultar los vehículos disponibles.');
      },
    });
  }

  protected requestUnlink(client: Cliente): void {
    this.unlinkingClient.set(client);
    this.unlinkTarget.set(null);
    this.unlinkError.set('');
    this.unlinkLoading.set(true);
    this.loadAllVehicles(true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (vehicles) => {
        this.unlinkLoading.set(false);
        const vehicle = vehicles.find((item) => item.cliente_id === client.id && item.placa === client.placa);
        if (!vehicle) {
          this.unlinkError.set('No se encontró el vehículo asociado. Actualiza los datos y vuelve a intentarlo.');
          return;
        }
        this.unlinkTarget.set({ client, vehicle });
      },
      error: () => {
        this.unlinkLoading.set(false);
        this.unlinkError.set('No se pudo consultar el vehículo asociado.');
      },
    });
  }

  protected confirmUnlink(): void {
    const target = this.unlinkTarget();
    if (!target || this.unlinkBusy()) return;
    this.unlinkBusy.set(true);
    this.unlinkError.set('');
    this.api.update(target.vehicle.id, { cliente_id: null }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.unlinkBusy.set(false);
        this.unlinkingClient.set(null);
        this.unlinkTarget.set(null);
        this.actionSuccess.set(`La placa ${target.vehicle.placa} se desvinculó de ${target.client.nombre}.`);
        this.load();
      },
      error: (error: { error?: { detail?: string } }) => {
        this.unlinkBusy.set(false);
        this.unlinkError.set(error.error?.detail ?? 'No se pudo desvincular el vehículo.');
      },
    });
  }

  protected linkVehicle(): void {
    const client = this.associationClient();
    const vehicleId = this.selectedVehicleId();
    if (!client || vehicleId === null || this.associationBusy()) return;
    this.associationBusy.set(true);
    this.associationError.set('');
    this.api.update(vehicleId, { cliente_id: client.id }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.associationBusy.set(false);
        this.associationClient.set(null);
        this.actionSuccess.set(`Placa asociada a ${client.nombre}. Ya puedes registrar su mensualidad.`);
        this.load();
      },
      error: (error: { error?: { detail?: string } }) => {
        this.associationBusy.set(false);
        this.associationError.set(error.error?.detail ?? 'No se pudo asociar la placa.');
      },
    });
  }

  protected registerClient(): void {
    const nombre = this.newName().trim();
    const telefono = this.newPhone().trim();
    const placa = this.newPlate().trim().toUpperCase();
    if (!nombre || !telefono || this.createBusy()) {
      this.createError.set('Ingresa el nombre y el teléfono del cliente.');
      return;
    }
    this.createBusy.set(true);
    this.createError.set('');
    const data: ClienteCrear = { nombre, telefono, placa: placa || null };
    this.api.createClient(data).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (client) => {
        this.createBusy.set(false);
        this.showNew.set(false);
        this.newName.set('');
        this.newPhone.set('');
        this.newPlate.set('');
        this.page.set(1);
        this.createSuccess.set(`Cliente ${client.codigo} registrado correctamente.`);
        this.load();
      },
      error: (error: { error?: { detail?: string } }) => {
        this.createBusy.set(false);
        this.createError.set(error.error?.detail ?? 'No se pudo registrar el cliente.');
      },
    });
  }

  protected openMonthlyPayment(client: Cliente): void {
    if (!client.placa) return;
    this.monthlyClient.set(client);
    this.paymentError.set('');
    this.paymentOperatorName.set('');
    const operatorId = this.auth.currentUser()?.operador_id;
    if (operatorId === undefined || operatorId === null) {
      this.paymentError.set('La cuenta autenticada no tiene un operador asociado. Solicita al administrador que lo vincule.');
      return;
    }
    this.paymentOperatorLoading.set(true);
    this.staysApi.operadores().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (operators) => {
        this.paymentOperatorLoading.set(false);
        const operator = operators.find((item) => item.id === operatorId);
        if (!operator) {
          this.paymentError.set('El operador vinculado a la cuenta no está activo o no está disponible.');
          return;
        }
        this.paymentOperatorName.set(operator.nombre);
      },
      error: () => {
        this.paymentOperatorLoading.set(false);
        this.paymentError.set('No se pudo verificar el operador vinculado a la sesión.');
      },
    });
  }

  protected registerMonthlyPayment(): void {
    const client = this.monthlyClient();
    if (!client?.placa || this.paymentBusy()) return;
    this.paymentBusy.set(true);
    this.paymentError.set('');
    this.api.payMonthly(client.id, {
      placa: client.placa,
      metodo_pago: this.paymentMethod(),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (payment) => {
        this.paymentBusy.set(false);
        this.monthlyClient.set(null);
        this.ticket.set({
          id: payment.id,
          placa_vehiculo: payment.placa,
          tipo_vehiculo: payment.tipo_vehiculo,
          nombre_cliente: payment.nombre_cliente,
          codigo_cliente: payment.codigo_cliente,
          nombre_operador: payment.nombre_operador,
          tipo_ticket: 'MENSUALIDAD',
          valor: payment.valor,
          metodo_pago: payment.metodo_pago,
          fecha_pago: payment.fecha_pago,
          fecha_inicio: this.dueDate(payment.fecha_inicio),
          fecha_fin: this.dueDate(payment.fecha_fin),
          es_mensualidad: true,
        });
        this.showTicket.set(true);
        this.actionSuccess.set(`Pago de ${this.formatCop(payment.valor)} registrado. El estado del cliente se actualizó.`);
        this.load();
      },
      error: (error: { error?: { detail?: string } }) => {
        this.paymentBusy.set(false);
        this.paymentError.set(error.error?.detail ?? 'No se pudo registrar el pago. Verifica que el backend esté conectado y que la migración 0004 esté aplicada.');
      },
    });
  }
}
