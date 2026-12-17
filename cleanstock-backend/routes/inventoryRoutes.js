const express = require('express');
const {
  createCategory, getCategories, updateCategory, deleteCategory,
  createProduct, getProducts, updateProduct,
  registerStockEntry, registerInformalEntry, registerExit, getLots
} = require('../controllers/inventoryController');
const { getBrands, createBrand, updateBrand, deleteBrand } = require('../controllers/brandController');
const { getProvisions, createProvision, approveProvision, updateProvision } = require('../controllers/provisionController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de inventario piden haber iniciado sesión
router.use(verifyToken);

// Roles que pueden modificar el inventario
const STOCK_ROLES = ['Administrador', 'Usuario Responsable'];

// Categorías: todos las ven, solo STOCK_ROLES las crean, editan o eliminan
router.get('/categories', getCategories);
router.post('/categories', requireRole(STOCK_ROLES), v.category, createCategory);
router.put('/categories/:id', requireRole(STOCK_ROLES), v.categoryUpdate, updateCategory);
router.delete('/categories/:id', requireRole(STOCK_ROLES), v.onlyId, deleteCategory);

// Marcas: todos las ven, solo STOCK_ROLES las crean, editan o eliminan
router.get('/brands', getBrands);
router.post('/brands', requireRole(STOCK_ROLES), v.brand, createBrand);
router.put('/brands/:id', requireRole(STOCK_ROLES), v.brandUpdate, updateBrand);
router.delete('/brands/:id', requireRole(STOCK_ROLES), v.onlyId, deleteBrand);

// Productos: todos los ven, solo STOCK_ROLES los crean o editan
router.get('/products', getProducts);
router.post('/products', requireRole(STOCK_ROLES), v.createProduct, createProduct);
router.put('/products/:id', requireRole(STOCK_ROLES), v.updateProduct, updateProduct);

// Registra un ingreso de stock con su lote
router.post('/stock', requireRole(STOCK_ROLES), v.stockEntry, registerStockEntry);

// Provisiones: no tocan el stock hasta que se aprueban
router.get('/provisions', requireRole([...STOCK_ROLES, 'Proveedor']), v.listQuery, getProvisions);
router.post('/provisions', requireRole(STOCK_ROLES), v.provisionCreate, createProvision);
router.put('/provisions/:id', requireRole(STOCK_ROLES), v.provisionUpdate, updateProvision);
router.post('/provisions/:id/approve', requireRole(STOCK_ROLES), v.onlyId, approveProvision);

// Registra un ingreso informal (donación, devolución, etc.)
router.post('/informal-entry', requireRole(STOCK_ROLES), v.informalEntry, registerInformalEntry);

// Registra un egreso de stock (rotura, uso interno, etc.)
router.post('/exit', requireRole(STOCK_ROLES), v.stockExit, registerExit);

// Lista los lotes; la usa la preparación de pedidos para elegir de dónde sacar
router.get('/lots', requireRole(['Administrador', 'Usuario Responsable', 'Despachante', 'Solicitante']), getLots);

module.exports = router;
