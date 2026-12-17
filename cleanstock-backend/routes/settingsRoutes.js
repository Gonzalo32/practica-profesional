const express = require('express');
const { getBusinessSettings, updateBusinessSettings } = require('../controllers/settingsController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de configuración piden haber iniciado sesión
router.use(verifyToken);

// Devuelve la configuración del negocio
router.get('/', getBusinessSettings);
// Cambia la configuración del negocio, solo el Administrador
router.put('/', requireRole(['Administrador']), v.settings, updateBusinessSettings);

module.exports = router;
