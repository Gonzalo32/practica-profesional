const express = require('express');
const { createUser, getUsers, updateUser, deactivateUser, getAuditLogs } = require('../controllers/userController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de usuarios piden sesión y ser Administrador
router.use(verifyToken);
router.use(requireRole(['Administrador']));

// Crea un usuario
router.post('/', v.createUser, createUser);
// Lista los usuarios
router.get('/', getUsers);
// Registro de auditoría: quién hizo qué y cuándo
router.get('/logs', v.listQuery, getAuditLogs);
// Edita un usuario
router.put('/:id', v.updateUser, updateUser);
// Da de baja un usuario
router.delete('/:id', v.onlyId, deactivateUser);

module.exports = router;
