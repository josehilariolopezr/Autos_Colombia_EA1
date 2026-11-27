from datetime import date, datetime, timedelta, timezone
from io import StringIO
from pathlib import Path
import importlib.util
from types import SimpleNamespace
from unittest.mock import MagicMock
from zoneinfo import ZoneInfo

from alembic import command
from alembic.config import Config
import pytest
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex

from app.models import Base, Celda, Cliente, Estancia, Operador, Usuario, Vehiculo
from app.schemas.estancia import EntradaCrear, SalidaCrear
from app.services.estancia import EstanciaError, ServicioEstancia, formato_duracion

ENTRADA = datetime(2026, 10, 19, 10, tzinfo=timezone.utc)


def test_cerrar_asigna_fecha_relacion_e_id_sin_sesion():
    estancia = Estancia(entrada=ENTRADA)
    operador = Operador(id=7, nombre="Prueba", telefono="001")
    assert estancia.esta_abierta() is True
    # Misma hora absoluta con otro huso: la igualdad está permitida.
    salida = ENTRADA.astimezone(timezone(timedelta(hours=-5)))
    estancia.cerrar(salida, operador)
    assert estancia.esta_abierta() is False
    assert estancia.salida == salida
    assert estancia.duracion_minutos == 1
    assert estancia.operador_salida is operador
    assert estancia.operador_salida_id == 7
    with pytest.raises(ValueError, match="cerrada"):
        estancia.cerrar(ENTRADA + timedelta(hours=1), operador)
    assert estancia.salida == salida


@pytest.mark.parametrize(
    ("segundos", "esperado"),
    [(1, 1), (60, 1), (120, 2), (180, 3), (90, 2), (150, 3), (210, 4)],
)
def test_cerrar_persiste_duracion_minutos_redondeada(segundos, esperado):
    estancia = Estancia(entrada=ENTRADA)
    estancia.cerrar(ENTRADA + timedelta(seconds=segundos), Operador(id=7))
    assert estancia.duracion_minutos == esperado


def test_formatea_tiempos_cortos_y_mayores_a_una_hora():
    assert formato_duracion(3) == "3 min"
    assert formato_duracion(135) == "2 h 15 min (135 min)"


@pytest.mark.parametrize("salida", [None, "2026-10-19", datetime(2026, 10, 19), ENTRADA - timedelta(microseconds=1)])
def test_rechaza_fecha_invalida_sin_cambiar_estado(salida):
    estancia = Estancia(entrada=ENTRADA)
    with pytest.raises(ValueError):
        estancia.cerrar(salida, Operador(id=7))
    assert estancia.esta_abierta()
    assert estancia.operador_salida is None
    assert estancia.operador_salida_id is None


@pytest.mark.parametrize("entrada", [None, datetime(2026, 10, 19)])
def test_cerrar_requiere_entrada_cargada_con_zona(entrada):
    with pytest.raises(ValueError, match="entrada"):
        Estancia(entrada=entrada).cerrar(ENTRADA, Operador(id=7))


@pytest.mark.parametrize("operador", [None, 7, Operador(nombre="Sin persistir", telefono="001")])
def test_operador_invalido_no_deja_cierre_parcial(operador):
    estancia = Estancia(entrada=ENTRADA)
    with pytest.raises(ValueError, match="operador"):
        estancia.cerrar(ENTRADA, operador)
    assert estancia.salida is None
    assert estancia.operador_salida_id is None


def test_relaciones_y_columnas():
    mapper = sa.inspect(Estancia)
    assert mapper.relationships.operador_entrada.local_columns == {Estancia.__table__.c.operador_entrada_id}
    assert mapper.relationships.operador_salida.local_columns == {Estancia.__table__.c.operador_salida_id}
    for relation in mapper.relationships:
        assert not relation.cascade.delete and not relation.cascade.delete_orphan
    table = Estancia.__table__
    assert {c.name for c in table.c if c.nullable} == {
        "salida",
        "duracion_minutos",
        "operador_salida_id",
    }
    assert isinstance(table.c.id.type, sa.BigInteger) and table.c.id.identity.always
    assert table.c.entrada.type.timezone and table.c.salida.type.timezone
    assert str(table.c.entrada.server_default.arg) == "now()"
    assert len(table.foreign_keys) == 4
    assert all(fk.ondelete == "RESTRICT" for fk in table.foreign_keys)


def test_migracion_coincide_con_modelo_y_compila_sql(monkeypatch):
    root = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location("estancia_migration", root / "migrations/versions/0002_estancia.py")
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    metadata = sa.MetaData()
    for name in ("vehiculo", "celda", "operador"):
        Base.metadata.tables[name].to_metadata(metadata)

    def create_index(name, table_name, columns, **kwargs):
        sa.Index(name, *(metadata.tables[table_name].c[c] for c in columns), **kwargs)

    monkeypatch.setattr(migration.op, "create_table", lambda name, *args: sa.Table(name, metadata, *args))
    monkeypatch.setattr(migration.op, "create_index", create_index)
    migration.upgrade()
    assert migration.revision == "0002" and migration.down_revision == "0001"
    dialect = postgresql.dialect()
    expected = Estancia.__table__
    actual = metadata.tables["estancia"]
    assert [
        (column.name, str(column.type), column.nullable)
        for column in actual.columns
    ] == [
        (column.name, str(column.type), column.nullable)
        for column in expected.columns
        if column.name != "duracion_minutos"
    ]
    actual_checks = {
        (constraint.name, str(constraint.sqltext))
        for constraint in actual.constraints
        if isinstance(constraint, sa.CheckConstraint)
    }
    expected_checks = {
        (constraint.name, str(constraint.sqltext))
        for constraint in expected.constraints
        if isinstance(constraint, sa.CheckConstraint)
        and constraint.name != "ck_estancia_duracion_minutos"
    }
    assert actual_checks == expected_checks
    assert {
        (foreign_key.parent.name, foreign_key.target_fullname, foreign_key.ondelete)
        for foreign_key in actual.foreign_keys
    } == {
        (foreign_key.parent.name, foreign_key.target_fullname, foreign_key.ondelete)
        for foreign_key in expected.foreign_keys
    }
    assert {str(CreateIndex(i).compile(dialect=dialect)) for i in actual.indexes} == {
        str(CreateIndex(i).compile(dialect=dialect)) for i in expected.indexes
    }


def test_migracion_agrega_y_rellena_duracion_sin_conectar():
    output = StringIO()
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"), output_buffer=output)
    command.upgrade(config, "0009:0010", sql=True)
    sql = " ".join(output.getvalue().split())
    assert "ALTER TABLE estancia ADD COLUMN duracion_minutos INTEGER" in sql
    assert "UPDATE estancia SET duracion_minutos" in sql
    assert "GREATEST( 1" in sql
    assert "ck_estancia_duracion_minutos" in sql


def test_alembic_offline_solo_agrega_estancia():
    output = StringIO()
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"), output_buffer=output)
    command.upgrade(config, "0001:0002", sql=True)
    sql = output.getvalue()
    assert "CREATE TABLE estancia" in sql
    assert "CREATE TABLE vehiculo" not in sql
    assert "DROP TABLE" not in sql
    assert sql.count("WHERE salida IS NULL") == 2
    assert sql.count("ON DELETE RESTRICT") == 4
    assert "TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL" in sql
    assert "CHECK (salida >= entrada)" in sql
    assert "CHECK ((salida IS NULL) = (operador_salida_id IS NULL))" in sql
    assert "CREATE INDEX ix_estancia_vehiculo_entrada ON estancia (vehiculo_id, entrada)" in sql


def _session_and_operator(operator_id: int = 7) -> tuple[MagicMock, Usuario, Operador, Operador]:
    session = MagicMock()
    session.begin.return_value.__enter__.return_value = session
    session.begin.return_value.__exit__.return_value = None
    operator = Operador(
        id=operator_id,
        nombre="Operador autenticado",
        telefono="3001234567",
        activo=True,
    )
    other_operator = Operador(
        id=99,
        nombre="Otro operador",
        telefono="3007654321",
        activo=True,
    )
    user = Usuario(
        id=8,
        nombre="Usuario autenticado",
        documento="1000000008",
        correo="usuario@autoscolombia.com",
        password_hash="hash",
        rol="OPERADOR",
        activo=True,
        operador_id=operator_id,
    )
    expiry = datetime.now(ZoneInfo("America/Bogota")).date() + timedelta(days=1)

    def get_model(model: type, primary_key: int) -> object | None:
        if model is Operador and primary_key == operator_id:
            return operator
        if model is Operador and primary_key == other_operator.id:
            return other_operator
        if model is Cliente:
            return SimpleNamespace(activo=True, vencimiento=expiry)
        return None

    session.get.side_effect = get_model
    return session, user, operator, other_operator


def test_ingreso_usa_operador_vinculado_a_la_sesion_e_incluye_su_nombre() -> None:
    session, user, operator, other_operator = _session_and_operator()
    vehicle = Vehiculo(
        id=2,
        placa="ABC123",
        color="Azul",
        modelo=2025,
        marca="Prueba",
        tipo="MOTO",
        cliente_id=3,
        activo=True,
    )
    cell = Celda(id=4, codigo="M-01", tipo="Moto", estado="ACTIVA")

    def scalar(statement: object) -> object | None:
        query = str(statement).lower()
        if "from vehiculo" in query:
            return vehicle
        if "from celda" in query:
            return cell
        if "from estancia" in query:
            return None
        return None

    session.scalar.side_effect = scalar
    session.add.side_effect = lambda estancia: setattr(estancia, "id", 12)
    data = EntradaCrear(placa="ABC123", celda_id=4, operador_id=other_operator.id)

    response = ServicioEstancia(session).entrada(data, current_user=user)

    saved = session.add.call_args.args[0]
    assert saved.operador_entrada_id == operator.id
    assert response.operador_entrada_nombre == operator.nombre
    assert response.operador_salida_nombre is None


def test_salida_usa_operador_vinculado_a_la_sesion_e_incluye_su_nombre() -> None:
    session, user, operator, other_operator = _session_and_operator()
    cliente = Cliente(
        id=3,
        codigo="CL-003",
        nombre="Cliente de prueba",
        telefono="3001234567",
        vencimiento=datetime.now(ZoneInfo("America/Bogota")).date() + timedelta(days=1),
        activo=True,
    )
    vehicle = Vehiculo(
        id=2,
        placa="ABC123",
        color="Azul",
        modelo=2025,
        marca="Prueba",
        tipo="MOTO",
        cliente_id=3,
        activo=True,
        cliente=cliente,
    )
    cell = Celda(id=4, codigo="M-01", tipo="Moto", estado="ACTIVA")
    opened = Estancia(
        id=12,
        vehiculo_id=2,
        celda_id=4,
        entrada=ENTRADA,
        operador_entrada_id=operator.id,
        operador_entrada=operator,
        vehiculo=vehicle,
        celda=cell,
    )
    session.scalar.side_effect = [vehicle, opened]
    data = SalidaCrear(placa="ABC123", operador_id=other_operator.id)

    response = ServicioEstancia(session).salida(data, current_user=user)

    assert opened.operador_salida_id == operator.id
    assert response.operador_entrada_nombre == operator.nombre
    assert response.operador_salida_nombre == operator.nombre
    assert response.placa == "ABC123"
    assert response.celda == "M-01"
    assert response.cliente is not None
    assert response.cliente.documento == "CL-003"
    assert response.estado_mensualidad == "Mensualidad activa / Sin cobro por tiempo"
    assert response.duracion_minutos == opened.duracion_minutos
    assert response.duracion_minutos >= 1
    assert response.fecha_ingreso == ENTRADA
    assert response.fecha_salida == opened.salida


def test_rechaza_movimiento_si_usuario_no_tiene_operador_vinculado() -> None:
    user = Usuario(
        id=8,
        nombre="Usuario autenticado",
        documento="1000000008",
        correo="usuario@autoscolombia.com",
        password_hash="hash",
        rol="ADMINISTRADOR",
        activo=True,
        operador_id=None,
    )

    with pytest.raises(EstanciaError, match="vinculada a un operador"):
        ServicioEstancia(MagicMock())._operador_autenticado(user)


def test_consultar_estancia_abierta_carga_cliente_celda_y_operador_para_la_respuesta() -> None:
    session = MagicMock()
    session.begin.return_value.__enter__.return_value = session
    session.begin.return_value.__exit__.return_value = None
    operator = Operador(id=7, nombre="Operador de ingreso", telefono="3001234567", activo=True)
    cell = Celda(id=4, codigo="M-01", tipo="Moto", estado="ACTIVA")
    client = Cliente(
        id=3,
        codigo="CL-003",
        nombre="Cliente de prueba",
        telefono="3007654321",
        vencimiento=date(2026, 12, 24),
        activo=True,
    )
    vehicle = Vehiculo(
        id=2,
        placa="ABC123",
        color="Azul",
        modelo=2025,
        marca="Prueba",
        tipo="MOTO",
        cliente_id=client.id,
        activo=True,
        cliente=client,
    )
    stay = Estancia(
        id=12,
        vehiculo_id=vehicle.id,
        celda_id=cell.id,
        entrada=ENTRADA,
        operador_entrada_id=operator.id,
        operador_entrada=operator,
        celda=cell,
    )
    session.execute.return_value.one_or_none.return_value = (vehicle, stay)

    response = ServicioEstancia(session).consultar("abc123")

    assert response.esta_dentro is True
    assert response.vehiculo.placa == "ABC123"
    assert response.vehiculo.cliente is not None
    assert response.vehiculo.cliente.nombre == "Cliente de prueba"
    assert response.estancia is not None
    assert response.estancia.celda.codigo == "M-01"
    assert response.estancia.operador_entrada.nombre == "Operador de ingreso"
    statement = str(session.execute.call_args.args[0]).lower()
    assert "left outer join cliente" in statement
    assert "left outer join celda" in statement
    assert "left outer join operador" in statement
