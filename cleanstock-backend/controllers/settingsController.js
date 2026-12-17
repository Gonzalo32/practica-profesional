const { PhysicalSpace, ActivityLog } = require('../models');
const { getSettings, saveSettings } = require('../services/settingsService');
const { toId } = require('../utils/format');

// Arma la configuración del negocio para mandarla a la pantalla, con el local principal
const formatSettings = async (s) => {
  const mainBranch = s.mainBranchId ? await PhysicalSpace.findById(s.mainBranchId).lean() : null;
  return {
    businessName: s.businessName,
    singleBranchMode: !!s.singleBranchMode,
    mainBranchId: toId(s.mainBranchId),
    mainBranch: mainBranch ? { id: mainBranch._id.toString(), name: mainBranch.name, type: mainBranch.type } : null
  };
};

// Devuelve la configuración del negocio
const getBusinessSettings = async (req, res) => {
  try {
    res.json(await formatSettings(await getSettings()));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo la configuración', error: error.message });
  }
};

// Cambia el nombre del negocio y el modo de un solo local, con su local principal
const updateBusinessSettings = async (req, res) => {
  try {
    const { businessName, singleBranchMode } = req.body;
    let { mainBranchId } = req.body;
    const data = {};

    if (businessName !== undefined) data.businessName = businessName;

    // Si cambia el modo de trabajo
    if (singleBranchMode !== undefined) {
      data.singleBranchMode = singleBranchMode;
      if (singleBranchMode) {
        // Si eligió local principal, controla que exista
        if (mainBranchId) {
          const exists = await PhysicalSpace.exists({ _id: mainBranchId });
          if (!exists) return res.status(404).json({ message: 'El local seleccionado no existe' });
        } else {
          // Si no eligió: con locales cargados tiene que elegir uno; si no hay ninguno, lo crea
          const count = await PhysicalSpace.countDocuments();
          if (count > 0) {
            return res.status(400).json({ message: 'Seleccioná cuál de los locales cargados es el local principal.' });
          }
          const name = businessName || (await getSettings()).businessName || 'Local principal';
          const created = await PhysicalSpace.create({ name, type: 'sucursal' });
          mainBranchId = created._id;
        }
        data.mainBranchId = mainBranchId;
      }
    }

    // Guarda la configuración y lo registra en la auditoría
    const saved = await saveSettings(data);

    await ActivityLog.create({
      userId: req.user.id,
      action: 'UPDATE_SETTINGS',
      details: `Actualizó la configuración del negocio (modo: ${saved.singleBranchMode ? 'un solo local' : 'varias sucursales'})`
    });

    res.json(await formatSettings(saved));
  } catch (error) {
    res.status(500).json({ message: 'Error guardando la configuración', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = {
  getBusinessSettings,
  updateBusinessSettings
};
