import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Usuario } from '../models/usuario';
import { Novedad, NovedadCrear } from '../models/novedad';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { EstanciasService } from '../services/estancias.service';
import { NovedadesService } from '../services/novedades.service';
import { OperadoresService } from '../services/operadores.service';
import { Clientes } from './clientes';

describe('Clientes y novedades', () => {
  let fixture: ComponentFixture<Clientes>;
  let savedPayload: NovedadCrear | null;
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
  const vehicle = {
    id: 21,
    placa: 'TEST-B',
    marca: 'Prueba',
    color: 'Azul',
    modelo: 2026,
    tipo: 'MOTO',
  };

  beforeEach(() => {
    savedPayload = null;
    const novedadesApi = {
      list: () => of([]),
      create: (data: NovedadCrear) => {
        savedPayload = data;
        const result: Novedad = {
          id: 1,
          vehiculo_id: data.vehiculo_id,
          estancia_id: data.estancia_id,
          operador_id: data.operador_id,
          descripcion: data.descripcion,
          fecha_registro: '2026-10-19T15:00:00Z',
          placa: vehicle.placa,
          nombre_operador: 'Operador autenticado',
        };
        return of(result);
      },
    };

    TestBed.configureTestingModule({
      imports: [Clientes],
      providers: [
        provideRouter([]),
        {
          provide: ApiService,
          useValue: {
            clients: () => of({ items: [], total: 0, offset: 0, limit: 100 }),
            list: () => of({ items: [vehicle], total: 1, offset: 0, limit: 100 }),
          },
        },
        { provide: AuthService, useValue: { currentUser: signal(authenticatedUser) } },
        { provide: NovedadesService, useValue: novedadesApi },
        { provide: EstanciasService, useValue: {} },
        { provide: OperadoresService, useValue: { get: () => of(null) } },
      ],
    });
    fixture = TestBed.createComponent(Clientes);
    fixture.detectChanges();
  });

  it('muestra el responsable autenticado y registra la novedad sin selector de operador', () => {
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.tabs button:nth-child(2)')!.click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.toolbar .primary')!.click();
    fixture.detectChanges();

    expect(root.querySelector('#novedad-operator')).toBeNull();
    expect(root.textContent).toContain('Operador responsable');
    expect(root.textContent).toContain('Usuario autenticado');
    expect(root.textContent).toContain('OPERADOR');

    const vehicleSelect = root.querySelector<HTMLSelectElement>('#novedad-vehicle')!;
    vehicleSelect.value = '21';
    vehicleSelect.dispatchEvent(new Event('change'));
    const description = root.querySelector<HTMLTextAreaElement>('#novedad-description')!;
    description.value = 'Verificar vehículo.';
    description.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('.new-client .primary')!.click();
    expect(savedPayload).toEqual({
      vehiculo_id: 21,
      estancia_id: null,
      operador_id: 4,
      descripcion: 'Verificar vehículo.',
    });
  });
});
