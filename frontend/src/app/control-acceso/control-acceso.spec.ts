import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ControlAcceso } from './control-acceso';
import { AuthService } from '../services/auth.service';
import { Usuario } from '../models/usuario';

describe('Control de acceso', () => {
  let http: HttpTestingController;
  let c: ControlAcceso;
  let fixture: ComponentFixture<ControlAcceso>;
  let currentUser: WritableSignal<Usuario>;
  const authenticatedUser: Usuario = {
    id: 8,
    nombre: 'Usuario autenticado',
    documento: '1000000008',
    correo: 'usuario@autoscolombia.com',
    rol: 'OPERADOR',
    activo: true,
    operador_id: 4,
    creado_en: '2026-10-19T15:00:00Z',
  };
  const celda = { id: 2, codigo: 'M-01', tipo: 'Moto', estado: 'ACTIVA' };
  const stay = {
    id: 3,
    vehiculo_id: 1,
    celda_id: 2,
    entrada: '2026-10-19T15:00:00Z',
    salida: null,
    duracion_minutos: null,
    operador_entrada_id: 4,
    operador_salida_id: null,
    operador_entrada_nombre: 'Prueba',
    operador_salida_nombre: null,
  };
  const state = {
    vehiculo: {
      id: 1,
      placa: 'TEST-A',
      marca: 'Prueba',
      color: 'Azul',
      modelo: 2026,
      tipo: 'MOTO',
    },
    esta_dentro: true,
    estancia: { ...stay, celda, operador_entrada: { id: 4, nombre: 'Prueba', telefono: '001' } },
  };
  beforeEach(() => {
    currentUser = signal(authenticatedUser);
    TestBed.configureTestingModule({
      imports: [ControlAcceso],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ControlAcceso);
    c = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  it('carga celdas libres compatibles y registra ingreso sin elegir un operador', async () => {
    c.entrada.controls.placa.setValue('test-a');
    await new Promise((resolve) => setTimeout(resolve, 375));
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    http.expectOne('/estancias/celdas-disponibles?tipo=MOTO').flush([
      celda,
      { ...celda, id: 5, codigo: 'M-02' },
    ]);
    fixture.detectChanges();
    const cellSelect = (fixture.nativeElement as HTMLElement).querySelector(
      '#entry-cell',
    ) as HTMLSelectElement;
    expect(cellSelect.options.length).toBe(3);
    expect(cellSelect.options[1].textContent).toContain('M-01');
    expect(c.entrada.controls.celda_id.value).toBe(2);
    c.registrarEntrada();
    c.registrarEntrada();
    const req = http.expectOne('/estancias/entrada');
    expect(req.request.body).toEqual({ placa: 'TEST-A', celda_id: 2 });
    req.flush(stay);
    expect(c.exitoEntrada()).toContain('M-01');
    expect(c.exitoEntrada()).toContain('Bogotá');
  });
  it('rechaza blancos y muestra los conflictos de ocupación y referencias', () => {
    c.entrada.setValue({ placa: ' ', celda_id: 2 });
    c.registrarEntrada();
    http.expectNone('/estancias/entrada');
    for (const [status, detail] of [
      [409, 'El vehículo ya está dentro.'],
      [409, 'La celda está ocupada.'],
      [404, 'Celda no encontrada.'],
    ] as const) {
      c.entrada.controls.placa.setValue('TEST-A');
      c.registrarEntrada();
      http.expectOne('/estancias/entrada').flush({ detail }, { status, statusText: 'Error' });
      expect(c.errorEntrada()).toBe(detail);
      expect(c.saving()).toBe(false);
    }
  });
  it('descarta respuestas antiguas y no permite salida al cambiar de placa', () => {
    c.consulta.setValue({ placa: 'TEST-A' });
    c.buscar();
    c.consulta.controls.placa.setValue('TEST-B');
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    expect(c.estado()).toBeNull();
    c.registrarSalida();
    http.expectNone('/estancias/salida');
    c.consulta.controls.placa.setValue('TEST-A');
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    c.consulta.controls.placa.setValue('TEST-B');
    expect(c.estado()).toBeNull();
  });
  it('consulta antes de salir, envía solo placa y usa el operador devuelto para el recibo', () => {
    c.consulta.setValue({ placa: 'test-a' });
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    c.registrarSalida();
    c.registrarSalida();
    const req = http.expectOne('/estancias/salida');
    expect(req.request.body).toEqual({ placa: 'TEST-A' });
    req.flush({
      ...stay,
      salida: '2026-10-19T16:00:00Z',
      operador_salida_id: 4,
      operador_salida_nombre: 'Prueba',
      placa: 'TEST-A',
      tipo_vehiculo: 'MOTO',
      celda: 'M-01',
      cliente: { nombre: 'Cliente de prueba', documento: 'CL-001' },
      estado_mensualidad: 'Mensualidad activa / Sin cobro por tiempo',
      operador_ingreso: 'Prueba',
      operador_salida: 'Prueba',
      fecha_ingreso: '2026-10-19T15:00:00Z',
      fecha_salida: '2026-10-19T16:00:00Z',
      duracion_minutos: 60,
      duracion_formateada: '1 h 0 min (60 min)',
    });
    expect(c.exitoSalida()).toContain('Salida registrada');
    expect(c.exitoSalida()).toContain('60 min');
    expect(c.datosSalida?.nombre_operador).toBe('Prueba');
    expect(c.datosSalida?.duracion_minutos).toBe(60);
  });
  it('distingue no registrado y conexión fallida e invalida salida rechazada', () => {
    c.consulta.setValue({ placa: 'TEST-A' });
    c.buscar();
    http
      .expectOne('/estancias/vehiculo/TEST-A')
      .flush({}, { status: 404, statusText: 'Not Found' });
    expect(c.errorConsulta()).toBe('Vehículo no registrado.');
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').error(new ProgressEvent('error'));
    expect(c.errorConsulta()).toContain('No se pudo conectar');
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    c.registrarSalida();
    http
      .expectOne('/estancias/salida')
      .flush({ detail: 'Sin estancia abierta.' }, { status: 409, statusText: 'Conflict' });
    expect(c.estado()).toBeNull();
    expect(c.errorConsulta()).toContain('Consulta nuevamente');
  });
  it('muestra el detalle HTTP de errores del servidor al buscar', () => {
    c.consulta.controls.placa.setValue('LWM-614');
    c.buscar();
    http
      .expectOne('/estancias/vehiculo/LWM-614')
      .flush(
        { detail: 'No se pudo serializar el operador de ingreso.' },
        { status: 500, statusText: 'Internal Server Error' },
      );
    expect(c.errorConsulta()).toBe('No se pudo serializar el operador de ingreso.');
  });
  it('renderiza en la tarjeta la estancia activa y su operador de ingreso', () => {
    c.consulta.controls.placa.setValue('TEST-A');
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.vehicle-card .vehicle-facts')?.textContent).toContain(
      'Prueba',
    );
    expect(root.querySelector('.vehicle-card .vehicle-facts')?.textContent).toContain(
      'Operador de ingreso',
    );
  });
  it('muestra el usuario autenticado y no ofrece selectores de operador para estancias', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('#entry-operator')).toBeNull();
    expect(root.querySelector('#exit-operator')).toBeNull();
    expect(root.textContent).toContain('Usuario autenticado');
    expect(root.textContent).toContain('OPERADOR');
    expect(root.querySelector('#quick-novedad-operator')).toBeNull();
    currentUser.set({ ...authenticatedUser, rol: 'ADMINISTRADOR' });
    fixture.detectChanges();
    expect(root.textContent).toContain('ADMINISTRADOR');
  });
  it('registra la novedad con el operador de sesión y no ofrece selección manual', () => {
    c.consulta.controls.placa.setValue('TEST-A');
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    c.showNovedad.set(true);
    c.descripcionNovedad.set('Revisar el estado del vehículo.');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('#quick-novedad-operator')).toBeNull();
    expect(root.textContent).toContain('Operador responsable');
    expect(root.textContent).toContain('Usuario autenticado');
    c.registrarNovedad();
    const req = http.expectOne('/novedades');
    expect(req.request.body).toEqual({
      vehiculo_id: 1,
      estancia_id: 3,
      operador_id: 4,
      descripcion: 'Revisar el estado del vehículo.',
    });
    req.flush({});
    expect(c.exitoNovedad()).toContain('TEST-A');
  });
  it('bloquea el registro de novedad si la sesión no está vinculada a un operador', () => {
    currentUser.set({ ...authenticatedUser, operador_id: null });
    c.consulta.controls.placa.setValue('TEST-A');
    c.buscar();
    http.expectOne('/estancias/vehiculo/TEST-A').flush(state);
    c.showNovedad.set(true);
    c.descripcionNovedad.set('Descripción');
    c.registrarNovedad();
    http.expectNone('/novedades');
    expect(c.errorNovedad()).toContain('no tiene un operador asociado');
  });
  it('explica cómo resolver una cuenta sin operador asociado', () => {
    currentUser.set({ ...authenticatedUser, operador_id: null });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Gestión de Usuarios');
    expect(root.textContent).toContain('ID Operador Vinculado');
    expect(root.querySelector('#entry-cell')).not.toBeNull();
  });
  it('interpreta el offset recibido y presenta el mismo instante en Bogotá', () => {
    expect(c.fecha('2026-10-19T15:00:00Z')).toBe(c.fecha('2026-10-19T10:00:00-05:00'));
    expect(c.fecha('2026-10-19T15:00:00Z')).toContain('10:00:00');
  });
});
