const express = require('express');
const { createOrder, getOrders, approveOrder, updateOrder, prepareOrder, updateOrderStatus, deleteOrder, getOrderHistory } = require('../controllers/orderController');
const { verifyToken, requireRole } = require('../middlewares/authMiddleware');
const v = require('../validators');

const router = express.Router();

// Todas las rutas de pedidos piden haber iniciado sesión
router.use(verifyToken);

// Roles que pueden ver pedidos y cambiarles el estado
const ORDER_ROLES = ['Administrador', 'Solicitante', 'Despachante', 'Usuario Responsable'];
// Roles que pueden crear y editar pedidos (el Despachante no)
const CREATE_EDIT_ORDER_ROLES = ['Administrador', 'Solicitante', 'Usuario Responsable'];

// Crea un pedido y reserva el stock en la sucursal de origen
router.post('/', requireRole(CREATE_EDIT_ORDER_ROLES), v.createOrder, createOrder);

// Lista los pedidos
router.get('/', requireRole(ORDER_ROLES), v.listQuery, getOrders);

// Aprueba un pedido en Revisión (el rechazo va por el cambio de estado)
router.post('/:orderId/approve', requireRole(['Administrador', 'Usuario Responsable']), v.approveOrder, approveOrder);

// Prepara el pedido eligiendo los lotes y lo deja Despachado
router.post('/:orderId/prepare', requireRole(['Administrador', 'Despachante']), v.prepareOrder, prepareOrder);

// Edita un pedido mientras está en Revisión o Pendiente
router.put('/:orderId', requireRole(CREATE_EDIT_ORDER_ROLES), v.updateOrder, updateOrder);

// Cambia el estado; el controlador revisa si ese rol puede hacer ese cambio
router.put('/:orderId/status', requireRole(ORDER_ROLES), v.orderStatus, updateOrderStatus);

// Elimina el pedido de la base mientras está en Revisión o Pendiente (libera la reserva)
router.delete('/:orderId', requireRole(CREATE_EDIT_ORDER_ROLES), v.deleteOrder, deleteOrder);

// Historial de cambios del pedido (el Solicitante solo ve los suyos)
router.get('/:orderId/history', requireRole(ORDER_ROLES), getOrderHistory);

module.exports = router;
