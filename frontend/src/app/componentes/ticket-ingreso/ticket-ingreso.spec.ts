import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TicketIngresoComponent } from './ticket-ingreso';

describe('TicketIngresoComponent', () => {
  let component: TicketIngresoComponent;
  let fixture: ComponentFixture<TicketIngresoComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ TicketIngresoComponent ]
    }).compileComponents();

    fixture = TestBed.createComponent(TicketIngresoComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('imprime la duración de salida y confirma que no se liquida tiempo', () => {
    fixture.componentRef.setInput('estancia', {
      placa_vehiculo: 'ABC123',
      tipo_vehiculo: 'AUTOMOVIL',
      codigo_celda: 'A-01',
      nombre_cliente: 'Ana Pérez',
      documento_cliente: 'CL-001',
      operador_ingreso: 'Operador de entrada',
      operador_salida: 'Operador de salida',
      fecha_ingreso: '2026-11-27T14:00:00Z',
      fecha_salida: '2026-11-27T16:25:00Z',
      duracion_minutos: 145,
      duracion_formateada: '2 h 25 min (145 min)',
      estado_mensualidad: 'Mensualidad activa / Sin cobro por tiempo',
      tipo_ticket: 'SALIDA',
      nombre_operador: 'Operador de salida',
    });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('HORA DE INGRESO');
    expect(text).toContain('HORA DE SALIDA');
    expect(text).toContain('145 minutos (2 h 25 min)');
    expect(text).toContain('Control de permanencia');
    expect(text).toContain('Sin cobro por tiempo');
    expect(text).toContain('$0 a cobrar');
  });
});