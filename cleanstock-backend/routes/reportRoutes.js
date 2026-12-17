const express = require('express');
const { getDashboard } = require('../controllers/reportController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');

const router = express.Router();

// Todas las rutas de reportes piden haber iniciado sesión
router.use(verifyToken);

// Datos del panel del Administrador (stock por sucursal, pedidos y movimientos)
router.get('/dashboard', requireRole(['Administrador']), getDashboard);

module.exports = router;
