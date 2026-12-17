const express = require('express');
const { getStockAlerts, getExpirationAlerts, getAlertSummary, getKPIs, setBranchMinStock } = require('../controllers/alertController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de alertas piden haber iniciado sesión
router.use(verifyToken);

// Lista los productos con stock bajo o sin stock
router.get('/', getStockAlerts);

// Lista los lotes vencidos o que vencen pronto
router.get('/expirations', getExpirationAlerts);

// Devuelve el resumen de alertas y pedidos para aprobar
router.get('/summary', getAlertSummary);

// Indicadores del panel, solo para el Administrador
router.get('/kpis', requireRole(['Administrador']), getKPIs);

// Cambia el stock mínimo de un producto en una sucursal
router.put('/branch-min-stock', requireRole(['Administrador', 'Usuario Responsable']), v.branchMinStock, setBranchMinStock);

module.exports = router;
