// Entregas cargadas y filtros de movimientos del Responsable
window.loadedDeliveries = [];
const respMovementFilters = { page: 1, type: 'INGRESO,INGRESO_EXTRAORDINARIO,EGRESO' };

// Carga el panel del Responsable
async function loadResponsablePanel() {
  await ensureBaseData();
  if (!isSingleBranch()) loadResponsableDeliveries();
  loadRecentStockTable();
}

// Carga los pedidos despachados que tiene que recibir su sucursal
async function loadResponsableDeliveries() {
  const tbody = document.getElementById('table-resp-deliveries-body');
  setTableLoading(tbody, 6, 2);
  try {
    const query = hasRole('Administrador') ? '' : `&toBranchId=${userBranchId() || 'none'}`;
    window.loadedDeliveries = hasRole('Administrador') || userBranchId()
      ? await apiFetch(`/orders?status=DESPACHADO${query}`)
      : [];
    if (!window.loadedDeliveries.length) {
      renderEmptyRow(tbody, 6, 'No hay pedidos en camino', 'Cuando un pedido hacia tu sucursal se despache, vas a poder confirmar la recepción acá.');
      return;
    }
    tbody.innerHTML = window.loadedDeliveries.map(order => `
      <tr>
        <td><span class="order-item-id">${escapeHtml(formatOrderCode(order))}</span></td>
        <td>${escapeHtml(order.FromBranch?.name || 'Central')}</td>
        <td><strong>${escapeHtml(order.ToBranch?.name || 'General')}</strong></td>
        <td><div class="order-item-details">${itemsSummaryHtml(order)}</div></td>
        <td class="cell-date">${formatDateTime(order.updatedAt)}</td>
        <td>
          <div class="btn-row">
            <button class="btn btn-success btn-sm" onclick="markOrderEntregado('${order.id}')">Confirmar recepción</button>
            <button class="btn btn-secondary btn-sm" onclick="openTimelineModal('${order.id}')">Detalle</button>
          </div>
        </td>
      </tr>`).join('');
  } catch (err) {
    renderErrorRow(tbody, 6, err.message);
  }
}

// Texto y color de cada tipo de movimiento
const MOVEMENT_LABELS = {
  INGRESO: ['Ingreso', 'status-entregado'],
  INGRESO_EXTRAORDINARIO: ['Ingreso extraordinario', 'status-warning'],
  EGRESO: ['Egreso', 'status-rechazado'],
  AJUSTE: ['Ajuste manual', 'status-preparacion'],
  TRANSFERENCIA_SALIDA: ['Transferencia (salida)', 'status-despachado'],
  TRANSFERENCIA_ENTRADA: ['Transferencia (entrada)', 'status-despachado'],
  CONTEO: ['Conteo físico', 'status-preparacion'],
  DISCREPANCIA: ['Discrepancia', 'status-rechazado']
};

// Etiqueta del tipo de movimiento
function movementBadge(m) {
  const [label, cls] = MOVEMENT_LABELS[m.type] || [m.type, 'status-preparacion'];
  const sub = m.subtype ? ` · ${capitalize(String(m.subtype).toLowerCase().replace(/_/g, ' '))}` : '';
  return `<span class="status-badge ${cls}">${escapeHtml(label + sub)}</span>`;
}

// Cantidad con signo: verde si suma, rojo si resta
function signedQty(q) {
  const cls = q > 0 ? 'qty-in' : q < 0 ? 'qty-out' : '';
  return `<span class="qty-signed ${cls}">${q > 0 ? '+' : ''}${q}</span>`;
}

// Carga los últimos movimientos de stock de la sucursal
async function loadRecentStockTable() {
  const tbody = document.getElementById('table-resp-recent-stock');
  setTableLoading(tbody, 7, 4);
  try {
    const params = new URLSearchParams({ page: respMovementFilters.page, limit: 15, type: respMovementFilters.type });
    if (!hasRole('Administrador') && userBranchId()) params.set('branchId', userBranchId());
    const data = await apiFetch(`/branches/movements?${params}`);

    if (!data.items.length) {
      renderEmptyRow(tbody, 7, 'Sin movimientos registrados', 'Los ingresos y egresos que cargues aparecerán acá.');
    } else {
      tbody.innerHTML = data.items.map(m => `
        <tr>
          <td class="cell-date">${formatDateTime(m.createdAt)}</td>
          <td><strong>${escapeHtml(m.branchName || '—')}</strong></td>
          <td><strong>${escapeHtml(m.productName || '—')}</strong></td>
          <td>${signedQty(m.quantity)}</td>
          <td>${m.lotNumber ? `<span class="badge">${escapeHtml(m.lotNumber)}</span>` : '—'}</td>
          <td>${m.expirationDate ? formatDateOnly(m.expirationDate) : '—'}</td>
          <td>
            ${movementBadge(m)}
            <div class="cell-detail">${escapeHtml([m.supplierName ? `Proveedor: ${m.supplierName}` : '', m.reason || ''].filter(Boolean).join(' — '))}</div>
            <small class="muted">${escapeHtml(getUserDisplayName(m.User))}</small>
          </td>
        </tr>`).join('');
    }
    renderPagination('resp-movements-pagination', data, 'movimientos', (page) => {
      respMovementFilters.page = page;
      loadRecentStockTable();
    });
  } catch (err) {
    renderErrorRow(tbody, 7, err.message);
  }
}

// Filtro por tipo de movimiento
document.getElementById('resp-movements-type')?.addEventListener('change', (e) => {
  respMovementFilters.type = e.target.value;
  respMovementFilters.page = 1;
  loadRecentStockTable();
});

// Después de cambiar el stock, recarga la pantalla que esté abierta
function afterStockChange() {
  if (state.currentTab === 'panel-responsable') loadRecentStockTable();
  if (state.currentTab === 'panel-stock-view') loadBranchStockPanel();
  if (state.currentTab === 'panel-movements') loadMovementsTraceability();
  if (state.currentTab === 'panel-provisions') loadProvisionEntries();
  if (state.currentTab === 'panel-expirations') loadExpirationsPanel();
  refreshNotifications();
}

// Ingreso de stock: la lista de productos a cargar y el modo (directo o provisión)
let draftStockEntryItems = [];
let stockEntryMode = 'direct';

// Abre el formulario de ingreso, directo o como provisión
async function openCreateStockEntryModal(mode = 'direct') {
  stockEntryMode = mode === 'provision' ? 'provision' : 'direct';
  document.getElementById('stock-modal-title').textContent = stockEntryMode === 'provision' ? 'Nueva Provisión' : 'Agregar Ingreso de Stock';
  document.getElementById('stock-modal-submit').textContent = stockEntryMode === 'provision' ? 'Cargar provisión (queda pendiente)' : 'Confirmar Ingreso de Stock';
  await ensureBaseData();
  const suppliers = await loadSuppliers().catch(() => []);
  const viewedBranch = state.currentTab === 'panel-stock-view' ? document.getElementById('stock-view-branch-select')?.value : null;
  fillSelect(document.getElementById('stock-modal-branch'), entryBranches(), { placeholder: 'Seleccionar sucursal destino...', placeholderDisabled: true, getLabel: branchLabel, value: viewedBranch || userBranchId() });
  fillSelect(document.getElementById('stock-modal-supplier'), suppliers, { placeholder: 'Sin proveedor' });
  fillSelect(document.getElementById('stock-modal-product-select'), state.products, { placeholder: 'Seleccioná insumo...' });
  draftStockEntryItems = [];
  entryBrandPicker()?.clear();
  updateLotFields(null);
  ['stock-modal-lot-number', 'stock-modal-expiration-date'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('stock-modal-product-qty').value = 1;
  renderStockModalItemsTable();
  openModal('modal-create-stock-entry');
}
// Botón de ingreso de stock
document.getElementById('btn-open-stock-entry-modal')?.addEventListener('click', () => openCreateStockEntryModal('direct'));

// Si el producto vence, el lote y la fecha son obligatorios
function updateLotFields(product) {
  const needsExp = !product || product.perishable !== false;
  const lotInput = document.getElementById('stock-modal-lot-number');
  const expInput = document.getElementById('stock-modal-expiration-date');
  if (lotInput) {
    lotInput.disabled = false;
    lotInput.placeholder = needsExp ? 'Ej: LOT-2026-99' : 'Ej: LOT-2026-99 (opcional)';
  }
  if (expInput) {
    expInput.disabled = !needsExp;
    if (!needsExp) expInput.value = '';
  }
  document.querySelectorAll('#modal-create-stock-entry .lot-req, #modal-create-stock-entry .exp-req').forEach(el => el.classList.toggle('hidden', !needsExp));
  document.querySelectorAll('#modal-create-stock-entry .lot-opt').forEach(el => el.classList.toggle('hidden', needsExp));
}

// Buscador de marca del ingreso
let stockEntryBrandPicker = null;
function entryBrandPicker() {
  const host = document.getElementById('stock-modal-brand-picker');
  if (!stockEntryBrandPicker && host) stockEntryBrandPicker = createBrandPicker(host, { placeholder: 'Buscar marca...' });
  return stockEntryBrandPicker;
}

// Al elegir producto, ajusta los campos de lote
document.getElementById('stock-modal-product-select')?.addEventListener('change', (e) => {
  const product = state.products.find(p => p.id === e.target.value);
  updateLotFields(product);
  entryBrandPicker()?.set(product?.brandId || null);
});

// Agrega un producto a la lista del ingreso
document.getElementById('btn-stock-modal-add-item')?.addEventListener('click', () => {
  const productId = document.getElementById('stock-modal-product-select').value;
  const quantity = parseInt(document.getElementById('stock-modal-product-qty').value, 10) || 0;
  const lotNumber = document.getElementById('stock-modal-lot-number').value.trim();
  const expirationDate = document.getElementById('stock-modal-expiration-date').value;

  if (!productId) return showToast('Seleccioná un insumo o producto.', 'error');
  if (quantity <= 0) return showToast('La cantidad debe ser mayor a 0.', 'error');
  const needsLot = state.products.find(p => p.id === productId)?.perishable !== false;
  if (needsLot && !lotNumber) return showToast('Este producto tiene vencimiento: ingresá el número de lote.', 'error');
  if (needsLot && !expirationDate) return showToast('Este producto tiene vencimiento: seleccioná la fecha.', 'error');
  if (expirationDate && expirationDate < new Date().toISOString().slice(0, 10)) {
    showToast('Atención: la fecha de vencimiento ya pasó. El lote quedará marcado como vencido.', 'info');
  }

  const brandId = entryBrandPicker()?.value || null;
  const brandName = entryBrandPicker()?.name || null;

  const existing = draftStockEntryItems.find(item =>
    item.productId === productId && item.lotNumber.toLowerCase() === lotNumber.toLowerCase() && item.expirationDate === expirationDate && item.brandId === brandId
  );
  if (existing) {
    existing.quantity += quantity;
    showToast(`Se sumaron ${quantity} unidades al mismo lote.`, 'info');
  } else {
    draftStockEntryItems.push({ productId, productName: getProductName(productId), quantity, lotNumber, expirationDate, brandId, brandName });
  }

  document.getElementById('stock-modal-product-select').value = '';
  document.getElementById('stock-modal-product-qty').value = 1;
  ['stock-modal-lot-number', 'stock-modal-expiration-date'].forEach(id => { document.getElementById(id).value = ''; });
  entryBrandPicker()?.clear();
  updateLotFields(null);
  renderStockModalItemsTable();
});

// Dibuja la lista del ingreso
function renderStockModalItemsTable() {
  renderDraftItems('table-stock-modal-items-body', 'stock-modal-items-count', draftStockEntryItems, 'removeStockModalItem',
    'Aún no agregaste insumos a la lista de ingreso.',
    item => `<td>${item.brandName ? escapeHtml(item.brandName) : '<span class="muted">—</span>'}</td><td>${item.lotNumber ? `<span class="badge">${escapeHtml(item.lotNumber)}</span>` : '<span class="muted">Sin lote</span>'}</td><td>${item.expirationDate ? formatDateOnly(item.expirationDate) : '<span class="muted">Sin vencimiento</span>'}</td>`);
}

// Saca un producto de la lista
window.removeStockModalItem = (index) => {
  draftStockEntryItems.splice(index, 1);
  renderStockModalItemsTable();
};

// Manda los productos de a uno; devuelve los que fallaron para dejarlos en la lista
async function submitDraftItems(items, send) {
  const failed = [];
  for (const item of [...items]) {
    try {
      await send(item);
      items.splice(items.indexOf(item), 1);
    } catch (err) {
      failed.push(`${item.productName}: ${err.message}`);
    }
  }
  return failed;
}

// Confirma el ingreso: como provisión manda todo junto; directo, producto por producto
document.getElementById('form-create-stock-entry-modal')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const branchId = document.getElementById('stock-modal-branch').value;
  const supplierId = document.getElementById('stock-modal-supplier').value || null;
  if (!branchId) return showToast('Seleccioná la sucursal destino.', 'error');
  if (!draftStockEntryItems.length) return showToast('Agregá al menos un insumo a la lista de ingreso.', 'error');

  const total = draftStockEntryItems.length;
  const isProvision = stockEntryMode === 'provision';

  if (isProvision) {
    try {
      await apiFetch('/inventory/provisions', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          supplierId,
          items: draftStockEntryItems.map(({ productId, quantity, lotNumber, expirationDate, brandId }) => ({ productId, quantity, lotNumber, expirationDate, brandId }))
        })
      });
      showToast(`Provisión cargada con ${total} producto${total === 1 ? '' : 's'}. Ingresa al stock cuando se apruebe.`, 'success', 6000);
      closeModal('modal-create-stock-entry');
      afterStockChange();
    } catch (err) {
      showToast(err.message, 'error', 8000);
    }
    return;
  }

  const failed = await submitDraftItems(draftStockEntryItems, item => apiFetch('/inventory/stock', {
    method: 'POST',
    body: JSON.stringify({ ...item, branchId, supplierId })
  }));

  if (failed.length) {
    renderStockModalItemsTable();
    showToast(`Se registraron ${total - failed.length} de ${total}. Revisá: ${failed.join(' | ')}`, 'error', 9000);
  } else {
    showToast('Ingreso de stock registrado exitosamente', 'success');
    closeModal('modal-create-stock-entry');
  }
  afterStockChange();
});

// Ingreso informal: la lista de productos
let draftInformalEntryItems = [];

// Abre el formulario de ingreso informal
async function openCreateInformalEntryModal() {
  await ensureBaseData();
  fillSelect(document.getElementById('informal-modal-branch'), entryBranches(), { placeholder: 'Seleccionar sucursal destino...', placeholderDisabled: true, getLabel: branchLabel, value: userBranchId() });
  fillSelect(document.getElementById('informal-modal-product-select'), state.products, { placeholder: 'Seleccioná un producto...' });
  draftInformalEntryItems = [];
  document.getElementById('informal-modal-description').value = '';
  document.getElementById('informal-modal-product-qty').value = 1;
  renderInformalModalItemsTable();
  openModal('modal-create-informal-entry');
}
// Botón de ingreso informal
document.getElementById('btn-open-informal-entry-modal')?.addEventListener('click', openCreateInformalEntryModal);

// Agrega un producto a la lista del ingreso informal
document.getElementById('btn-informal-modal-add-item')?.addEventListener('click', () => {
  const productId = document.getElementById('informal-modal-product-select').value;
  const quantity = parseInt(document.getElementById('informal-modal-product-qty').value, 10) || 0;
  if (!productId) return showToast('Seleccioná un producto.', 'error');
  if (quantity <= 0) return showToast('La cantidad debe ser mayor a 0.', 'error');

  const existing = draftInformalEntryItems.find(item => item.productId === productId);
  if (existing) existing.quantity += quantity;
  else draftInformalEntryItems.push({ productId, productName: getProductName(productId), quantity });

  document.getElementById('informal-modal-product-select').value = '';
  document.getElementById('informal-modal-product-qty').value = 1;
  renderInformalModalItemsTable();
});

// Dibuja la lista del ingreso informal
function renderInformalModalItemsTable() {
  renderDraftItems('table-informal-modal-items-body', 'informal-modal-items-count', draftInformalEntryItems, 'removeInformalModalItem', 'Aún no agregaste artículos a este ingreso extraordinario.');
}

// Saca un producto de la lista
window.removeInformalModalItem = (index) => {
  draftInformalEntryItems.splice(index, 1);
  renderInformalModalItemsTable();
};

// Confirma el ingreso informal
document.getElementById('form-create-informal-entry-modal')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const branchId = document.getElementById('informal-modal-branch').value;
  const entryType = document.getElementById('informal-modal-entry-type').value;
  const description = document.getElementById('informal-modal-description').value.trim();
  if (!branchId || !entryType || !description) return showToast('Completá la sucursal, el tipo de ingreso y la descripción.', 'error');
  if (!draftInformalEntryItems.length) return showToast('Agregá al menos un artículo.', 'error');

  const total = draftInformalEntryItems.length;
  const failed = await submitDraftItems(draftInformalEntryItems, item => apiFetch('/inventory/informal-entry', {
    method: 'POST',
    body: JSON.stringify({ productId: item.productId, quantity: item.quantity, branchId, entryType, description })
  }));

  if (failed.length) {
    renderInformalModalItemsTable();
    showToast(`Se registraron ${total - failed.length} de ${total}. Revisá: ${failed.join(' | ')}`, 'error', 9000);
  } else {
    showToast('Ingreso extraordinario registrado correctamente', 'success');
    closeModal('modal-create-informal-entry');
  }
  afterStockChange();
});

// Egreso de stock: la lista de productos
let draftExitItems = [];

// Abre el formulario de egreso (se puede abrir con datos cargados, por ejemplo desde Vencimientos)
async function openExitModal(prefill = {}) {
  await ensureBaseData();
  const branches = operableBranches();
  if (!branches.length) return showToast('No tenés una sucursal asignada para registrar egresos.', 'error');

  fillSelect(document.getElementById('exit-branch'), branches, { getLabel: branchLabel, value: prefill.branchId || userBranchId() });
  fillSelect(document.getElementById('exit-product-select'), state.products, { placeholder: 'Seleccioná un producto...' });
  document.getElementById('exit-type').value = prefill.exitType || 'VENTA';
  document.getElementById('exit-description').value = prefill.description || '';
  document.getElementById('exit-product-qty').value = 1;
  document.getElementById('exit-available').textContent = '';
  draftExitItems = [];
  if (prefill.productId) {
    draftExitItems.push({ productId: prefill.productId, productName: getProductName(prefill.productId), quantity: prefill.quantity || 1 });
  }
  renderExitItemsTable();
  openModal('modal-exit');
}
// Botón de egreso
document.getElementById('btn-open-exit-modal')?.addEventListener('click', () => openExitModal());

// Muestra cuánto hay disponible del producto en la sucursal
async function showExitAvailability() {
  const hint = document.getElementById('exit-available');
  const branchId = document.getElementById('exit-branch').value;
  const productId = document.getElementById('exit-product-select').value;
  hint.textContent = '';
  if (!branchId || !productId) return;
  try {
    const { stockItems } = await apiFetch(`/branches/${branchId}/stock`);
    const item = stockItems.find(s => String(s.productId) === String(productId));
    hint.textContent = item
      ? `Stock: ${item.quantity} u. — reservado: ${item.reservedQuantity} — disponible para egreso: ${item.availableQuantity}`
      : 'Este producto no tiene stock en la sucursal.';
  } catch (err) {
  }
}
// Actualiza el disponible al cambiar producto o sucursal
document.getElementById('exit-product-select')?.addEventListener('change', showExitAvailability);
document.getElementById('exit-branch')?.addEventListener('change', showExitAvailability);

// Agrega un producto a la lista del egreso
document.getElementById('btn-exit-add-item')?.addEventListener('click', () => {
  const productId = document.getElementById('exit-product-select').value;
  const quantity = parseInt(document.getElementById('exit-product-qty').value, 10) || 0;
  if (!productId) return showToast('Seleccioná un producto.', 'error');
  if (quantity <= 0) return showToast('La cantidad debe ser mayor a 0.', 'error');

  const existing = draftExitItems.find(item => item.productId === productId);
  if (existing) existing.quantity += quantity;
  else draftExitItems.push({ productId, productName: getProductName(productId), quantity });

  document.getElementById('exit-product-select').value = '';
  document.getElementById('exit-product-qty').value = 1;
  document.getElementById('exit-available').textContent = '';
  renderExitItemsTable();
});

// Dibuja la lista del egreso
function renderExitItemsTable() {
  renderDraftItems('table-exit-items-body', 'exit-items-count', draftExitItems, 'removeExitItem', 'Aún no agregaste artículos.');
}

// Saca un producto de la lista
window.removeExitItem = (index) => {
  draftExitItems.splice(index, 1);
  renderExitItemsTable();
};

// Confirma el egreso de los productos de la lista
document.getElementById('form-exit')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const branchId = document.getElementById('exit-branch').value;
  const exitType = document.getElementById('exit-type').value;
  const description = document.getElementById('exit-description').value.trim();
  if (exitType === 'OTRO' && !description) return showToast('Indicá el motivo del egreso.', 'error');
  if (!draftExitItems.length) return showToast('Agregá al menos un artículo.', 'error');

  const ok = await confirmDialog({
    title: 'Confirmar egreso',
    html: `<p>Se descontarán del stock de <strong>${escapeHtml(getBranchName(branchId))}</strong>:</p>
      <ul class="confirm-list">${draftExitItems.map(i => `<li>${escapeHtml(i.productName)}: <strong>${i.quantity}</strong> u.</li>`).join('')}</ul>`,
    confirmText: 'Registrar egreso',
    danger: true
  });
  if (!ok) return;

  const total = draftExitItems.length;
  const failed = await submitDraftItems(draftExitItems, item => apiFetch('/inventory/exit', {
    method: 'POST',
    body: JSON.stringify({ productId: item.productId, quantity: item.quantity, branchId, exitType, description })
  }));

  if (failed.length) {
    renderExitItemsTable();
    showToast(`Se registraron ${total - failed.length} de ${total}. Revisá: ${failed.join(' | ')}`, 'error', 9000);
  } else {
    showToast('Egreso registrado correctamente', 'success');
    closeModal('modal-exit');
  }
  afterStockChange();
});

['stock-modal-product-select', 'informal-modal-product-select', 'exit-product-select']
  .forEach(id => makeSelectSearchable(document.getElementById(id)));
