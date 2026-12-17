const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const { JWT_SECRET } = require('../middlewares/authMiddleware');

// Inicia sesión: busca el usuario, compara la contraseña con bcrypt y devuelve un token de 8 horas
const login = async (req, res) => {
  try {
    const { username, password } = req.body;

    // Busca el usuario por nombre de usuario o por correo
    const user = await User.findOne({
      $or: [
        { username: username },
        { email: username }
      ]
    });

    // Si no existe o está dado de baja, no entra (401)
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Credenciales inválidas o usuario inactivo' });
    }

    // Compara la contraseña escrita con la guardada encriptada
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Credenciales inválidas' });
    }

    // Arma lo que va dentro del token, despues se lee en req.user
    const payload = {
      id: user._id.toString(),
      username: user.username,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email || '',
      role: user.role,
      branchId: user.physicalSpaceId ? user.physicalSpaceId.toString() : null,
      supplierId: user.supplierId ? user.supplierId.toString() : null
    };

    // Firma el token con la clave secreta para que no se pueda falsificar
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '8h' });

    // Registra el ingreso en la auditoría
    await ActivityLog.create({
      userId: user._id,
      action: 'LOGIN',
      details: 'El usuario inició sesión exitosamente'
    });

    // Devuelve el token y los datos del usuario
    res.json({ token, user: payload });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

// Devuelve los datos del usuario que inició sesión
const getMe = async (req, res) => {
  try {
    // Busca el usuario del token con su sucursal
    const user = await User.findById(req.user.id)
      .populate('physicalSpaceId', 'name type')
      .populate('supplierId', 'name');
    if (!user) return res.status(404).json({ message: 'Usuario no encontrado' });
    res.json({
      id: user._id.toString(),
      username: user.username,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email || '',
      role: user.role,
      phone: user.phone || '',
      document: user.document || '',
      cuil: user.cuil || '',
      branchId: user.physicalSpaceId ? (user.physicalSpaceId._id ? user.physicalSpaceId._id.toString() : user.physicalSpaceId) : null,
      supplierId: user.supplierId ? (user.supplierId._id ? user.supplierId._id.toString() : user.supplierId) : null,
      Supplier: user.supplierId && typeof user.supplierId === 'object' ? { id: user.supplierId._id.toString(), name: user.supplierId.name } : null,
      EspacioFisico: user.physicalSpaceId && typeof user.physicalSpaceId === 'object' ? {
        id: user.physicalSpaceId._id.toString(),
        name: user.physicalSpaceId.name,
        type: user.physicalSpaceId.type
      } : null
    });
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo perfil', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = {
  login,
  getMe
};
