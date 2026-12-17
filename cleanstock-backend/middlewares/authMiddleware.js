const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { effectiveBranchId } = require('../services/settingsService');

// Clave secreta de los tokens, si no está en el .env se genera una temporal
const JWT_SECRET = process.env.JWT_SECRET || (() => {
  console.warn('ADVERTENCIA: falta JWT_SECRET en el .env. Se usa un secreto temporal; las sesiones se cerrarán al reiniciar el servidor.');
  return crypto.randomBytes(48).toString('hex');
})();

// Revisa que la petición traiga un token válido y guarda los datos en req.user
const verifyToken = (req, res, next) => {
  const token = req.headers['authorization']?.split(' ')[1];

  // Si no mando un token, frena
  if (!token) {
    return res.status(403).json({ message: 'Se requiere un token de autenticación' });
  }

  // Verifica la firma y el vencimiento, si está bien, guarda el usuario y sigue
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Token inválido o expirado' });
  }
};

// Recibe la lista de roles permitidos y devuelve un middleware que deja pasar solo a esos roles
const requireRole = (roles) => {
  return (req, res, next) => {
    // Si no pasó antes por un verifyToken, no se sabe quien es
    if (!req.user) {
      return res.status(401).json({ message: 'Usuario no autenticado' });
    }

    // Si su rol no está en la lista, no tiene permiso
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'No tienes permisos para realizar esta acción' });
    }

    // Tiene un rol permitido: sigue al próximo paso
    next();
  };
};

// Controla que el usuario solo acceda a su propia sucursal (Admin a todas)
const requireBranchAccess = async (req, res, next) => {
  const { id } = req.params;
  const user = req.user;
  const ownBranch = await effectiveBranchId(user);

  // "my-branch" se reemplaza por el id real de la sucursal del usuario
  if (id === 'my-branch') {
    if (!ownBranch) {
      return res.status(403).json({ message: 'No tenés una sucursal asignada. Contactá al administrador.' });
    }
    req.params.id = ownBranch;
    return next();
  }

  // El admin pasa siempre
  if (user.role === 'Administrador') return next();

  // Sin sucursal asignada no puede ver ninguna
  if (!ownBranch) {
    return res.status(403).json({ message: 'No tenés una sucursal asignada. Contactá al administrador.' });
  }

  // Si no es su sucursal, lo frena
  if (id !== ownBranch) {
    return res.status(403).json({ message: 'No tenés acceso al stock de esta sucursal.' });
  }

  next();
};

// Devuelve true si el usuario puede usar la sucursal
const canAccessBranch = async (user, branchId) =>
  user.role === 'Administrador' || (await effectiveBranchId(user)) === String(branchId);

// Exporta los controles para usarlos en las rutas y los controllers
module.exports = {
  canAccessBranch,
  verifyToken,
  requireRole,
  requireBranchAccess,
  JWT_SECRET
};
