// Devuelve el id como texto, venga como id suelto o como documento con populate
const toId = (value) => {
  if (!value) return null;
  if (typeof value === 'object' && value._id) return value._id.toString();
  return value.toString();
};

// Arma el código del pedido (PED-0004); si es un pedido viejo sin número, usa el comienzo del id
const formatOrderCode = (order) => {
  if (order.number) return `PED-${String(order.number).padStart(4, '0')}`;
  return `#${order._id.toString().substring(0, 8).toUpperCase()}`;
};

// Arma el código de la orden de compra (OC-0001)
const formatPurchaseOrderCode = (po) => `OC-${String(po.number).padStart(4, '0')}`;

// Escapa los caracteres especiales para que una búsqueda de texto no se rompa al usarla como expresión regular
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Lee la página y la cantidad por página de la consulta y calcula cuántos registros saltear
const parsePagination = (query, defaultLimit = 20, maxLimit = 5000) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  let limit = query.limit === undefined ? defaultLimit : parseInt(query.limit, 10);
  if (Number.isNaN(limit) || limit < 0) limit = defaultLimit;
  if (limit === 0 || limit > maxLimit) limit = maxLimit;
  return { page, limit, skip: (page - 1) * limit };
};

// Devuelve la fecha a las 00:00, para comparar solo por día
const startOfDay = (date = new Date()) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

// Devuelve el día de hoy a las 00:00 en UTC, para comparar contra los vencimientos
const todayAsUTCDate = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

// Calcula cuántos días faltan para un vencimiento (negativo si ya venció)
const daysUntil = (expirationDate) => {
  const exp = new Date(expirationDate);
  const expDay = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
  return Math.round((expDay - todayAsUTCDate().getTime()) / 86400000);
};

module.exports = {
  toId,
  formatOrderCode,
  formatPurchaseOrderCode,
  escapeRegex,
  parsePagination,
  startOfDay,
  todayAsUTCDate,
  daysUntil
};
