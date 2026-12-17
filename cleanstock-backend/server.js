// Carga las variables del archivo .env
require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('./app');
const { syncDatabase, User, Product } = require('./models');
const { markExpiredLots } = require('./services/stockService');
const { seedDemo, isDatabaseEmpty } = require('./services/demoSeed');

// Puerto del servidor: el del .env o 3000
const PORT = process.env.PORT || 3000;

// Si no hay ningún Administrador, crea uno para poder entrar la primera vez
const autoSeedAdmin = async () => {
  try {
    const hasAdmin = await User.exists({ role: 'Administrador' });
    // Ya hay uno: no hace nada
    if (hasAdmin) return;

    const username = 'admin@cleanstock.com';
    const generated = !process.env.ADMIN_INITIAL_PASSWORD;
    // Usa la clave del .env o genera una al azar
    const password = process.env.ADMIN_INITIAL_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    await User.create({
      username,
      email: username,
      passwordHash,
      role: 'Administrador',
      firstName: 'Administrador',
      lastName: 'Principal',
      isActive: true
    });
    console.log(`Usuario administrador de prueba creado: ${username}`);
    // Si la clave se generó, la muestra en la consola
    if (generated) {
      console.log(`Falta ADMIN_INITIAL_PASSWORD en el .env; se generó la clave temporal: ${password}`);
    }
    console.log('Cambiá la contraseña después de ingresar.');
  } catch (err) {
    console.error('Error creando el administrador inicial:', err.message);
  }
};

// Marca los lotes vencidos al arrancar y después cada una hora
const scheduleExpirationCheck = () => {
  const run = async () => {
    try {
      const expired = await markExpiredLots();
      if (expired > 0) console.log(`${expired} lote(s) marcados como VENCIDOS`);
    } catch (err) {
      console.error('Error revisando vencimientos:', err.message);
    }
  };
  // La primera vez, apenas arranca
  run();
  // Después, cada una hora (unref deja cerrar el servidor sin esperar al intervalo)
  setInterval(run, 60 * 60 * 1000).unref();
};

// Si DEMO_DATA=true y la base está vacía, carga los datos de demostración
const autoSeedDemo = async () => {
  if (process.env.DEMO_DATA !== 'true') return;
  try {
    if (!(await isDatabaseEmpty())) return;
    await seedDemo(app, process.env.ADMIN_INITIAL_PASSWORD);
    console.log('Datos de demostración cargados (los usuarios usan la clave de ADMIN_INITIAL_PASSWORD).');
  } catch (err) {
    console.error('No se cargaron los datos de demostración:', err.message);
  }
};

// Actualiza los índices de productos (por ejemplo, el de nombre y marca únicos)
const syncProductIndexes = async () => {
  try {
    await Product.syncIndexes();
  } catch (error) {
    console.error('No se pudieron actualizar los índices de productos:', error.message);
  }
};

// Arranca todo en orden: base, índices, administrador, datos de demo, vencimientos y servidor
const startServer = async () => {
  await syncDatabase();
  await syncProductIndexes();
  await autoSeedAdmin();
  await autoSeedDemo();
  scheduleExpirationCheck();
  app.listen(PORT, () => {
    console.log(`Servidor de CleanStock corriendo en http://localhost:${PORT}`);
  });
};

// Arranca el servidor
startServer();
