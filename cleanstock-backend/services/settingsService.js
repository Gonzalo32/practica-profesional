const Settings = require('../models/Settings');

// Guarda la configuración en memoria para no ir a la base en cada petición
let cache = null;

// Devuelve la configuración del negocio; si no existe, usa valores por defecto
const getSettings = async () => {
  // Solo la busca en la base la primera vez
  if (!cache) {
    const doc = await Settings.findById('general').lean();
    cache = doc || { _id: 'general', businessName: 'Mi Negocio', singleBranchMode: false, mainBranchId: null };
  }
  return cache;
};

// Guarda la configuración (la crea si no existe) y actualiza la memoria
const saveSettings = async (data) => {
  const doc = await Settings.findOneAndUpdate(
    { _id: 'general' },
    { $set: data },
    { returnDocument: 'after', upsert: true }
  ).lean();
  cache = doc;
  return doc;
};

// Devuelve la sucursal del usuario; si no tiene y el negocio es de un solo local, el local principal
const effectiveBranchId = async (user) => {
  // Si el usuario tiene sucursal, es esa
  if (user.branchId) return String(user.branchId);
  const settings = await getSettings();
  return settings.singleBranchMode && settings.mainBranchId ? String(settings.mainBranchId) : null;
};

// Borra la configuración de memoria (lo usan las pruebas)
const clearSettingsCache = () => { cache = null; };

// Exporta las funciones de configuración
module.exports = {
  getSettings,
  saveSettings,
  effectiveBranchId,
  clearSettingsCache
};
