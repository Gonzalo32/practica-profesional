const express = require('express');
const { getCounts, getCount, createCount, updateCountItems, closeCount, cancelCount } = require('../controllers/countController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de conteos piden sesión y ser Administrador o Usuario Responsable
router.use(verifyToken);
router.use(requireRole(['Administrador', 'Usuario Responsable']));

// Lista los conteos
router.get('/', getCounts);
// Abre un conteo nuevo
router.post('/', v.createCount, createCount);
// Devuelve un conteo con sus productos
router.get('/:id', v.onlyId, getCount);
// Guarda las cantidades contadas
router.put('/:id', v.updateCount, updateCountItems);
// Cierra el conteo y ajusta el stock a lo contado
router.post('/:id/close', v.onlyId, closeCount);
// Cancela el conteo sin tocar el stock
router.post('/:id/cancel', v.onlyId, cancelCount);

module.exports = router;
