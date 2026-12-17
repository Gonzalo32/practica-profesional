// Librerías y rutas de cada tema
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const orderRoutes = require('./routes/orderRoutes');
const branchRoutes = require('./routes/branchRoutes');
const alertRoutes = require('./routes/alertRoutes');
const spaceRoutes = require('./routes/spaceRoutes');
const supplierRoutes = require('./routes/supplierRoutes');
const countRoutes = require('./routes/countRoutes');
const reportRoutes = require('./routes/reportRoutes');
const settingsRoutes = require('./routes/settingsRoutes');

// Crea la aplicación de Express
const app = express();

// helmet agrega encabezados de seguridad y limita de dónde se pueden cargar scripts, estilos y fuentes
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"]
    }
  }
}));
// Permite peticiones desde otros orígenes
app.use(cors());
// Lee el cuerpo de las peticiones en JSON (hasta 1 MB)
app.use(express.json({ limit: '1mb' }));
// Sirve la pantalla (carpeta public)
app.use(express.static(path.join(__dirname, 'public')));

// Cada grupo de rutas con su dirección base
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/spaces', spaceRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/counts', countRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingsRoutes);

// Ruta de prueba para saber si el servidor responde
app.get('/api/ping', (req, res) => {
  res.json({ message: 'pong' });
});

// Si ninguna ruta coincidió, devuelve 404
app.use('/api', (req, res) => {
  res.status(404).json({ message: 'Ruta no encontrada' });
});

// Manejador de errores: lo que no se atrapó en otro lado termina acá
app.use((err, req, res, next) => {
  // El cuerpo no era un JSON válido
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'El cuerpo de la petición no es un JSON válido' });
  }
  // Un id con formato inválido
  if (err.name === 'CastError') {
    return res.status(400).json({ message: 'Identificador inválido' });
  }
  // Cualquier otro error: se muestra en la consola y se responde 500 sin dar detalles
  console.error(err);
  res.status(500).json({ message: 'Error interno del servidor' });
});

// Exporta la app (la usan server.js y las pruebas)
module.exports = app;
