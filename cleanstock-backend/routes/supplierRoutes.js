const express = require('express');
const {
  getSuppliers, createSupplier, updateSupplier, deactivateSupplier,
  getPurchaseOrders, createPurchaseOrder, receivePurchaseOrder, cancelPurchaseOrder
} = require('../controllers/supplierController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de proveedores piden haber iniciado sesión
router.use(verifyToken);

// Roles que pueden gestionar proveedores y órdenes de compra
const MANAGERS = ['Administrador', 'Usuario Responsable'];

// Órdenes de compra: ver, crear, recibir y cancelar
router.get('/purchase-orders', requireRole([...MANAGERS, 'Proveedor']), getPurchaseOrders);
router.post('/purchase-orders', requireRole(MANAGERS), v.purchaseOrder, createPurchaseOrder);
router.post('/purchase-orders/:id/receive', requireRole(MANAGERS), v.receivePurchaseOrder, receivePurchaseOrder);
router.post('/purchase-orders/:id/cancel', requireRole(MANAGERS), v.onlyId, cancelPurchaseOrder);

// Proveedores: ver, crear, editar y dar de baja (la baja, solo el Administrador)
router.get('/', requireRole([...MANAGERS, 'Proveedor']), getSuppliers);
router.post('/', requireRole(MANAGERS), v.supplier, createSupplier);
router.put('/:id', requireRole(MANAGERS), v.supplierUpdate, updateSupplier);
router.delete('/:id', requireRole(['Administrador']), v.onlyId, deactivateSupplier);

module.exports = router;
