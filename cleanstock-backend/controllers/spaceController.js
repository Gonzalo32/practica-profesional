const { PhysicalSpace, ActivityLog } = require('../models');

// Crea un espacio físico controlando que no se repita el nombre
const createSpace = async (req, res) => {
  try {
    const { name, description, type } = req.body;

    // El nombre no se puede repetir
    const spaceExists = await PhysicalSpace.findOne({ name });
    if (spaceExists) {
      return res.status(400).json({ message: 'Ya existe un espacio físico con ese nombre' });
    }

    const space = await PhysicalSpace.create({ name, description, type });

    await ActivityLog.create({
      userId: req.user.id,
      action: 'CREATE_SPACE',
      details: `Administrador creó el espacio físico "${name}" (${type})`
    });

    res.status(201).json({ message: 'Espacio físico creado exitosamente', space });
  } catch (error) {
    res.status(500).json({ message: 'Error creando espacio físico', error: error.message });
  }
};

// Lista los espacios físicos ordenados por nombre
const getSpaces = async (req, res) => {
  try {
    const spaces = await PhysicalSpace.find().sort({ name: 1 }).lean();
    const formatted = spaces.map(s => ({
      ...s,
      id: s._id.toString()
    }));
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo espacios físicos', error: error.message });
  }
};

// Edita un espacio físico controlando que no se repita el nombre
const updateSpace = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, type } = req.body;

    const space = await PhysicalSpace.findById(id);
    if (!space) {
      return res.status(404).json({ message: 'Espacio físico no encontrado' });
    }

    if (type) {
      space.type = type;
    }

    // Si cambia el nombre, controla que no lo tenga otro espacio
    if (name) {
      const nameExists = await PhysicalSpace.findOne({ name });
      if (nameExists && nameExists._id.toString() !== id) {
        return res.status(400).json({ message: 'Ya existe otro espacio físico con ese nombre' });
      }
      space.name = name;
    }

    if (description !== undefined) {
      space.description = description;
    }

    await space.save();

    await ActivityLog.create({
      userId: req.user.id,
      action: 'UPDATE_SPACE',
      details: `Administrador actualizó el espacio físico "${space.name}"`
    });

    res.json({ message: 'Espacio físico actualizado exitosamente', space });
  } catch (error) {
    res.status(500).json({ message: 'Error actualizando espacio físico', error: error.message });
  }
};

// Elimina un espacio físico y lo registra en la auditoría
const deleteSpace = async (req, res) => {
  try {
    const { id } = req.params;

    const space = await PhysicalSpace.findById(id);
    if (!space) {
      return res.status(404).json({ message: 'Espacio físico no encontrado' });
    }

    const spaceName = space.name;
    await PhysicalSpace.findByIdAndDelete(id);

    await ActivityLog.create({
      userId: req.user.id,
      action: 'DELETE_SPACE',
      details: `Administrador eliminó el espacio físico "${spaceName}"`
    });

    res.json({ message: 'Espacio físico eliminado exitosamente' });
  } catch (error) {
    res.status(500).json({ message: 'Error eliminando espacio físico', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = {
  createSpace,
  getSpaces,
  updateSpace,
  deleteSpace
};
