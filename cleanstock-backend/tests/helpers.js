// Clave fija para los tokens y límite de login alto, solo para las pruebas
process.env.JWT_SECRET = 'secreto_solo_para_tests';
process.env.LOGIN_RATE_LIMIT = '1000';

const bcrypt = require('bcryptjs');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { mongoose } = require('../config/database');
const app = require('../app');
const { User, PhysicalSpace, Product, Category } = require('../models');
const { clearSettingsCache } = require('../services/settingsService');

// Base de datos en memoria: no toca la base real
let mongoServer;

// Arranca la base en memoria y se conecta
const startDatabase = async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.syncIndexes()));
};

// Se desconecta y apaga la base
const stopDatabase = async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
};

// Borra todos los datos entre una prueba y otra
const clearDatabase = async () => {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map(c => c.deleteMany({})));
  clearSettingsCache();
};

// Contraseña de los usuarios de prueba
const PASSWORD = 'clave123';

// Crea un usuario de prueba con el rol indicado
const createUser = async (role, extra = {}) => {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const username = `${role.replace(/\s/g, '').toLowerCase()}${Math.random().toString(36).slice(2, 7)}@test.com`;
  return User.create({ username, email: username, passwordHash, role, firstName: role, lastName: 'Test', ...extra });
};

// Inicia sesión y devuelve el token
const login = async (user) => {
  const res = await request(app).post('/api/auth/login').send({ username: user.username, password: PASSWORD });
  return res.body.token;
};

// Escenario de prueba: dos sucursales, un producto y un usuario de cada rol con su token
const seedScenario = async () => {
  const [central, norte] = await PhysicalSpace.create([
    { name: 'Central', type: 'sucursal' },
    { name: 'Norte', type: 'sucursal' }
  ]);
  const category = await Category.create({ name: 'Limpieza' });
  const product = await Product.create({ name: 'Lavandina 1L', categoryId: category._id, minimumStock: 5 });

  const admin = await createUser('Administrador');
  const responsable = await createUser('Usuario Responsable', { physicalSpaceId: central._id });
  const solicitante = await createUser('Solicitante', { physicalSpaceId: norte._id });
  const despachante = await createUser('Despachante');

  return {
    central,
    norte,
    category,
    product,
    admin,
    responsable,
    solicitante,
    despachante,
    tokens: {
      admin: await login(admin),
      responsable: await login(responsable),
      solicitante: await login(solicitante),
      despachante: await login(despachante)
    }
  };
};

// Encabezado con el token para las peticiones
const auth = (token) => ({ Authorization: `Bearer ${token}` });

// Comparaciones de las pruebas con nombres fáciles de leer (expect(x).toBe(y))
const assert = require('node:assert/strict');
const expect = (actual) => ({
  toBe: (expected) => assert.strictEqual(actual, expected),
  toEqual: (expected) => assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected),
  toHaveLength: (length) => assert.strictEqual(actual.length, length, `se esperaban ${length} elementos y hay ${actual.length}`),
  toMatch: (regex) => assert.match(actual, regex),
  toBeTruthy: () => assert.ok(actual),
  toBeDefined: () => assert.notStrictEqual(actual, undefined),
  toContain: (item) => assert.ok(actual.includes(item), `no contiene ${item}`)
});

// Exporta las ayudas para todos los archivos de pruebas
module.exports = {
  expect,
  app,
  request,
  startDatabase,
  stopDatabase,
  clearDatabase,
  createUser,
  login,
  seedScenario,
  auth,
  PASSWORD
};
