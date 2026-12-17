const { validationResult } = require('express-validator');

// Se pone después de las reglas de validación: si alguna falló, frena la petición
const validate = (req, res, next) => {
  const errors = validationResult(req);
  // Si hay errores, devuelve el primero con el campo que falló (400)
  if (!errors.isEmpty()) {
    const first = errors.array()[0];
    return res.status(400).json({ message: first.msg, field: first.path, errors: errors.array() });
  }
  // Todo está bien: sigue al controlador
  next();
};

// Exporta validate para usarlo en validators
module.exports = { validate };
