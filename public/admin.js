const state = {
  fish: [],
  catalog: [],
  selectedFishIds: new Set(),
  orders: [],
  customers: [],
  settings: {},
  botStatus: { status: 'disconnected' }
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove('hidden');
    if (btn.dataset.tab === 'whatsapp') {
      loadBroadcastPreview();
      loadCustomers();
    }
  });
});

function updateStats() {
  document.getElementById('statPending').textContent = state.orders.filter((o) => o.status === 'pending').length;
  document.getElementById('statOrders').textContent = state.orders.length;
  const rev = state.orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const revEl = document.getElementById('statRevenue');
  if (revEl) revEl.textContent = `₹${Math.round(rev)}`;
  document.getElementById('statFish').textContent = state.fish.filter((f) => f.is_available).length;
  document.getElementById('statCustomers').textContent = state.customers.length;
}

// Orders
async function loadOrders() {
  const status = document.getElementById('orderFilter').value;
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  state.orders = await api(`/api/orders${query}`);
  renderOrders();
  updateStats();
}

function renderOrders() {
  const container = document.getElementById('ordersList');
  const searchVal = (document.getElementById('orderSearch')?.value || '').trim().toLowerCase();
  const visibleOrders = searchVal
    ? state.orders.filter((o) => {
        const hay = `${o.order_code} ${o.customer_name} ${o.customer_phone} ${o.delivery_address} ${(o.items || [])
          .map((i) => `${i.name_en} ${i.name_ml}`)
          .join(' ')}`.toLowerCase();
        return hay.includes(searchVal);
      })
    : state.orders;

  if (visibleOrders.length === 0) {
    container.innerHTML =
      '<p style="color:var(--muted); text-align:center; padding:24px;">No matching orders. Orders from WhatsApp Bot &amp; Web Storefront appear here.</p>';
    return;
  }

  const statuses = [
    ['pending', 'Pending'],
    ['confirmed', 'Confirmed'],
    ['cleaning', 'Cleaning'],
    ['out_for_delivery', 'Out for Delivery'],
    ['delivered', 'Delivered'],
    ['cancelled', 'Cancelled']
  ];

  container.innerHTML = visibleOrders
    .map((o) => {
      const itemsHtml = (o.items || [])
        .map(
          (i) =>
            `<li><b>${escapeHtml(i.name_en)}</b> (${escapeHtml(i.name_ml)}) — <b>${i.qty_kg} kg</b> [${escapeHtml(
              i.cut_type
            )}] = ₹${i.line_total}</li>`
        )
        .join('');

      const mapBtn = o.maps_url
        ? `<a href="${escapeHtml(o.maps_url)}" target="_blank" class="btn btn-primary btn-sm">📍 Open Google Maps</a>`
        : '';

      const sourceBadge =
        o.source === 'whatsapp_bot'
          ? '<span class="badge badge-connected">WhatsApp Bot</span>'
          : o.source === 'web_chat'
          ? '<span class="badge badge-cleaning">Site AI Chat</span>'
          : '<span class="badge badge-confirmed">Web Order</span>';

      const isPaid = o.payment_status === 'paid';
      const payBadge = isPaid
        ? '<span class="badge badge-delivered">💳 Paid</span>'
        : `<span class="badge badge-pending">${o.payment_method === 'cod' ? '💵 COD' : '⏳ Unpaid (UPI)'}</span>`;

      const payToggleBtn = `<button class="btn btn-sm ${
        isPaid ? 'btn-outline' : 'btn-success'
      }" onclick="togglePaymentStatus(${o.id}, '${isPaid ? 'unpaid' : 'paid'}')">${
        isPaid ? 'Mark Unpaid' : '✅ Mark Paid'
      }</button>`;

      const cleanDigits = String(o.customer_phone || '').replace(/\D/g, '').replace(/^0+/, '');
      const isLidOnly =
        (o.customer_jid &&
          o.customer_jid.endsWith('@lid') &&
          cleanDigits === o.customer_jid.split('@')[0]) ||
        cleanDigits.length >= 14;
      const callableDigits = !isLidOnly && cleanDigits.length >= 8 ? cleanDigits : '';
      const waDigits = callableDigits.length === 10 ? `91${callableDigits}` : callableDigits;

      const callBtn = callableDigits
        ? `<a href="tel:${escapeHtml(
            callableDigits.length === 10 ? callableDigits : `+${callableDigits}`
          )}" class="btn btn-outline btn-sm">📞 Call</a>`
        : '';

      const waChatBtn = waDigits
        ? `<a href="https://wa.me/${escapeHtml(waDigits)}" target="_blank" class="btn btn-success btn-sm">💬 WhatsApp</a>`
        : '';

      const botMsgBtn =
        o.customer_jid || callableDigits
          ? `<button type="button" class="btn btn-primary btn-sm" onclick="openOrderMsgModal(${o.id}, '${escapeHtml(
              o.order_code
            )}', '${escapeHtml(o.customer_name || 'Customer')}', '${escapeHtml(
              o.customer_phone || ''
            )}')">🤖 Bot Message</button>`
          : '';

      const delOrderBtn = `<button type="button" class="btn btn-outline btn-sm" style="color:var(--danger); border-color:#fecaca;" onclick="removeOrder(${o.id}, '${escapeHtml(
        o.order_code
      )}')">🗑️ Delete</button>`;

      const statusButtons = statuses
        .map(
          ([val, label]) =>
            `<button class="btn btn-sm ${
              o.status === val ? 'btn-primary' : 'btn-outline'
            }" onclick="changeOrderStatus(${o.id}, '${val}')">${label}</button>`
        )
        .join('');

      return `
        <div class="order-card status-${escapeHtml(o.status)}">
          <div class="order-top">
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <strong>${escapeHtml(o.order_code)}</strong>
              ${sourceBadge}
              <span class="badge badge-${escapeHtml(o.status)}">${escapeHtml(o.status.replace(/_/g, ' '))}</span>
              ${payBadge}
            </div>
            <div style="font-size:1.15rem; font-weight:800; color:var(--primary-dark);">₹${o.total_amount}</div>
          </div>

          <div style="font-size:0.88rem; color:var(--muted); display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
            <span>👤 <b>${escapeHtml(o.customer_name || 'Customer')}</b> • ${
              isLidOnly
                ? '<span class="badge" style="background:#f1f5f9; color:#475569;">🔒 WhatsApp Privacy ID</span>'
                : `📞 <b>${escapeHtml(o.customer_phone || 'N/A')}</b>`
            } • 🕒 ${escapeHtml(o.created_at || '')}</span>
            ${callBtn}
            ${waChatBtn}
            ${botMsgBtn}
            ${delOrderBtn}
          </div>

          <ul class="order-items">${itemsHtml}</ul>

          <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin:8px 0;">
            <span>🏠 ${escapeHtml(o.delivery_address || 'No text address')}</span>
            ${mapBtn}
            ${payToggleBtn}
          </div>
          ${o.notes ? `<div style="font-size:0.84rem; color:var(--muted);">📝 ${escapeHtml(o.notes)}</div>` : ''}

          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:10px;">
            ${statusButtons}
          </div>
        </div>
      `;
    })
    .join('');
}

window.changeOrderStatus = async function (orderId, status) {
  const notify_whatsapp = document.getElementById('autoNotifyWa').checked;
  try {
    const res = await api(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, notify_whatsapp })
    });
    showToast(
      res.whatsappNotified
        ? `Order updated to ${status} & WhatsApp sent!`
        : `Order updated to ${status}`
    );
    await loadOrders();
  } catch (err) {
    showToast(err.message);
  }
};

window.togglePaymentStatus = async function (orderId, payment_status) {
  try {
    await api(`/api/orders/${orderId}/payment`, {
      method: 'PATCH',
      body: JSON.stringify({ payment_status })
    });
    showToast(`Payment marked as ${payment_status}`);
    await loadOrders();
  } catch (err) {
    showToast(err.message);
  }
};

window.removeOrder = async function (orderId, orderCode) {
  if (!confirm(`Delete order ${orderCode}? This cannot be undone.`)) return;
  try {
    await api(`/api/orders/${orderId}`, { method: 'DELETE' });
    showToast(`Deleted order ${orderCode}`);
    await loadOrders();
  } catch (err) {
    showToast(err.message);
  }
};

document.getElementById('orderSearch')?.addEventListener('input', renderOrders);
document.getElementById('cardStatPending')?.addEventListener('click', () => {
  document.querySelector('.tab-btn[data-tab="orders"]').click();
  document.getElementById('orderFilter').value = 'pending';
  loadOrders();
});

window.openOrderMsgModal = function (orderId, orderCode, customerName, customerPhone) {
  document.getElementById('orderMsgOrderId').value = orderId;
  document.getElementById('orderMsgTitle').textContent = `💬 Message ${customerName}`;
  document.getElementById('orderMsgMeta').textContent = `Order ${orderCode} • ${customerPhone || 'WhatsApp Chat'}`;
  document.getElementById('orderMsgText').value = '';
  document.getElementById('orderMsgModal').classList.remove('hidden');
  document.getElementById('orderMsgText').focus();
};

document.getElementById('closeOrderMsgBtn').addEventListener('click', () => {
  document.getElementById('orderMsgModal').classList.add('hidden');
});
document.getElementById('cancelOrderMsgBtn').addEventListener('click', () => {
  document.getElementById('orderMsgModal').classList.add('hidden');
});
document.querySelectorAll('.quick-msg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('orderMsgText').value = btn.dataset.msg;
  });
});
document.getElementById('orderMsgForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const orderId = document.getElementById('orderMsgOrderId').value;
  const message = document.getElementById('orderMsgText').value.trim();
  if (!message) return;
  try {
    await api(`/api/orders/${orderId}/message`, {
      method: 'POST',
      body: JSON.stringify({ message })
    });
    document.getElementById('orderMsgModal').classList.add('hidden');
    showToast('WhatsApp message sent to customer!');
  } catch (err) {
    showToast(err.message);
  }
});

// Fish Management & Master Catalog Picker
async function loadFish() {
  state.fish = await api('/api/fish');
  renderFishTable();
  updateStats();
}

async function loadCatalog() {
  state.catalog = await api('/api/catalog');
  renderCatalogGrid();
}

function renderCatalogGrid() {
  const grid = document.getElementById('catalogGrid');
  if (!grid) return;
  const q = (document.getElementById('catalogSearch')?.value || '').trim().toLowerCase();
  const list = state.catalog.filter((c) => {
    if (!q) return true;
    return `${c.name_en} ${c.name_ml} ${c.name_manglish} ${c.aliases}`.toLowerCase().includes(q);
  });

  grid.innerHTML = list
    .map(
      (c) => `
      <div style="background:#fff; border:1px solid var(--border); border-radius:12px; overflow:hidden; display:flex; flex-direction:column;">
        <img src="${escapeHtml(c.image_url)}" alt="${escapeHtml(c.name_en)}" style="width:100%; height:118px; object-fit:cover; background:#061826;" />
        <div style="padding:10px; display:flex; flex-direction:column; gap:6px; flex:1;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
            <div>
              <div style="font-weight:700; font-size:0.94rem;">${escapeHtml(c.name_en)}</div>
              <div style="font-size:0.8rem; color:var(--muted);">${escapeHtml(c.name_ml)} • ${escapeHtml(c.name_manglish)}</div>
            </div>
            ${c.added ? '<span class="badge badge-delivered">Added ✓</span>' : ''}
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:auto;">
            <div>
              <label style="font-size:0.72rem;">Rate ₹/kg</label>
              <input type="number" id="cat-price-${escapeHtml(c.key)}" value="${c.suggested_price}" />
            </div>
            <div>
              <label style="font-size:0.72rem;">Stock (kg)</label>
              <input type="number" step="0.5" id="cat-stock-${escapeHtml(c.key)}" value="20" />
            </div>
          </div>
          <button type="button" class="btn btn-sm ${c.added ? 'btn-outline' : 'btn-primary'}" ${
        c.added ? 'disabled' : ''
      } onclick="addFromCatalog('${escapeHtml(c.key)}')" style="justify-content:center; margin-top:4px;">
            ${c.added ? 'Already in Stall' : '+ Add to Today’s Stall'}
          </button>
        </div>
      </div>
    `
    )
    .join('');
}

window.addFromCatalog = async function (key) {
  const item = state.catalog.find((c) => c.key === key);
  if (!item) return;
  const price_per_kg = Number(document.getElementById(`cat-price-${key}`).value || item.suggested_price);
  const stock_kg = Number(document.getElementById(`cat-stock-${key}`).value || 20);
  try {
    await api('/api/fish', {
      method: 'POST',
      body: JSON.stringify({
        catalog_key: item.key,
        name_en: item.name_en,
        name_ml: item.name_ml,
        name_manglish: item.name_manglish,
        aliases: item.aliases,
        category: item.category,
        tag: item.tag,
        image_url: item.image_url,
        price_per_kg,
        cleaning_fee_per_kg: item.suggested_clean_fee,
        stock_kg,
        cleaning_available: 1,
        is_available: 1
      })
    });
    showToast(`${item.name_en} (${item.name_ml}) added!`);
    await Promise.all([loadFish(), loadCatalog(), loadBroadcastPreview()]);
  } catch (err) {
    showToast(err.message);
  }
};

function renderFishTable() {
  const tbody = document.getElementById('fishTableBody');
  tbody.innerHTML = state.fish
    .map(
      (f) => `
      <tr>
        <td><b>#${escapeHtml(f.code)}</b></td>
        <td>
          ${
            f.image_url
              ? `<img src="${escapeHtml(f.image_url)}" alt="${escapeHtml(
                  f.name_en
                )}" style="width:54px; height:38px; object-fit:cover; border-radius:8px; border:1px solid var(--border); background:#061826;" />`
              : '<span style="font-size:1.3rem;">🐟</span>'
          }
        </td>
        <td>
          <div><b>${escapeHtml(f.name_en)}</b></div>
          <div style="font-size:0.82rem; color:var(--muted);">${escapeHtml(f.name_ml)} • ${escapeHtml(
        f.name_manglish
      )}</div>
        </td>
        <td>
          <input type="number" id="price-${f.id}" value="${f.price_per_kg}" style="width:90px;" />
        </td>
        <td>
          <input type="number" id="clean-${f.id}" value="${f.cleaning_fee_per_kg}" style="width:80px;" />
        </td>
        <td>
          <input type="number" step="0.5" id="stock-${f.id}" value="${f.stock_kg}" style="width:80px;" />
        </td>
        <td>
          <button class="btn btn-sm ${f.is_available ? 'btn-success' : 'btn-outline'}" onclick="toggleFishAvail(${
        f.id
      }, ${f.is_available ? 0 : 1})">
            ${f.is_available ? '✅ In Stock' : '❌ Sold Out'}
          </button>
        </td>
        <td>
          <div style="display:flex; gap:6px;">
            <button class="btn btn-primary btn-sm" onclick="saveFishRow(${f.id})">Save</button>
            <button class="btn btn-danger btn-sm" onclick="removeFish(${f.id})">🗑️</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

window.saveFishRow = async function (id) {
  const price_per_kg = Number(document.getElementById(`price-${id}`).value);
  const cleaning_fee_per_kg = Number(document.getElementById(`clean-${id}`).value);
  const stock_kg = Number(document.getElementById(`stock-${id}`).value);
  try {
    await api(`/api/fish/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ price_per_kg, cleaning_fee_per_kg, stock_kg })
    });
    showToast('Rate & stock updated!');
    await loadFish();
    await loadBroadcastPreview();
  } catch (err) {
    showToast(err.message);
  }
};

window.toggleFishAvail = async function (id, nextVal) {
  try {
    await api(`/api/fish/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ is_available: nextVal })
    });
    showToast(nextVal ? 'Marked Available' : 'Marked Sold Out');
    await loadFish();
    await loadBroadcastPreview();
  } catch (err) {
    showToast(err.message);
  }
};

window.removeFish = async function (id) {
  if (!confirm('Delete this fish item?')) return;
  try {
    await api(`/api/fish/${id}`, { method: 'DELETE' });
    showToast('Fish removed');
    await loadFish();
  } catch (err) {
    showToast(err.message);
  }
};

document.getElementById('syncAllCatalogBtn').addEventListener('click', async () => {
  try {
    const res = await api('/api/catalog/sync-all', { method: 'POST' });
    showToast(res.addedCount > 0 ? `Added ${res.addedCount} missing fish varieties!` : 'All 26 catalog fish are already in your stall!');
    await Promise.all([loadFish(), loadCatalog(), loadBroadcastPreview()]);
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('toggleCatalogBtn').addEventListener('click', () => {
  const box = document.getElementById('catalogPickerBox');
  box.classList.toggle('hidden');
  if (!box.classList.contains('hidden')) loadCatalog();
});
document.getElementById('closeCatalogBtn').addEventListener('click', () => {
  document.getElementById('catalogPickerBox').classList.add('hidden');
});
document.getElementById('catalogSearch').addEventListener('input', renderCatalogGrid);

document.getElementById('toggleAddFishBtn').addEventListener('click', () => {
  document.getElementById('addFishForm').classList.toggle('hidden');
});
document.getElementById('cancelAddFishBtn').addEventListener('click', () => {
  document.getElementById('addFishForm').classList.add('hidden');
});

document.getElementById('fPhotoFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const statusEl = document.getElementById('fPhotoStatus');
  statusEl.textContent = 'Uploading photo...';
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const uploaded = await api('/api/upload', {
        method: 'POST',
        body: JSON.stringify({ dataUrl: reader.result })
      });
      document.getElementById('fImageUrl').value = uploaded.image_url;
      statusEl.innerHTML = `✅ Photo uploaded! <img src="${uploaded.image_url}" style="width:40px;height:28px;object-fit:cover;vertical-align:middle;border-radius:4px;"/>`;
    } catch (err) {
      statusEl.textContent = `Upload failed: ${err.message}`;
    }
  };
  reader.readAsDataURL(file);
});

document.getElementById('addFishForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/fish', {
      method: 'POST',
      body: JSON.stringify({
        code: document.getElementById('fCode').value.trim(),
        name_en: document.getElementById('fEn').value.trim(),
        name_ml: document.getElementById('fMl').value.trim(),
        name_manglish: document.getElementById('fManglish').value.trim(),
        price_per_kg: Number(document.getElementById('fPrice').value),
        cleaning_fee_per_kg: Number(document.getElementById('fCleanFee').value || 0),
        stock_kg: Number(document.getElementById('fStock').value || 15),
        category: document.getElementById('fCategory').value,
        image_url: document.getElementById('fImageUrl').value.trim(),
        aliases: document.getElementById('fAliases').value.trim(),
        cleaning_available: 1,
        is_available: 1
      })
    });
    e.target.reset();
    document.getElementById('fImageUrl').value = '';
    document.getElementById('fPhotoStatus').textContent = '';
    e.target.classList.add('hidden');
    showToast('New custom fish added!');
    await Promise.all([loadFish(), loadCatalog()]);
  } catch (err) {
    showToast(err.message);
  }
});

// WhatsApp Bot & Broadcast
async function loadBotStatus() {
  const status = await api('/api/bot/status');
  state.botStatus = status;

  const badge = document.getElementById('botStatusBadge');
  const topBadge = document.getElementById('topBotBadge');
  const qrBox = document.getElementById('qrBox');
  const startBtn = document.getElementById('startBotBtn');
  const logoutBtn = document.getElementById('logoutBotBtn');
  const errEl = document.getElementById('botErrorText');

  errEl.textContent = status.lastError || '';

  if (status.status === 'connected') {
    badge.className = 'badge badge-connected';
    badge.textContent = `Connected (${status.phone || 'WhatsApp'})`;
    topBadge.className = 'badge badge-connected';
    topBadge.textContent = `Bot: Connected (${status.phone || 'Online'})`;
    qrBox.innerHTML = `<div style="font-size:2.4rem;">✅</div><p><b>WhatsApp Bot Active!</b><br/>Number: ${escapeHtml(
      status.phone
    )}<br/><span style="font-size:0.84rem;color:var(--muted);">Customers can message "menu", order fish, and send Location 📍 pins now.</span></p>`;
    startBtn.classList.add('hidden');
    logoutBtn.classList.remove('hidden');
  } else if (status.status === 'qr' && status.qrDataUrl) {
    badge.className = 'badge badge-qr';
    badge.textContent = 'Scan QR Code';
    topBadge.className = 'badge badge-qr';
    topBadge.textContent = 'Bot: Scan QR';
    qrBox.innerHTML = `<img src="${status.qrDataUrl}" alt="WhatsApp QR Code" /><p style="font-size:0.84rem; color:var(--muted); margin-bottom:0;">Open WhatsApp on your phone → Linked Devices → Scan this QR</p>`;
    startBtn.classList.add('hidden');
    logoutBtn.classList.remove('hidden');
  } else if (status.status === 'connecting') {
    badge.className = 'badge badge-qr';
    badge.textContent = 'Connecting...';
    topBadge.className = 'badge badge-qr';
    topBadge.textContent = 'Bot: Connecting...';
    qrBox.innerHTML = '<p>Connecting to WhatsApp... QR code will appear shortly.</p>';
    startBtn.classList.add('hidden');
    logoutBtn.classList.remove('hidden');
  } else {
    badge.className = 'badge badge-disconnected';
    badge.textContent = 'Disconnected';
    topBadge.className = 'badge badge-disconnected';
    topBadge.textContent = 'Bot: Disconnected';
    qrBox.innerHTML = '<p style="color:var(--muted);">Click <b>Connect WhatsApp Bot</b> to generate QR code.</p>';
    startBtn.classList.remove('hidden');
    logoutBtn.classList.add('hidden');
  }
}

document.getElementById('startBotBtn').addEventListener('click', async () => {
  try {
    await api('/api/bot/start', { method: 'POST' });
    await loadBotStatus();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('logoutBotBtn').addEventListener('click', async () => {
  try {
    await api('/api/bot/logout', { method: 'POST' });
    showToast('WhatsApp Bot disconnected');
    await loadBotStatus();
  } catch (err) {
    showToast(err.message);
  }
});

function renderBroadcastFishPicker() {
  const container = document.getElementById('broadcastFishPicker');
  if (!container) return;
  const available = state.fish.filter((f) => f.is_available);

  if (state.selectedFishIds.size === 0 && available.length > 0) {
    let saved = [];
    try {
      saved = JSON.parse(state.settings.featured_fish_ids || '[]');
    } catch {}
    if (Array.isArray(saved) && saved.length > 0) {
      saved.forEach((id) => state.selectedFishIds.add(Number(id)));
    } else {
      available.slice(0, 5).forEach((f) => state.selectedFishIds.add(f.id));
    }
  }

  container.innerHTML = available
    .map((f) => {
      const checked = state.selectedFishIds.has(f.id);
      return `
      <label style="display:flex; align-items:center; gap:8px; padding:7px 9px; border-radius:9px; border:1px solid ${
        checked ? 'var(--primary)' : 'var(--border)'
      }; background:${checked ? 'var(--primary-soft)' : '#fff'}; margin:0; cursor:pointer;">
        <input type="checkbox" style="width:auto;" ${checked ? 'checked' : ''} onchange="toggleBroadcastFish(${
        f.id
      }, this.checked)" />
        ${
          f.image_url
            ? `<img src="${escapeHtml(f.image_url)}" style="width:34px; height:26px; object-fit:cover; border-radius:5px;" alt="" />`
            : ''
        }
        <div style="min-width:0; flex:1;">
          <div style="font-size:0.8rem; font-weight:700; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">#${escapeHtml(
            f.code
          )} ${escapeHtml(f.name_en)}</div>
          <div style="font-size:0.72rem; color:var(--muted);">₹${f.price_per_kg}/kg</div>
        </div>
      </label>
    `;
    })
    .join('');

  updateSelectedFishCount();
}

function updateSelectedFishCount() {
  const count = state.selectedFishIds.size;
  const countEl = document.getElementById('selectedFishCount');
  const btnEl = document.getElementById('sendSelectedCardsBtn');
  if (countEl) countEl.textContent = count;
  if (btnEl) btnEl.textContent = `📸 Send Individual Fish Cards (${count})`;
}

window.toggleBroadcastFish = function (fishId, checked) {
  if (checked) state.selectedFishIds.add(fishId);
  else state.selectedFishIds.delete(fishId);
  renderBroadcastFishPicker();
};

document.getElementById('pickTop5Btn').addEventListener('click', () => {
  state.selectedFishIds.clear();
  state.fish
    .filter((f) => f.is_available)
    .slice(0, 5)
    .forEach((f) => state.selectedFishIds.add(f.id));
  renderBroadcastFishPicker();
});

document.getElementById('pickAllFishBtn').addEventListener('click', () => {
  state.fish.filter((f) => f.is_available).forEach((f) => state.selectedFishIds.add(f.id));
  renderBroadcastFishPicker();
});

document.getElementById('clearPickFishBtn').addEventListener('click', () => {
  state.selectedFishIds.clear();
  renderBroadcastFishPicker();
});

document.getElementById('saveFeaturedBtn').addEventListener('click', async () => {
  const fishIds = [...state.selectedFishIds];
  try {
    await api('/api/broadcast/featured', {
      method: 'PUT',
      body: JSON.stringify({ fishIds })
    });
    showToast(`Saved ${fishIds.length} fish for WhatsApp "menu" replies!`);
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('sendSelectedCardsBtn').addEventListener('click', async () => {
  const fishIds = [...state.selectedFishIds];
  if (fishIds.length === 0) {
    showToast('Please tick at least 1 fish to send!');
    return;
  }
  const lang = document.getElementById('broadcastLang').value;
  if (
    !confirm(
      `Send ${fishIds.length} individual fish photo card(s) to all active saved customers on WhatsApp?`
    )
  )
    return;

  const btn = document.getElementById('sendSelectedCardsBtn');
  const box = document.getElementById('broadcastResultBox');
  btn.disabled = true;
  btn.textContent = '⏳ Sending Cards...';
  box.classList.remove('hidden');
  box.textContent = `Sending ${fishIds.length} individual fish photo cards per customer... please wait.`;

  try {
    const res = await api('/api/broadcast/send-cards', {
      method: 'POST',
      body: JSON.stringify({ fishIds, lang, saveAsMenuDefault: true })
    });
    const sentText = `✅ Sent ${res.cardCount} individual fish card(s) to ${res.sent.length} customer(s): ${
      res.sent.map((j) => j.split('@')[0]).join(', ') || 'None'
    }`;
    const failText =
      res.failed && res.failed.length > 0
        ? `<br/>❌ Failed (${res.failed.length}): ${res.failed
            .map((f) => `${escapeHtml(f.target)} — ${escapeHtml(f.error)}`)
            .join('; ')}`
        : '';
    box.innerHTML = `${escapeHtml(sentText)}${failText}`;
    showToast(`Sent individual cards to ${res.sent.length} customer(s)!`);
  } catch (err) {
    box.textContent = `❌ Error: ${err.message}`;
    showToast(err.message);
  } finally {
    btn.disabled = false;
    updateSelectedFishCount();
  }
});

async function loadBroadcastPreview() {
  const lang = document.getElementById('broadcastLang').value;
  const includeLink = document.getElementById('includeOrderLink').checked ? '1' : '0';
  const data = await api(`/api/broadcast/preview?lang=${encodeURIComponent(lang)}&includeLink=${includeLink}`);
  document.getElementById('broadcastPreview').textContent = data.message;
  renderBroadcastFishPicker();
  const imgEl = document.getElementById('rateCardPreviewImg');
  if (imgEl) {
    imgEl.src = `/api/broadcast/rate-card.png?t=${Date.now()}`;
  }
}

document.getElementById('broadcastLang').addEventListener('change', loadBroadcastPreview);
document.getElementById('includeOrderLink').addEventListener('change', loadBroadcastPreview);

document.getElementById('copyBroadcastBtn').addEventListener('click', async () => {
  const text = document.getElementById('broadcastPreview').textContent;
  await navigator.clipboard.writeText(text);
  showToast('Price list copied! Paste in WhatsApp Broadcast / Status.');
});

document.getElementById('sendBroadcastBotBtn').addEventListener('click', async () => {
  const message = document.getElementById('broadcastPreview').textContent;
  if (!confirm('Send this price list to all active saved customers via the connected WhatsApp bot?')) return;
  const btn = document.getElementById('sendBroadcastBotBtn');
  const box = document.getElementById('broadcastResultBox');
  btn.disabled = true;
  btn.textContent = '⏳ Sending...';
  box.classList.remove('hidden');
  box.textContent = 'Sending WhatsApp messages... please wait a few seconds.';
  try {
    const includeImage = document.getElementById('includeRateCardImg')?.checked ?? true;
    const res = await api('/api/broadcast/send', {
      method: 'POST',
      body: JSON.stringify({ message, includeImage })
    });
    const sentText = `✅ Sent to ${res.sent.length} customer(s): ${res.sent.map((j) => j.split('@')[0]).join(', ') || 'None'}`;
    const failText =
      res.failed && res.failed.length > 0
        ? `<br/>❌ Failed (${res.failed.length}): ${res.failed
            .map((f) => `${escapeHtml(f.target)} — ${escapeHtml(f.error)}`)
            .join('; ')}`
        : '';
    box.innerHTML = `${escapeHtml(sentText)}${failText}`;
    showToast(`Broadcast complete: ${res.sent.length} sent, ${res.failed.length} failed`);
  } catch (err) {
    box.textContent = `❌ Error: ${err.message}`;
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 Send to Saved Bot Customers';
  }
});

async function loadCustomers() {
  state.customers = await api('/api/customers');
  document.getElementById('customerCountTitle').textContent = state.customers.length;
  const tbody = document.getElementById('customersTableBody');
  tbody.innerHTML =
    state.customers
      .map(
        (c) => `
      <tr>
        <td><b>${escapeHtml(c.name || 'Customer')}</b></td>
        <td>${escapeHtml(c.phone)}</td>
        <td>${escapeHtml(c.last_address || '-')}${
          c.last_lat ? ` (<a target="_blank" href="https://www.google.com/maps?q=${c.last_lat},${c.last_lng}">Map</a>)` : ''
        }</td>
        <td>
          <button class="btn btn-sm ${c.opt_in_broadcast ? 'btn-success' : 'btn-outline'}" onclick="toggleCustomerBroadcast('${escapeHtml(
          c.phone
        )}', ${c.opt_in_broadcast ? 'false' : 'true'})">
            ${c.opt_in_broadcast ? '✅ Active' : '🚫 Muted'}
          </button>
        </td>
        <td>${escapeHtml(c.last_order_at || '')}</td>
        <td>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="sendMenuToCustomer('${escapeHtml(
              c.phone
            )}', '${escapeHtml(c.jid || '')}')">📤 Send Menu</button>
            <button class="btn btn-danger btn-sm" onclick="removeCustomer('${escapeHtml(c.phone)}')">🗑️ Remove</button>
          </div>
        </td>
      </tr>
    `
      )
      .join('') || '<tr><td colspan="6" style="color:var(--muted);">No saved customers yet.</td></tr>';
  updateStats();
}

window.sendMenuToCustomer = async function (phone, jid) {
  const fishIds = [...state.selectedFishIds];
  try {
    const res = await api('/api/customers/send-menu', {
      method: 'POST',
      body: JSON.stringify({ phone, jid, fishIds, mode: 'cards' })
    });
    showToast(`✅ Sent ${res.sentCards || fishIds.length} individual fish card(s) to ${res.jid.split('@')[0]}!`);
  } catch (err) {
    showToast(`❌ Failed: ${err.message}`);
  }
};

window.toggleCustomerBroadcast = async function (phone, optIn) {
  try {
    await api(`/api/customers/${encodeURIComponent(phone)}/broadcast`, {
      method: 'PATCH',
      body: JSON.stringify({ opt_in_broadcast: optIn })
    });
    showToast(optIn ? 'Customer included in broadcasts' : 'Customer muted from broadcasts');
    await loadCustomers();
  } catch (err) {
    showToast(err.message);
  }
};

window.removeCustomer = async function (phone) {
  if (!confirm(`Remove customer ${phone} from the list?`)) return;
  try {
    await api(`/api/customers?phone=${encodeURIComponent(phone)}`, { method: 'DELETE' });
    showToast('Customer removed');
    await loadCustomers();
  } catch (err) {
    showToast(err.message);
  }
};

document.getElementById('toggleAddCustomerBtn').addEventListener('click', () => {
  document.getElementById('addCustomerForm').classList.toggle('hidden');
});
document.getElementById('cancelAddCustomerBtn').addEventListener('click', () => {
  document.getElementById('addCustomerForm').classList.add('hidden');
});
document.getElementById('addCustomerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const saved = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('cName').value.trim(),
        phone: document.getElementById('cPhone').value.trim(),
        address: document.getElementById('cAddress').value.trim()
      })
    });
    e.target.reset();
    e.target.classList.add('hidden');
    showToast(`Customer saved (${saved.phone})!`);
    await loadCustomers();
  } catch (err) {
    showToast(err.message);
  }
});

// Settings
async function loadSettings() {
  const s = await api('/api/settings');
  state.settings = s;
  document.getElementById('headerStallName').textContent = s.stall_name || 'FreshCatch Fish Stall';
  document.getElementById('headerStallSub').textContent = `${s.stall_name_ml || ''} • Admin & WhatsApp Bot`;
  document.getElementById('sStallName').value = s.stall_name || '';
  document.getElementById('sStallNameMl').value = s.stall_name_ml || '';
  document.getElementById('sWhatsapp').value = s.whatsapp_number || '';
  document.getElementById('sOrderUrl').value = s.public_order_url || '';
  document.getElementById('sDefaultLang').value = s.default_language || 'bilingual';
  document.getElementById('sDeliveryNote').value = s.delivery_note || '';
  document.getElementById('sUpiId').value = s.upi_id || '';
  document.getElementById('sUpiName').value = s.upi_payee_name || '';
  document.getElementById('sHours').value = s.opening_hours || '';
  document.getElementById('sGeminiKey').value = s.gemini_api_key || '';

  const previewEl = document.getElementById('adminQrPreviewWrap');
  const voiceBadge = s.local_voice_available
    ? '🎙️ WhatsApp Voice Note Ordering: <b>Active (100% Free Built-in Offline AI)</b>'
    : s.gemini_api_key
    ? '🎙️ WhatsApp Voice Note Ordering: <b>Active (Free Key)</b>'
    : '🎙️ WhatsApp Voice Note Ordering: <b>Browser Mic Free</b>';
  if (s.upi_id) {
    const qrInfo = await api('/api/payment/qr?amount=0&orderCode=TEST');
    previewEl.innerHTML = qrInfo.qrDataUrl
      ? `✅ UPI QR active for <b>${escapeHtml(s.upi_id)}</b> <img src="${qrInfo.qrDataUrl}" style="width:48px;height:48px;vertical-align:middle;border-radius:6px;margin-left:8px;border:1px solid var(--border);" alt="UPI QR"/> &nbsp;•&nbsp; ${voiceBadge}`
      : voiceBadge;
  } else {
    previewEl.innerHTML = `Set your UPI ID to enable instant Payment QR codes on website & WhatsApp. &nbsp;•&nbsp; ${voiceBadge}`;
  }
}

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        stall_name: document.getElementById('sStallName').value.trim(),
        stall_name_ml: document.getElementById('sStallNameMl').value.trim(),
        whatsapp_number: document.getElementById('sWhatsapp').value.replace(/\D/g, ''),
        public_order_url: document.getElementById('sOrderUrl').value.trim(),
        default_language: document.getElementById('sDefaultLang').value,
        delivery_note: document.getElementById('sDeliveryNote').value.trim(),
        upi_id: document.getElementById('sUpiId').value.trim(),
        upi_payee_name: document.getElementById('sUpiName').value.trim(),
        opening_hours: document.getElementById('sHours').value.trim(),
        gemini_api_key: document.getElementById('sGeminiKey').value.trim()
      })
    });
    showToast('Settings saved!');
    await loadSettings();
    await loadBroadcastPreview();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('orderFilter').addEventListener('change', loadOrders);
document.getElementById('refreshOrdersBtn').addEventListener('click', loadOrders);

// Initial load & auto-refresh
async function init() {
  await Promise.all([loadSettings(), loadFish(), loadOrders(), loadCustomers(), loadBotStatus()]);
  await loadBroadcastPreview();
  setInterval(() => {
    loadOrders().catch(() => {});
    loadBotStatus().catch(() => {});
  }, 5000);
}

init();
