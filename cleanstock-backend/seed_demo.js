require('dotenv').config();
const bcrypt = require('bcryptjs');
const app = require('./app');
const { connectDB, mongoose, User } = require('./models');
const { seedDemo } = require('./services/demoSeed');

// Script para cargar los datos de demostración a mano
async function main() {
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  // Sin clave en el .env no sigue
  if (!password) {
    console.error('Falta ADMIN_INITIAL_PASSWORD en el archivo .env. Definila y volvé a ejecutar el script.');
    process.exit(1);
  }

  try {
    await connectDB();

    // Si no hay Administrador, lo crea primero
    if (!(await User.exists({ role: 'Administrador' }))) {
      await User.create({
        username: 'admin@cleanstock.com',
        email: 'admin@cleanstock.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: 'Administrador',
        firstName: 'Administrador',
        lastName: 'Principal',
        isActive: true
      });
    }

    // Carga los datos y muestra los usuarios creados
    const { users } = await seedDemo(app, password);
    console.log('Datos de demostración cargados. Usuarios (todos con la clave de ADMIN_INITIAL_PASSWORD):');
    users.forEach(u => console.log(`  - ${u}`));
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error(`No se cargaron los datos de demostración: ${err.message}`);
    process.exit(1);
  }
}

// Ejecuta el script
main();
