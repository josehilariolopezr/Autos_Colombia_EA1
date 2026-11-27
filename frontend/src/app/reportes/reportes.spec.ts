import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Reportes } from './reportes';

describe('Reportes operativos', () => {
  let fixture: ComponentFixture<Reportes>;
  let http: HttpTestingController;

  const summary = {
    total_celdas: 2,
    celdas_disponibles: 1,
    celdas_ocupadas: 1,
    estancias_activas: 1,
    mensualidades_activas: 1,
    recaudacion_hoy: 120000,
    variacion_recaudacion_pct: null,
    variacion_ocupadas_24h: 0,
    celdas: [],
  };
  const report = {
    estancias_recientes: [{
      id: 1,
      placa: 'ABC123',
      celda: 'A-01',
      entrada: '2026-11-21T14:00:00Z',
      salida: null,
      cliente_nombre: 'Ana Pérez',
      operador_entrada_nombre: 'Luis',
      operador_salida_nombre: null,
    }],
    pagos_mensualidad: [{
      id: 2,
      fecha_pago: '2026-11-21T15:00:00Z',
      operador_nombre: 'Luis',
      cliente_nombre: 'Ana Pérez',
      placa: 'ABC123',
      metodo_pago: 'EFECTIVO',
      valor: 120000,
      fecha_inicio: '2026-11-21',
      fecha_fin: '2026-12-20',
    }],
  };
  const operatorPage = {
    items: [{ id: 3, nombre: 'Luis', telefono: '3001234567', activo: false }],
    total: 1,
    offset: 0,
    limit: 100,
  };
  const monthlyReport = {
    mes: 11,
    anio: 2026,
    ranking: [{
      posicion: 1,
      cliente_id: 4,
      cliente_nombre: 'Ana Pérez',
      documento: 'CL-004',
      placas: ['ABC123'],
      total_ingresos: 2,
      total_duracion_minutos: 120,
      promedio_minutos_visita: 60,
    }],
    detalle_cliente: null,
  };

  function flushInitialRequests(): void {
    http.expectOne('/dashboard/resumen').flush(summary);
    http.expectOne('/reportes/operativos').flush(report);
    http.expectOne('/operadores?offset=0&limit=100&incluir_inactivos=true').flush(operatorPage);
    http.expectOne((request) => request.url === '/reportes/uso-estancia-mensual').flush(monthlyReport);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Reportes],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Reportes);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('conserva los indicadores, filtra ambas tablas y limpia los filtros', async () => {
    flushInitialRequests();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.report-kpis article')).toHaveLength(3);
    expect(root.textContent).toContain('Estancias recientes');
    expect(root.textContent).toContain('Pagos de mensualidades registrados');
    expect(root.textContent).toContain('Ana Pérez');
    expect(root.textContent).toContain('Luis (Inactivo)');

    const date = root.querySelector<HTMLInputElement>('input[name="fecha"]')!;
    date.value = '2026-11-21';
    date.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    const operator = root.querySelector<HTMLSelectElement>('select[name="operador"]')!;
    operator.value = '3';
    operator.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    const search = root.querySelector<HTMLInputElement>('input[name="busqueda"]')!;
    search.value = ' ABC123 ';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    root.querySelector<HTMLFormElement>('.report-filters')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();

    http.expectOne('/dashboard/resumen').flush(summary);
    http.expectOne('/reportes/operativos?fecha=2026-11-21&operador_id=3&busqueda=ABC123').flush(report);
    http.expectOne('/operadores?offset=0&limit=100&incluir_inactivos=true').flush(operatorPage);
    fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('.secondary-button')!.click();
    fixture.detectChanges();
    expect(root.querySelector<HTMLInputElement>('input[name="fecha"]')!.value).toBe('');
    expect(root.querySelector<HTMLSelectElement>('select[name="operador"]')!.value).toBe('');
    expect(root.querySelector<HTMLInputElement>('input[name="busqueda"]')!.value).toBe('');
    http.expectOne('/dashboard/resumen').flush(summary);
    http.expectOne('/reportes/operativos').flush(report);
    http.expectOne('/operadores?offset=0&limit=100&incluir_inactivos=true').flush(operatorPage);
  });

  it('filtra por cliente o placa y muestra el detalle mensual totalizado', () => {
    flushInitialRequests();
    const root = fixture.nativeElement as HTMLElement;
    const period = root.querySelector<HTMLInputElement>('input[name="periodo"]')!;
    period.value = '2026-11';
    period.dispatchEvent(new Event('input', { bubbles: true }));
    const search = root.querySelector<HTMLInputElement>('input[name="cliente-busqueda"]')!;
    search.value = 'ABC123';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    root.querySelector<HTMLFormElement>('.monthly-filters')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    http
      .expectOne('/reportes/uso-estancia-mensual?mes=11&anio=2026&busqueda=ABC123')
      .flush(monthlyReport);
    fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('.client-select')!.click();
    const detailReport = {
      ...monthlyReport,
      detalle_cliente: {
        cliente_id: 4,
        cliente_nombre: 'Ana Pérez',
        documento: 'CL-004',
        total_ingresos: 2,
        total_duracion_minutos: 1420,
        estancias: [{
          estancia_id: 6,
          placa: 'ABC123',
          fecha_ingreso: '2026-11-21T14:00:00Z',
          fecha_salida: '2026-11-21T14:03:00Z',
          celda: 'A-01',
          duracion_minutos: 3,
        }],
      },
    };
    http
      .expectOne('/reportes/uso-estancia-mensual?mes=11&anio=2026&cliente_id=4&busqueda=ABC123')
      .flush(detailReport);
    fixture.detectChanges();
    expect(root.textContent).toContain('Detalle de Ana Pérez');
    expect(root.textContent).toContain('1.420 minutos (23 h 40 min) en 2 visitas');
    expect(root.textContent).toContain('Fecha y hora de entrada');
  });
});
