const express = require('express');
const {
  getBranches,
  createBranch,
  updateBranch,
  deleteBranch,
  getBranchStock,
  getAvailableProducts,
  adjustBranchStock,
  getStockMovements
} = require('../controllers/branchController');
const { verifyToken, requireRole, requireBranchAccess } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de sucursales piden haber iniciado sesión
router.use(verifyToken);

// Lista las sucursales
router.get('/', getBranches);

// Crear, editar y eliminar sucursales, solo el Administrador
router.post('/', requireRole(['Administrador']), v.branch, createBranch);
router.put('/:id', requireRole(['Administrador']), v.branchUpdate, updateBranch);
router.delete('/:id', requireRole(['Administrador']), v.onlyId, deleteBranch);

// Historial de movimientos de stock (el que no es Administrador ve solo su sucursal)
router.get('/movements', requireRole(['Administrador', 'Usuario Responsable', 'Despachante']), v.listQuery, getStockMovements);

// Stock de una sucursal: requireBranchAccess deja ver solo la propia (el Administrador ve todas)
router.get('/:id/stock', requireBranchAccess, getBranchStock);

// Productos con stock disponible en una sucursal, para armar un pedido
router.get('/:id/available', requireRole(['Administrador', 'Solicitante', 'Usuario Responsable', 'Despachante']), v.onlyId, getAvailableProducts);

// Ajuste manual de stock de un lote, solo en la propia sucursal
router.post('/:id/stock/adjust', requireRole(['Administrador', 'Usuario Responsable']), requireBranchAccess, v.stockAdjust, adjustBranchStock);

module.exports = router;
