const orderState = {
  lang: 'bilingual',
  category: 'all',
  search: '',
  paymentMethod: 'upi_qr',
  fish: [],
  settings: {},
  cart: {}, // fishId -> { qty_kg, cut_type }
  lat: null,
  lng: null,
  chatSessionId:
    localStorage.getItem('fc_chat_sid') ||
    (() => {
      const id = 'web_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('fc_chat_sid', id);
      return id;
    })()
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
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

const i18n = {
  bilingual: {
    catalogTitle: 'Today’s Fresh Catch',
    catalogSub: 'Updated daily from the harbour',
    checkoutTitle: 'Delivery & Payment',
    gpsBtn: 'Share GPS',
    submitBtn: 'Confirm Order & Generate Payment QR'
  },
  ml: {
    catalogTitle: 'ഇന്നത്തെ ഫ്രഷ് മീൻ',
    catalogSub: 'ഹാർബറിൽ നിന്ന് ദിവസേന അപ്‌ഡേറ്റ് ചെയ്യുന്നു',
    checkoutTitle: 'ഡെലിവറിയും പേയ്മെന്റും',
    gpsBtn: 'GPS ലൊക്കേഷൻ',
    submitBtn: 'ഓർഡർ കൺഫേം ചെയ്ത് QR എടുക്കുക'
  },
  manglish: {
    catalogTitle: 'Innathe Fresh Fish',
    catalogSub: 'Harbour-il ninn daily update cheyyunnu',
    checkoutTitle: 'Delivery & Payment',
    gpsBtn: 'Share GPS',
    submitBtn: 'Order Confirm Cheythu QR Edukkuka'
  },
  en: {
    catalogTitle: 'Today’s Fresh Catch',
    catalogSub: 'Updated daily from the harbour',
    checkoutTitle: 'Delivery & Payment',
    gpsBtn: 'Share GPS',
    submitBtn: 'Confirm Order & Generate Payment QR'
  }
};

function applyLanguageTexts() {
  const t = i18n[orderState.lang] || i18n.bilingual;
  document.getElementById('catalogTitle').textContent = t.catalogTitle;
  const subEl = document.getElementById('catalogSub');
  const countText = `${orderState.fish.length} varieties fresh today`;
  subEl.innerHTML = `${escapeHtml(t.catalogSub)} · <span id="liveCountBadge">${countText}</span>`;
  document.getElementById('checkoutTitle').textContent = t.checkoutTitle;
  document.getElementById('getGpsBtn').textContent = t.gpsBtn;
  document.getElementById('submitOrderBtn').textContent = t.submitBtn;
  renderFishCards();
}

const langSelect = document.getElementById('langSelect');
if (langSelect) {
  langSelect.addEventListener('change', (e) => {
    orderState.lang = e.target.value;
    applyLanguageTexts();
  });
}

document.querySelectorAll('.lang-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.lang-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    orderState.lang = btn.dataset.lang;
    applyLanguageTexts();
  });
});

document.querySelectorAll('.cat-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.cat-chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    orderState.category = btn.dataset.cat;
    renderFishCards();
  });
});

document.getElementById('searchFish').addEventListener('input', (e) => {
  orderState.search = e.target.value.trim().toLowerCase();
  renderFishCards();
});

document.querySelectorAll('.pay-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pay-opt').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    orderState.paymentMethod = btn.dataset.pay;
  });
});

function getFishLabel(f) {
  if (orderState.lang === 'en') return f.name_en;
  if (orderState.lang === 'ml') return f.name_ml || f.name_en;
  if (orderState.lang === 'manglish') return f.name_manglish || f.name_en;
  return `${f.name_en} (${f.name_ml})`;
}

function renderFishCards() {
  const grid = document.getElementById('fishGrid');
  const filtered = orderState.fish.filter((f) => {
    if (orderState.category !== 'all' && (f.category || 'curry') !== orderState.category) {
      return false;
    }
    if (orderState.search) {
      const hay = `${f.name_en} ${f.name_ml} ${f.name_manglish} ${f.aliases || ''} ${f.tag || ''}`.toLowerCase();
      if (!hay.includes(orderState.search)) return false;
    }
    return true;
  });

  document.getElementById('liveCountBadge').textContent = `${orderState.fish.length} varieties fresh today`;

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div style="grid-column:1/-1; background:#fff; padding:28px; border-radius:16px; text-align:center; color:var(--muted);">No matching fish found right now. Try "All Catch" or ask the AI Assistant!</div>';
    updateCartUI();
    return;
  }

  const weights = [
    [0, '0'],
    [0.25, '250g'],
    [0.5, '500g'],
    [1, '1kg'],
    [1.5, '1.5kg'],
    [2, '2kg']
  ];

  grid.innerHTML = filtered
    .map((f) => {
      const sel = orderState.cart[f.id] || { qty_kg: 0, cut_type: 'cleaned', requested_amount: null };
      const cleanNote = f.cleaning_available
        ? f.cleaning_fee_per_kg > 0
          ? `+₹${f.cleaning_fee_per_kg}/kg clean`
          : 'Free cleaning'
        : 'Whole fish';

      const imgSrc = f.image_url || '/images/fish/mathi.jpg';
      const isFocused = orderState.focusedFishCode && String(f.code) === String(orderState.focusedFishCode);
      const qtyLabel = sel.requested_amount > 0 ? `₹${sel.requested_amount}` : `${sel.qty_kg} kg`;
      const actionHtml =
        sel.qty_kg > 0
          ? `<div class="qty-stepper">
              <button type="button" aria-label="Decrease" onclick="stepFishQty(${f.id}, -0.5)">−</button>
              <span>${escapeHtml(qtyLabel)}</span>
              <button type="button" aria-label="Increase" onclick="stepFishQty(${f.id}, 0.5)">+</button>
            </div>`
          : `<button type="button" class="btn-add" onclick="setFishQty(${f.id}, 0.5)">Add</button>`;

      return `
      <article id="fish-card-${escapeHtml(f.code)}" class="catch-card ${sel.qty_kg > 0 ? 'in-cart' : ''} ${
        isFocused ? 'highlight-focus' : ''
      }">
        <div class="catch-media" onclick="openQuickFishModal(${f.id})">
          <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(f.name_en)}" loading="lazy" />
          <span class="catch-code-tag">#${escapeHtml(f.code)}${f.tag ? ` · ${escapeHtml(f.tag)}` : ''}</span>
        </div>

        <div class="catch-body">
          <div class="catch-title-row" onclick="openQuickFishModal(${f.id})">
            <h4 class="catch-name">${escapeHtml(getFishLabel(f))}</h4>
            <div class="catch-sub">${escapeHtml(f.name_manglish)} · ${cleanNote}</div>
          </div>

          <div class="catch-meta-row">
            <span>${sel.qty_kg > 0 ? escapeHtml(String(sel.cut_type || 'cleaned').replace('_', ' ')) : 'Cleaned to order'}</span>
            <button type="button" class="customize-link" onclick="openQuickFishModal(${f.id})">Customize cut / ₹</button>
          </div>

          <div class="catch-footer">
            <div class="price-lockup">
              <span class="catch-price">₹${f.price_per_kg}</span>
              <span class="catch-unit">/ kg</span>
            </div>
            ${actionHtml}
          </div>
        </div>
      </article>
    `;
    })
    .join('');

  updateCartUI();
}

window.stepFishQty = function (fishId, delta) {
  const existing = orderState.cart[fishId] || { qty_kg: 0, cut_type: 'cleaned' };
  const next = Math.round(((existing.qty_kg || 0) + delta) * 100) / 100;
  if (next <= 0) {
    delete orderState.cart[fishId];
  } else {
    orderState.cart[fishId] = { ...existing, qty_kg: next, requested_amount: null };
  }
  renderFishCards();
};

window.setFishQty = function (fishId, qtyKg) {
  const existing = orderState.cart[fishId] || { qty_kg: 0, cut_type: 'cleaned' };
  if (qtyKg <= 0) {
    delete orderState.cart[fishId];
  } else {
    orderState.cart[fishId] = { ...existing, qty_kg: qtyKg, requested_amount: null };
  }
  renderFishCards();
};

window.onCustomWeightInput = function (fishId, rawVal) {
  const qty = Number(rawVal);
  const existing = orderState.cart[fishId] || { qty_kg: 0, cut_type: 'cleaned' };
  if (!qty || qty <= 0 || Number.isNaN(qty)) {
    delete orderState.cart[fishId];
  } else {
    orderState.cart[fishId] = { ...existing, qty_kg: Math.round(qty * 1000) / 1000, requested_amount: null };
  }
  refreshSingleCardSummary(fishId);
  updateCartUI();
};

window.onCustomAmountInput = function (fishId, rawVal) {
  const amt = Number(rawVal);
  const fish = orderState.fish.find((f) => f.id === fishId);
  const existing = orderState.cart[fishId] || { qty_kg: 0, cut_type: 'cleaned' };
  if (!amt || amt <= 0 || Number.isNaN(amt) || !fish) {
    delete orderState.cart[fishId];
  } else {
    const cut = fish.cleaning_available ? existing.cut_type : 'whole';
    const cleanFee = cut !== 'whole' ? Number(fish.cleaning_fee_per_kg || 0) : 0;
    const rate = Number(fish.price_per_kg) + cleanFee;
    const qtyKg = rate > 0 ? Math.round((amt / rate) * 1000) / 1000 : 1;
    orderState.cart[fishId] = { ...existing, qty_kg: qtyKg, requested_amount: Math.round(amt * 100) / 100 };
  }
  refreshSingleCardSummary(fishId);
  updateCartUI();
};

function refreshSingleCardSummary(fishId) {
  const el = document.getElementById(`card-total-${fishId}`);
  if (!el) return;
  const sel = orderState.cart[fishId];
  const fish = orderState.fish.find((f) => f.id === fishId);
  if (!sel || sel.qty_kg <= 0 || !fish) {
    el.classList.add('hidden');
    return;
  }
  const cut = fish.cleaning_available ? sel.cut_type : 'whole';
  const cleanFee = cut !== 'whole' ? Number(fish.cleaning_fee_per_kg || 0) : 0;
  const total =
    sel.requested_amount > 0
      ? sel.requested_amount
      : Math.round((Number(fish.price_per_kg) + cleanFee) * sel.qty_kg * 100) / 100;
  el.classList.remove('hidden');
  el.innerHTML = `<span>✓ ${sel.qty_kg} kg selected</span><span>₹${total}</span>`;
}

window.setFishCut = function (fishId, cutType) {
  const existing = orderState.cart[fishId] || { qty_kg: 0, cut_type: 'cleaned' };
  const updated = { ...existing, cut_type: cutType };
  if (updated.requested_amount > 0) {
    const fish = orderState.fish.find((f) => f.id === fishId);
    if (fish) {
      const cleanFee = fish.cleaning_available && cutType !== 'whole' ? Number(fish.cleaning_fee_per_kg || 0) : 0;
      const rate = Number(fish.price_per_kg) + cleanFee;
      updated.qty_kg = rate > 0 ? Math.round((updated.requested_amount / rate) * 1000) / 1000 : updated.qty_kg;
    }
  }
  orderState.cart[fishId] = updated;
  renderFishCards();
};

function computeCartItems() {
  const items = [];
  let total = 0;

  for (const [idStr, sel] of Object.entries(orderState.cart)) {
    if (!sel.qty_kg || sel.qty_kg <= 0) continue;
    const fish = orderState.fish.find((f) => f.id === Number(idStr));
    if (!fish) continue;

    const cut = fish.cleaning_available ? sel.cut_type : 'whole';
    const cleanFee = cut !== 'whole' ? Number(fish.cleaning_fee_per_kg || 0) : 0;
    const lineTotal =
      sel.requested_amount > 0
        ? sel.requested_amount
        : Math.round((Number(fish.price_per_kg) + cleanFee) * sel.qty_kg * 100) / 100;
    total += lineTotal;

    items.push({
      fish_id: fish.id,
      code: fish.code,
      name_en: fish.name_en,
      name_ml: fish.name_ml,
      name_manglish: fish.name_manglish,
      qty_kg: sel.qty_kg,
      cut_type: cut,
      price_per_kg: Number(fish.price_per_kg),
      cleaning_fee_per_kg: cleanFee,
      requested_amount: sel.requested_amount || null,
      line_total: lineTotal
    });
  }

  return { items, total: Math.round(total * 100) / 100 };
}

function updateCartUI() {
  const { items, total } = computeCartItems();
  const bar = document.getElementById('stickyBar');
  document.getElementById('cartCountLabel').textContent = `${items.length} item(s) selected`;
  document.getElementById('cartTotalVal').textContent = total;
  document.getElementById('summaryTotal').textContent = total;
  const navCount = document.getElementById('navCartCount');
  if (navCount) navCount.textContent = items.length;

  const fab = document.getElementById('openChatFab');
  if (items.length > 0) {
    bar.classList.remove('hidden');
    if (fab) fab.classList.add('with-cart');
  } else {
    bar.classList.add('hidden');
    if (fab) fab.classList.remove('with-cart');
  }

  const listEl = document.getElementById('cartSummaryList');
  if (items.length === 0) {
    listEl.innerHTML = '<div>No items selected yet. Choose fish from above or ask our AI Assistant!</div>';
  } else {
    listEl.innerHTML = items
      .map(
        (i) =>
          `<div style="display:flex; justify-content:space-between; gap:10px;">
            <span><b>${escapeHtml(i.name_en)}</b> (${i.qty_kg}kg • ${escapeHtml(i.cut_type)})</span>
            <span>₹${i.line_total}</span>
          </div>`
      )
      .join('');
  }
}

document.getElementById('getGpsBtn').addEventListener('click', () => {
  const statusEl = document.getElementById('gpsStatus');
  if (!navigator.geolocation) {
    statusEl.textContent = 'GPS not supported in this browser. Please type your address below.';
    return;
  }
  statusEl.textContent = 'Fetching your GPS location...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      orderState.lat = pos.coords.latitude;
      orderState.lng = pos.coords.longitude;
      const mapUrl = `https://www.google.com/maps?q=${orderState.lat},${orderState.lng}`;
      statusEl.innerHTML = `✅ Pin captured! <a href="${mapUrl}" target="_blank" style="text-decoration:underline;">Preview Google Map ↗</a>`;
      showToast('GPS Location captured!');
    },
    (err) => {
      statusEl.textContent = `Could not get GPS (${err.message}). Please type your address below.`;
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

function renderOrderSuccess(order, qrDataUrl) {
  const lines = (order.items || []).map(
    (i) => `• ${i.name_en} (${i.name_ml}) — ${i.qty_kg} kg [${i.cut_type}] = ₹${i.line_total}`
  );
  const waLines = [
    `🐟 *New Fish Order (${order.order_code})*`,
    `👤 Name: ${order.customer_name}`,
    `📞 Phone: ${order.customer_phone}`,
    '',
    ...lines,
    '',
    `💰 *Total: ₹${order.total_amount}* (${order.payment_method === 'cod' ? 'Cash on Delivery' : 'UPI QR'})`,
    order.delivery_address ? `🏠 Address: ${order.delivery_address}` : '',
    order.maps_url ? `📍 Location: ${order.maps_url}` : '',
    order.notes ? `📝 Notes: ${order.notes}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const stallPhone = (orderState.settings.whatsapp_number || '').replace(/\D/g, '');
  const waUrl = stallPhone
    ? `https://wa.me/${stallPhone}?text=${encodeURIComponent(waLines)}`
    : `https://wa.me/?text=${encodeURIComponent(waLines)}`;

  document.getElementById('doneOrderCode').textContent = order.order_code;
  document.getElementById('doneSummary').textContent = waLines;
  document.getElementById('openWaLink').href = waUrl;

  const qrImg = document.getElementById('orderQrImg');
  const qrFallback = document.getElementById('orderQrFallback');
  const payAppBtn = document.getElementById('payUpiAppBtn');
  document.getElementById('orderQrAmount').textContent = `Amount: ₹${order.total_amount}`;
  document.getElementById('orderUpiIdText').textContent = orderState.settings.upi_id
    ? `UPI ID: ${orderState.settings.upi_id}`
    : '';

  if (qrDataUrl && order.upi_uri) {
    qrImg.src = qrDataUrl;
    qrImg.classList.remove('hidden');
    qrFallback.textContent = '';
    payAppBtn.href = order.upi_uri;
    payAppBtn.classList.remove('hidden');
  } else {
    qrImg.classList.add('hidden');
    payAppBtn.classList.add('hidden');
    qrFallback.textContent =
      order.payment_method === 'cod'
        ? '💵 Cash on Delivery selected. Please pay at delivery.'
        : 'UPI ID not configured yet in Admin Settings — please pay Cash on Delivery or ask via WhatsApp.';
  }

  document.getElementById('successCard').classList.remove('hidden');
  document.getElementById('checkoutCard').classList.add('hidden');
  document.getElementById('stickyBar').classList.add('hidden');
  document.getElementById('successCard').scrollIntoView({ behavior: 'smooth' });
}

document.getElementById('submitOrderBtn').addEventListener('click', async () => {
  const { items } = computeCartItems();
  if (items.length === 0) {
    showToast('Please select at least one fish item first!');
    return;
  }

  const customer_name = document.getElementById('custName').value.trim();
  const customer_phone = document.getElementById('custPhone').value.trim();
  const delivery_address = document.getElementById('custAddress').value.trim();
  const notes = document.getElementById('custNotes').value.trim();

  if (!customer_name || !customer_phone) {
    showToast('Please enter your Name and Phone number.');
    return;
  }

  if (!delivery_address && orderState.lat === null) {
    showToast('Please share your GPS location OR enter your delivery address.');
    return;
  }

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'web_order',
        customer_name,
        customer_phone,
        items,
        delivery_address: delivery_address || 'GPS Location Pin',
        latitude: orderState.lat,
        longitude: orderState.lng,
        notes,
        payment_method: orderState.paymentMethod
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to place order');

    renderOrderSuccess(data, data.qrDataUrl);
  } catch (err) {
    showToast(err.message);
  }
});

// ================= AI CHAT ASSISTANT =================
const chatDrawer = document.getElementById('chatDrawer');
const chatMessages = document.getElementById('chatMessages');

function openChat() {
  chatDrawer.classList.remove('hidden');
  document.getElementById('chatInput').focus();
}

document.getElementById('openChatFab').addEventListener('click', openChat);
document.getElementById('heroAiBtn').addEventListener('click', openChat);
document.getElementById('navOpenChatBtn').addEventListener('click', openChat);
document.getElementById('closeChatBtn').addEventListener('click', () => chatDrawer.classList.add('hidden'));

function appendChatBubble(text, sender = 'bot', extraHtml = '') {
  const div = document.createElement('div');
  div.className = `msg-bubble ${sender === 'user' ? 'msg-user' : 'msg-bot'}`;
  div.textContent = text;
  if (extraHtml) {
    const extra = document.createElement('div');
    extra.innerHTML = extraHtml;
    div.appendChild(extra);
  }
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function syncWebsiteCartFromChat(chatCart) {
  if (!Array.isArray(chatCart) || chatCart.length === 0) return;
  for (const item of chatCart) {
    if (item.fish_id) {
      orderState.cart[item.fish_id] = {
        qty_kg: item.qty_kg,
        cut_type: item.cut_type || 'cleaned'
      };
    }
  }
  renderFishCards();
}

function handleChatResponseData(data) {
  if (data.cart && data.cart.length > 0) {
    syncWebsiteCartFromChat(data.cart);
  }

  for (const reply of data.replies || []) {
    let extraHtml = '';
    if (data.order && data.qrDataUrl) {
      extraHtml = `<div style="margin-top:8px; text-align:center; background:#f8fafc; padding:10px; border-radius:10px;">
        <img src="${data.qrDataUrl}" style="width:160px;height:160px;border-radius:8px;" alt="UPI QR" />
        <div style="margin-top:6px;"><a href="${escapeHtml(data.order.upi_uri)}" style="color:#0284c7;font-weight:700;">📲 Pay ₹${data.order.total_amount} in UPI App</a></div>
      </div>`;
    }
    appendChatBubble(reply, 'bot', extraHtml);
  }

  if (data.order) {
    orderState.cart = {};
    renderFishCards();
  }
}

async function sendChatPayload({ message = '', location = null }) {
  if (message) appendChatBubble(message, 'user');
  if (location) appendChatBubble(`📍 Shared GPS (${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)})`, 'user');

  const name = document.getElementById('custName').value.trim();
  const phone = document.getElementById('custPhone').value.trim();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: orderState.chatSessionId,
        message,
        location,
        language: orderState.lang,
        name,
        phone
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Chat error');
    handleChatResponseData(data);
  } catch (err) {
    appendChatBubble(`Error: ${err.message}`, 'bot');
  }
}

async function sendVoiceAudioBlob(blob, mimeType) {
  appendChatBubble('🎙️ Voice message sent...', 'user');
  const name = document.getElementById('custName').value.trim();
  const phone = document.getElementById('custPhone').value.trim();

  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read audio'));
      reader.readAsDataURL(blob);
    });

    const res = await fetch('/api/chat/voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: orderState.chatSessionId,
        audioBase64: base64,
        mimeType: mimeType || blob.type || 'audio/webm',
        language: orderState.lang,
        name,
        phone
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Voice error');
    handleChatResponseData(data);
  } catch (err) {
    appendChatBubble(`Error: ${err.message}`, 'bot');
  }
}

document.getElementById('chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;
  input.value = '';
  sendChatPayload({ message: msg });
});

(() => {
  const voiceBtn = document.getElementById('chatVoiceBtn');
  if (!voiceBtn) return;

  let activeRecorder = null;
  let activeStream = null;
  let recordTimer = null;
  let activeRecognition = null;

  function resetBtn() {
    voiceBtn.textContent = '🎙️';
    voiceBtn.title = 'Voice Order (English / Malayalam)';
    voiceBtn.style.background = '';
    voiceBtn.style.color = '';
  }

  function startMediaRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice recording is not supported in this browser.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        activeStream = stream;
        const chunks = [];
        const recorder = new MediaRecorder(stream);
        activeRecorder = recorder;
        voiceBtn.textContent = '⏹️';
        voiceBtn.title = 'Tap to stop recording';
        voiceBtn.style.background = '#fee2e2';
        voiceBtn.style.color = '#b91c1c';

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = () => {
          clearTimeout(recordTimer);
          stream.getTracks().forEach((t) => t.stop());
          activeRecorder = null;
          activeStream = null;
          resetBtn();
          if (chunks.length > 0) {
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            sendVoiceAudioBlob(blob, recorder.mimeType || 'audio/webm');
          }
        };
        recorder.start();
        recordTimer = setTimeout(() => {
          if (activeRecorder && activeRecorder.state === 'recording') {
            activeRecorder.stop();
          }
        }, 10000);
      })
      .catch(() => {
        showToast('Microphone permission denied');
        resetBtn();
      });
  }

  voiceBtn.addEventListener('click', () => {
    if (activeRecorder && activeRecorder.state === 'recording') {
      activeRecorder.stop();
      return;
    }
    if (activeRecognition) {
      activeRecognition.stop();
      activeRecognition = null;
      resetBtn();
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      const rec = new SpeechRec();
      activeRecognition = rec;
      rec.lang = orderState.lang === 'ml' ? 'ml-IN' : 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      voiceBtn.textContent = '🔴';
      voiceBtn.title = 'Listening... tap to stop';
      voiceBtn.style.background = '#fee2e2';

      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          sendChatPayload({ message: transcript });
        }
      };
      rec.onerror = (ev) => {
        activeRecognition = null;
        resetBtn();
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          showToast('Microphone permission denied');
        } else {
          startMediaRecording();
        }
      };
      rec.onend = () => {
        activeRecognition = null;
        resetBtn();
      };
      try {
        rec.start();
      } catch (_err) {
        activeRecognition = null;
        resetBtn();
        startMediaRecording();
      }
      return;
    }

    startMediaRecording();
  });
})();

document.querySelectorAll('.q-chip[data-q]').forEach((chip) => {
  chip.addEventListener('click', () => {
    sendChatPayload({ message: chip.dataset.q });
  });
});

document.getElementById('chatGpsBtn').addEventListener('click', () => {
  if (!navigator.geolocation) {
    appendChatBubble('GPS not supported in this browser. Type your address instead.', 'bot');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      orderState.lat = pos.coords.latitude;
      orderState.lng = pos.coords.longitude;
      sendChatPayload({
        location: { latitude: pos.coords.latitude, longitude: pos.coords.longitude }
      });
    },
    (err) => appendChatBubble(`GPS error: ${err.message}. Please type your address.`, 'bot'),
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

// ================= QUICK FISH ORDER MODAL (PHOTO CLICK / ?fish= LINK) =================
let activeQuickFish = null;

function captureAutoGps(silent = false) {
  const qmStatus = document.getElementById('qmGpsStatus');
  const mainStatus = document.getElementById('gpsStatus');
  if (!navigator.geolocation) {
    if (qmStatus) qmStatus.textContent = 'GPS unsupported — enter address below';
    return;
  }
  if (qmStatus) qmStatus.textContent = 'Detecting GPS location...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      orderState.lat = pos.coords.latitude;
      orderState.lng = pos.coords.longitude;
      const mapUrl = `https://www.google.com/maps?q=${orderState.lat},${orderState.lng}`;
      if (qmStatus) {
        qmStatus.innerHTML = `✅ Ready! <a href="${mapUrl}" target="_blank" style="text-decoration:underline;color:#0f766e;">Map ↗</a>`;
      }
      if (mainStatus) {
        mainStatus.innerHTML = `✅ Pin captured! <a href="${mapUrl}" target="_blank" style="text-decoration:underline;">Preview Google Map ↗</a>`;
      }
    },
    (err) => {
      if (qmStatus) qmStatus.textContent = silent ? 'Tap Refresh GPS or type address' : `GPS error (${err.message})`;
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function updateQuickModalTotals(source = 'weight') {
  if (!activeQuickFish) return;
  const f = activeQuickFish;
  const cut = f.cleaning_available ? document.getElementById('qmCut').value : 'whole';
  const cleanFee = cut !== 'whole' ? Number(f.cleaning_fee_per_kg || 0) : 0;
  const rate = Number(f.price_per_kg) + cleanFee;

  const weightInput = document.getElementById('qmWeight');
  const amountInput = document.getElementById('qmAmount');
  let qtyKg = Number(weightInput.value || 0);
  let total = 0;

  if (source === 'amount') {
    const amt = Number(amountInput.value || 0);
    if (amt > 0 && rate > 0) {
      qtyKg = Math.round((amt / rate) * 1000) / 1000;
      weightInput.value = qtyKg;
      total = Math.round(amt * 100) / 100;
    } else {
      qtyKg = 0;
      weightInput.value = '';
      total = 0;
    }
  } else {
    if (qtyKg > 0) {
      total = Math.round(rate * qtyKg * 100) / 100;
    }
  }

  document.getElementById('qmSummaryWeight').textContent = qtyKg > 0 ? `${qtyKg} kg (${cut})` : '0 kg';
  document.getElementById('qmTotal').textContent = total;
}

window.openQuickFishModal = function (fishId) {
  const f = orderState.fish.find((x) => x.id === fishId);
  if (!f) return;
  activeQuickFish = f;

  document.getElementById('qmImg').src = f.image_url || '/images/fish/mathi.jpg';
  document.getElementById('qmBadge').textContent = `#${f.code} • ${f.tag || 'Harbour Fresh'}`;
  document.getElementById('qmName').textContent = getFishLabel(f);
  const cleanNote = f.cleaning_available
    ? f.cleaning_fee_per_kg > 0
      ? `+₹${f.cleaning_fee_per_kg}/kg clean`
      : 'Free cleaning'
    : 'Whole fish';
  document.getElementById('qmSub').textContent = `${f.name_manglish} • ${cleanNote}`;
  document.getElementById('qmPrice').textContent = `₹${f.price_per_kg}`;

  const cutWrap = document.getElementById('qmCutWrap');
  cutWrap.classList.toggle('hidden', !f.cleaning_available);

  const existing = orderState.cart[f.id];
  document.getElementById('qmWeight').value = existing?.qty_kg || 1;
  document.getElementById('qmAmount').value = existing?.requested_amount || '';
  if (existing?.cut_type) document.getElementById('qmCut').value = existing.cut_type;

  document.querySelectorAll('#qmChips .w-btn').forEach((btn) => {
    btn.classList.toggle('selected', !existing?.requested_amount && Number(btn.dataset.w) === Number(document.getElementById('qmWeight').value));
  });

  // Restore saved customer info for 1-tap repeat orders
  document.getElementById('qmCustName').value =
    document.getElementById('custName').value || localStorage.getItem('fc_cust_name') || '';
  document.getElementById('qmCustPhone').value =
    document.getElementById('custPhone').value || localStorage.getItem('fc_cust_phone') || '';
  document.getElementById('qmCustAddress').value =
    document.getElementById('custAddress').value || localStorage.getItem('fc_cust_address') || '';

  updateQuickModalTotals(existing?.requested_amount ? 'amount' : 'weight');
  document.getElementById('quickFishModal').classList.remove('hidden');

  if (orderState.lat === null) {
    captureAutoGps(true);
  } else {
    const mapUrl = `https://www.google.com/maps?q=${orderState.lat},${orderState.lng}`;
    document.getElementById('qmGpsStatus').innerHTML = `✅ Ready! <a href="${mapUrl}" target="_blank" style="text-decoration:underline;color:#0f766e;">Map ↗</a>`;
  }
};

document.getElementById('closeQuickModalBtn').addEventListener('click', () => {
  document.getElementById('quickFishModal').classList.add('hidden');
});
document.getElementById('quickFishModal').addEventListener('click', (e) => {
  if (e.target.id === 'quickFishModal') document.getElementById('quickFishModal').classList.add('hidden');
});
document.getElementById('qmRetryGpsBtn').addEventListener('click', () => captureAutoGps(false));

document.querySelectorAll('#qmChips .w-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#qmChips .w-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    document.getElementById('qmWeight').value = btn.dataset.w;
    document.getElementById('qmAmount').value = '';
    updateQuickModalTotals('weight');
  });
});

document.getElementById('qmWeight').addEventListener('input', () => {
  document.querySelectorAll('#qmChips .w-btn').forEach((b) => b.classList.remove('selected'));
  document.getElementById('qmAmount').value = '';
  updateQuickModalTotals('weight');
});

document.getElementById('qmAmount').addEventListener('input', () => {
  document.querySelectorAll('#qmChips .w-btn').forEach((b) => b.classList.remove('selected'));
  updateQuickModalTotals('amount');
});

document.getElementById('qmCut').addEventListener('change', () => {
  const amtVal = Number(document.getElementById('qmAmount').value || 0);
  updateQuickModalTotals(amtVal > 0 ? 'amount' : 'weight');
});

document.getElementById('qmAddBasketBtn').addEventListener('click', () => {
  if (!activeQuickFish) return;
  const qtyKg = Number(document.getElementById('qmWeight').value || 0);
  const amt = Number(document.getElementById('qmAmount').value || 0);
  const cut = activeQuickFish.cleaning_available ? document.getElementById('qmCut').value : 'whole';
  if (qtyKg <= 0) {
    showToast('Please enter weight or amount');
    return;
  }
  orderState.cart[activeQuickFish.id] = {
    qty_kg: qtyKg,
    cut_type: cut,
    requested_amount: amt > 0 ? amt : null
  };
  renderFishCards();
  document.getElementById('quickFishModal').classList.add('hidden');
  showToast(`Added ${activeQuickFish.name_en} (${qtyKg} kg) to basket!`);
});

document.getElementById('qmOrderWaBtn').addEventListener('click', async () => {
  if (!activeQuickFish) return;
  const qtyKg = Number(document.getElementById('qmWeight').value || 0);
  const amt = Number(document.getElementById('qmAmount').value || 0);
  const cut = activeQuickFish.cleaning_available ? document.getElementById('qmCut').value : 'whole';
  if (qtyKg <= 0) {
    showToast('Please enter weight or ₹ amount!');
    return;
  }

  const name = document.getElementById('qmCustName').value.trim();
  const phone = document.getElementById('qmCustPhone').value.trim();
  const address = document.getElementById('qmCustAddress').value.trim();
  if (!name || !phone) {
    showToast('Please enter your Name and Phone number!');
    return;
  }
  if (!address && orderState.lat === null) {
    showToast('Allow GPS Location OR enter your house address!');
    captureAutoGps(false);
    return;
  }

  localStorage.setItem('fc_cust_name', name);
  localStorage.setItem('fc_cust_phone', phone);
  if (address) localStorage.setItem('fc_cust_address', address);

  const cleanFee = cut !== 'whole' ? Number(activeQuickFish.cleaning_fee_per_kg || 0) : 0;
  const btn = document.getElementById('qmOrderWaBtn');
  btn.disabled = true;
  btn.textContent = '⏳ Placing Order...';

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'web_order',
        customer_name: name,
        customer_phone: phone,
        items: [
          {
            fish_id: activeQuickFish.id,
            qty_kg: qtyKg,
            cut_type: cut,
            price_per_kg: Number(activeQuickFish.price_per_kg),
            cleaning_fee_per_kg: cleanFee,
            requested_amount: amt > 0 ? amt : null
          }
        ],
        delivery_address: address || 'Auto GPS Location Pin',
        latitude: orderState.lat,
        longitude: orderState.lng,
        payment_method: orderState.paymentMethod
      })
    });
    const order = await res.json();
    if (!res.ok) throw new Error(order.error || 'Order failed');

    document.getElementById('quickFishModal').classList.add('hidden');
    renderOrderSuccess(order, order.qrDataUrl);

    const waUrl = document.getElementById('openWaLink').href;
    if (waUrl && waUrl !== '#') {
      window.open(waUrl, '_blank');
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '💬 Send Order + Location on WhatsApp';
  }
});

async function initOrderPage() {
  const [settingsRes, fishRes] = await Promise.all([fetch('/api/settings'), fetch('/api/fish?available=1')]);
  orderState.settings = await settingsRes.json();
  orderState.fish = await fishRes.json();

  // Pre-fill checkout fields from localStorage for repeat speed
  if (localStorage.getItem('fc_cust_name')) document.getElementById('custName').value = localStorage.getItem('fc_cust_name');
  if (localStorage.getItem('fc_cust_phone')) document.getElementById('custPhone').value = localStorage.getItem('fc_cust_phone');
  if (localStorage.getItem('fc_cust_address')) document.getElementById('custAddress').value = localStorage.getItem('fc_cust_address');

  document.getElementById('orderStallName').textContent = orderState.settings.stall_name || 'FreshCatch Harbour';
  document.getElementById('orderStallSub').textContent = `${orderState.settings.stall_name_ml || ''} • Fresh Catch Daily`;
  document.getElementById('footerStallName').textContent = orderState.settings.stall_name || 'FreshCatch Harbour';
  document.getElementById('heroHours').textContent = `${orderState.settings.opening_hours || 'Open Daily'} • Live Rates`;
  if (orderState.settings.delivery_note) {
    document.getElementById('orderDeliveryNote').textContent = orderState.settings.delivery_note;
  }

  const stallPhone = (orderState.settings.whatsapp_number || '').replace(/\D/g, '');
  const heroWaBtn = document.getElementById('heroWaBtn');
  if (stallPhone) {
    heroWaBtn.href = `https://wa.me/${stallPhone}?text=${encodeURIComponent('menu')}`;
  } else {
    heroWaBtn.href = '#catchCatalog';
  }

  if (orderState.settings.upi_id) {
    document.getElementById('upiPreviewHint').textContent = `Instant UPI QR (${orderState.settings.upi_id}) generated right after confirming.`;
  }

  const urlParams = new URLSearchParams(window.location.search);
  orderState.focusedFishCode = urlParams.get('fish') || '';

  applyLanguageTexts();

  if (orderState.focusedFishCode) {
    const matched = orderState.fish.find((f) => String(f.code) === String(orderState.focusedFishCode));
    if (matched) {
      setTimeout(() => openQuickFishModal(matched.id), 250);
    }
  }
}

initOrderPage();
